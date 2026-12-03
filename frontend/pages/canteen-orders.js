import { apiErrorMessage, apiRequest, isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { escapeHtml } from '../lib/dom.js';
import { money } from '../lib/format.js';
import { readLocalOrders, updateLocalOrderStatus } from '../lib/orders.js';
import { isSimulatedPayment, paymentLabel } from '../lib/payment.js';
import { findLocalPickup, pickupCode, validPickupCode } from '../lib/pickup-lookup.js';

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

export function renderCanteenOrders({ onSessionExpired } = {}) {
  const local = isLocalSession();
  const expected = local ? 6 : 4;
  pageShell('canteen-pickup', `
    <div class="pickup-desk">
      <header class="page-heading pickup-desk-heading">
        <p class="section-kicker">BALCÃO DA CANTINA</p>
        <h1>Retirada de pedidos</h1>
        <p>Digite o código que o aluno mostrou. Só o pedido correspondente será exibido.</p>
      </header>
      <form class="pickup-desk-form">
        <label for="staff-pickup-code">Código de retirada</label>
        <div class="pickup-desk-controls">
          <input id="staff-pickup-code" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" placeholder="${local ? 'A2B4C6' : 'A2B4'}" aria-describedby="staff-pickup-hint" />
          <button class="primary-action" type="submit">Buscar pedido</button>
        </div>
        <p class="pickup-hint" id="staff-pickup-hint">A busca começa após os ${expected} caracteres.</p>
      </form>
      <p class="pickup-desk-feedback" role="status" aria-live="polite"></p>
      <section class="pickup-desk-result" aria-label="Pedido localizado" hidden></section>
    </div>`, { role: 'canteen' });

  const form = document.querySelector('.pickup-desk-form');
  const input = form.querySelector('input');
  const status = document.querySelector('.pickup-desk-feedback');
  const result = document.querySelector('.pickup-desk-result');
  let activeLookup = null;
  let selected = null;
  let delivering = false;

  function message(value, state = '') {
    status.textContent = value;
    status.dataset.state = state;
  }

  function clearResult() {
    selected = null;
    result.replaceChildren();
    result.hidden = true;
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

  async function lookup(showIncomplete) {
    if (delivering) return;
    const code = pickupCode(input.value);
    input.value = code;
    // Enter after an auto lookup does not repeat the request.
    if (activeLookup?.code === code || selected?.code === code) return;
    activeLookup?.controller.abort();
    activeLookup = null;
    clearResult();
    message('');
    input.removeAttribute('aria-invalid');
    if (!validPickupCode(code, local)) {
      if (showIncomplete || code.length >= expected) {
        input.setAttribute('aria-invalid', 'true');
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
      if (activeLookup !== current || !form.isConnected || pickupCode(input.value) !== code) return;
      if (order?.status !== 'ready' || pickupCode(order.pickup_code) !== code) {
        message('Nenhum pedido disponível com esse código.', 'error');
        return;
      }
      selected = { code, order };
      result.innerHTML = cardMarkup(order);
      result.hidden = false;
      message('Pedido encontrado.', 'success');
    } catch (error) {
      if (activeLookup !== current || !form.isConnected || current.controller.signal.aborted) return;
      message(error.message || 'Não foi possível buscar o pedido. Tente novamente.', 'error');
    } finally {
      if (activeLookup === current) activeLookup = null;
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void lookup(true);
  });
  input.addEventListener('input', (event) => { if (!event.isComposing) void lookup(false); });
  input.addEventListener('compositionend', () => { void lookup(false); });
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
    input.disabled = true;
    if (verify) verify.disabled = true;
    message('Registrando a entrega…');
    try {
      const payment_verified = !isSimulatedPayment(order.payment_method) && Boolean(verify?.checked);
      const updated = local
        ? updateLocalOrderStatus(findLocalPickup(readLocalOrders(), code)?.id, 'delivered', payment_verified)
        : await request('deliver', payment_verified ? { code, payment_verified } : { code });
      if (!form.isConnected) return;
      if (updated?.status !== 'delivered' || pickupCode(updated.pickup_code) !== code) {
        throw new Error('Não foi possível confirmar a entrega. Busque o código novamente.');
      }
      input.value = '';
      clearResult();
      message('Entrega registrada. Pode digitar o próximo código.', 'success');
    } catch (error) {
      if (!form.isConnected) return;
      clearResult();
      message(error.message || 'Não foi possível registrar a entrega. Busque o código novamente.', 'error');
    } finally {
      delivering = false;
      if (form.isConnected) {
        input.disabled = false;
        input.focus({ preventScroll: true });
        input.select();
      }
    }
  });
}
