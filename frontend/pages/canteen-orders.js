import { apiErrorMessage, apiRequest, isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { escapeHtml } from '../lib/dom.js';
import { money } from '../lib/format.js';
import { readLocalOrders, updateLocalOrderStatus } from '../lib/orders.js';
import { isSimulatedPayment, paymentLabel } from '../lib/payment.js';
import { findLocalPickup, findLocalPickupsByName, pickupCode, validPickupCode } from '../lib/pickup-lookup.js';

function cardMarkup(order) {
  const simulated = isSimulatedPayment(order.payment_method);
  const needsPayment = !simulated && !order.payment_verified;
  return `
    <header class="pickup-result-head">
      <div><p class="pickup-found-label">Pronto para retirada</p><h2>${escapeHtml(order.student_name || 'Pedido localizado')}</h2></div>
      <strong class="pickup-result-code" aria-label="Código de retirada">${escapeHtml(order.pickup_code)}</strong>
    </header>
    <ul class="pickup-result-items" aria-label="Itens do pedido">${(order.items ?? []).map((item) => `
      <li><span>${escapeHtml(String(item.quantity))} ×</span><strong>${escapeHtml(item.product_name || item.name || 'Item')}</strong></li>
    `).join('')}</ul>
    <div class="pickup-result-total"><span>${escapeHtml(paymentLabel(order.payment_method))}</span><strong>${money(order.total || 0)}</strong></div>
    ${needsPayment ? `<label class="pickup-payment-check"><input type="checkbox" data-pickup-payment /> <span>Confirmei o recebimento de ${money(order.total || 0)}.</span></label>`
      : `<p class="pickup-result-note">${simulated ? 'Pix de teste. Não cobre nem registre pagamento.' : 'Pagamento já conferido.'}</p>`}
    <button class="primary-action" type="button" data-pickup-deliver${needsPayment ? ' disabled' : ''}>Entregar pedido</button>`;
}

function matchMarkup(order) {
  const code = pickupCode(order.pickup_code);
  const items = (order.items ?? []).length;
  return `<button class="pickup-match" type="button" data-pickup-select="${escapeHtml(code)}">
    <span class="pickup-match-name">${escapeHtml(order.student_name || 'Criança')}</span>
    <span class="pickup-match-meta">Código ${escapeHtml(code)} · ${items} ${items === 1 ? 'item' : 'itens'} · ${money(order.total || 0)}</span>
  </button>`;
}

export function renderCanteenOrders({ onSessionExpired } = {}) {
  const local = isLocalSession();
  const expected = local ? 6 : 4;
  pageShell('canteen-pickup', `
    <div class="pickup-desk">
      <header class="page-heading pickup-desk-heading">
        <p class="section-kicker">BALCÃO DA CANTINA</p>
        <h1>Retirada de pedidos</h1>
        <p>Busque pelo código do pedido ou pelo nome da criança.</p>
      </header>
      <div class="pickup-mode" role="tablist" aria-label="Forma de busca">
        <button type="button" role="tab" aria-selected="true" data-pickup-mode="code">Código</button>
        <button type="button" role="tab" aria-selected="false" data-pickup-mode="name">Nome da criança</button>
      </div>
      <form class="pickup-desk-form" data-pickup-code-form>
        <label for="staff-pickup-code">Código de retirada</label>
        <div class="pickup-desk-controls">
          <input id="staff-pickup-code" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" placeholder="${local ? 'A2B4C6' : 'A2B4'}" aria-describedby="staff-pickup-hint" />
          <button class="primary-action" type="submit">Buscar pedido</button>
        </div>
        <p class="pickup-hint" id="staff-pickup-hint">A busca começa após os ${expected} caracteres.</p>
      </form>
      <form class="pickup-desk-form" data-pickup-name-form hidden>
        <label for="staff-pickup-name">Nome da criança</label>
        <div class="pickup-desk-controls">
          <input id="staff-pickup-name" type="search" autocomplete="off" autocapitalize="words" spellcheck="false" maxlength="120" placeholder="Ex.: Ana Souza" aria-describedby="staff-pickup-name-hint" />
          <button class="primary-action" type="submit">Buscar pelo nome</button>
        </div>
        <p class="pickup-hint" id="staff-pickup-name-hint">Mostra apenas pedidos de crianças prontos para retirada. Digite pelo menos 2 letras.</p>
      </form>
      <p class="pickup-desk-feedback" role="status" aria-live="polite"></p>
      <section class="pickup-desk-matches" aria-label="Pedidos encontrados" hidden></section>
      <section class="pickup-desk-result" aria-label="Pedido localizado" hidden></section>
    </div>`, { role: 'canteen' });

  const codeForm = document.querySelector('[data-pickup-code-form]');
  const codeInput = codeForm.querySelector('input');
  const nameForm = document.querySelector('[data-pickup-name-form]');
  const nameInput = nameForm.querySelector('input');
  const modeButtons = [...document.querySelectorAll('[data-pickup-mode]')];
  const status = document.querySelector('.pickup-desk-feedback');
  const matches = document.querySelector('.pickup-desk-matches');
  const result = document.querySelector('.pickup-desk-result');
  let mode = 'code';
  let activeLookup = null;
  let selected = null;
  let delivering = false;
  let nameTimer = 0;
  let matchOrders = new Map();

  function message(value, state = '') {
    status.textContent = value;
    status.dataset.state = state;
  }

  function clearResult() {
    selected = null;
    result.replaceChildren();
    result.hidden = true;
  }

  function clearMatches() {
    matchOrders = new Map();
    matches.replaceChildren();
    matches.hidden = true;
  }

  function setMode(next) {
    mode = next;
    for (const button of modeButtons) {
      button.setAttribute('aria-selected', String(button.dataset.pickupMode === next));
    }
    codeForm.hidden = next !== 'code';
    nameForm.hidden = next !== 'name';
    activeLookup?.controller.abort();
    activeLookup = null;
    window.clearTimeout(nameTimer);
    clearResult();
    clearMatches();
    message('');
    (next === 'code' ? codeInput : nameInput).focus({ preventScroll: true });
  }

  async function request(action, body, signal = AbortSignal.timeout(8000)) {
    const response = await apiRequest(`/api/v1/canteen/pickup/${action}`, {
      method: 'POST', body: JSON.stringify(body), signal,
    });
    if (response.status === 401) {
      onSessionExpired?.();
      return null;
    }
    if (response.status === 404) throw new Error('Nenhum pedido disponível com esse código.');
    if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível consultar a retirada.'));
    return response.json();
  }

  async function lookupByCode(showIncomplete) {
    if (delivering) return;
    const code = pickupCode(codeInput.value);
    codeInput.value = code;
    // Enter after an auto lookup does not repeat the request.
    if (activeLookup?.code === code || selected?.code === code) return;
    activeLookup?.controller.abort();
    activeLookup = null;
    clearResult();
    message('');
    codeInput.removeAttribute('aria-invalid');
    if (!validPickupCode(code, local)) {
      if (showIncomplete || code.length >= expected) {
        codeInput.setAttribute('aria-invalid', 'true');
        message(`Digite o código completo de ${expected} caracteres, usando apenas letras e números.`, 'error');
      }
      return;
    }

    const current = { code, controller: new AbortController() };
    activeLookup = current;
    message('Buscando pedido…');
    try {
      const order = local ? findLocalPickup(readLocalOrders(), code) : await request('lookup', { code }, AbortSignal.any([
        current.controller.signal, AbortSignal.timeout(8000),
      ]));
      if (activeLookup !== current || !codeForm.isConnected || pickupCode(codeInput.value) !== code) return;
      if (order?.status !== 'ready' || pickupCode(order.pickup_code) !== code) {
        message('Nenhum pedido disponível com esse código.', 'error');
        return;
      }
      selected = { code, order };
      result.innerHTML = cardMarkup(order);
      result.hidden = false;
      message('Pedido encontrado.', 'success');
    } catch (error) {
      if (activeLookup !== current || !codeForm.isConnected || current.controller.signal.aborted) return;
      message(error.message || 'Não foi possível buscar o pedido. Tente novamente.', 'error');
    } finally {
      if (activeLookup === current) activeLookup = null;
    }
  }

  async function searchByName(showIncomplete) {
    if (delivering) return;
    const name = nameInput.value.trim();
    clearResult();
    clearMatches();
    nameInput.removeAttribute('aria-invalid');
    if (name.length < 2) {
      message(showIncomplete ? 'Digite pelo menos 2 letras do nome da criança.' : '');
      if (showIncomplete) nameInput.setAttribute('aria-invalid', 'true');
      return;
    }
    if (activeLookup?.name === name) return;
    activeLookup?.controller.abort();
    const current = { name, controller: new AbortController() };
    activeLookup = current;
    message('Buscando criança…');
    try {
      const orders = local
        ? findLocalPickupsByName(readLocalOrders(), name)
        : (await request('search', { name }, AbortSignal.any([
          current.controller.signal, AbortSignal.timeout(8000),
        ])))?.items ?? [];
      if (activeLookup !== current || !nameForm.isConnected || nameInput.value.trim() !== name) return;
      if (!orders.length) {
        message('Nenhum pedido de criança pronto com esse nome.', 'error');
        return;
      }
      matchOrders = new Map(orders.map((order) => [pickupCode(order.pickup_code), order]));
      matches.innerHTML = orders.map(matchMarkup).join('');
      matches.hidden = false;
      message(`${orders.length} ${orders.length === 1 ? 'pedido encontrado' : 'pedidos encontrados'}. Toque em um para conferir e entregar.`, 'success');
    } catch (error) {
      if (activeLookup !== current || !nameForm.isConnected || current.controller.signal.aborted) return;
      message(error.message || 'Não foi possível buscar pelo nome. Tente novamente.', 'error');
    } finally {
      if (activeLookup === current) activeLookup = null;
    }
  }

  function selectMatch(code) {
    const order = matchOrders.get(code);
    if (!order || order.status !== 'ready' || pickupCode(order.pickup_code) !== code) return;
    selected = { code, order };
    result.innerHTML = cardMarkup(order);
    result.hidden = false;
    message('Pedido selecionado. Confira os itens antes de entregar.', 'success');
  }

  function resetAfterDelivery() {
    codeInput.value = '';
    nameInput.value = '';
    clearResult();
    clearMatches();
    window.clearTimeout(nameTimer);
  }

  for (const button of modeButtons) {
    button.addEventListener('click', () => setMode(button.dataset.pickupMode));
  }
  codeForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void lookupByCode(true);
  });
  codeInput.addEventListener('input', (event) => { if (!event.isComposing) void lookupByCode(false); });
  codeInput.addEventListener('compositionend', () => { void lookupByCode(false); });
  nameForm.addEventListener('submit', (event) => {
    event.preventDefault();
    window.clearTimeout(nameTimer);
    void searchByName(true);
  });
  nameInput.addEventListener('input', (event) => {
    if (event.isComposing) return;
    window.clearTimeout(nameTimer);
    nameTimer = window.setTimeout(() => { void searchByName(false); }, 350);
  });
  nameInput.addEventListener('compositionend', () => {
    window.clearTimeout(nameTimer);
    void searchByName(false);
  });
  matches.addEventListener('click', (event) => {
    const button = event.target.closest('[data-pickup-select]');
    if (button) selectMatch(button.dataset.pickupSelect);
  });
  result.addEventListener('change', (event) => {
    if (event.target.matches('[data-pickup-payment]')) result.querySelector('[data-pickup-deliver]').disabled = !event.target.checked;
  });
  result.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-pickup-deliver]');
    if (!button || !selected || delivering) return;
    const { code, order } = selected;
    const verify = result.querySelector('[data-pickup-payment]');
    if (verify && !verify.checked) return;
    delivering = true;
    button.disabled = true;
    codeInput.disabled = true;
    nameInput.disabled = true;
    if (verify) verify.disabled = true;
    message('Registrando a entrega…');
    try {
      const payment_verified = !isSimulatedPayment(order.payment_method) && Boolean(verify?.checked);
      const updated = local
        ? updateLocalOrderStatus(findLocalPickup(readLocalOrders(), code)?.id, 'delivered', payment_verified)
        : await request('deliver', payment_verified ? { code, payment_verified } : { code });
      if (!codeForm.isConnected) return;
      if (updated?.status !== 'delivered' || pickupCode(updated.pickup_code) !== code) {
        throw new Error('Não foi possível confirmar a entrega. Busque o pedido novamente.');
      }
      resetAfterDelivery();
      message('Entrega registrada. Pode buscar o próximo pedido.', 'success');
    } catch (error) {
      if (!codeForm.isConnected) return;
      clearResult();
      clearMatches();
      message(error.message || 'Não foi possível registrar a entrega. Busque o pedido novamente.', 'error');
    } finally {
      delivering = false;
      if (codeForm.isConnected) {
        codeInput.disabled = false;
        nameInput.disabled = false;
        const input = mode === 'name' ? nameInput : codeInput;
        input.focus({ preventScroll: true });
        input.select?.();
      }
    }
  });
}
