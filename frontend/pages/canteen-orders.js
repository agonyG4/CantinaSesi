import { apiErrorMessage, apiRequest, getAccessToken, isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { escapeHtml } from '../lib/dom.js';
import { money } from '../lib/format.js';
import { orderStatusLabels, readLocalOrders, updateLocalOrderStatus } from '../lib/orders.js';
import { isSimulatedPayment, paymentLabel } from '../lib/payment.js';

const stages = [
  ['active', 'Ativos'],
  ['pending', 'Novos'],
  ['confirmed', 'A preparar'],
  ['preparing', 'Em preparo'],
  ['ready', 'Retirada'],
  ['closed', 'Concluídos hoje'],
];

const nextActions = {
  pending: ['confirmed', 'Confirmar pedido', 'Pedido confirmado'],
  confirmed: ['preparing', 'Iniciar preparo', 'Preparo iniciado'],
  preparing: ['ready', 'Marcar como pronto', 'Pedido pronto para retirada'],
  ready: ['delivered', 'Entregar pedido', 'Entrega registrada'],
};

const isClosed = (order) => order.status === 'delivered' || order.status === 'cancelled';
const canCancel = (order) => order.status === 'pending' || order.status === 'confirmed';
const pickupCode = (value) => String(value ?? '').replace(/\s/g, '').toUpperCase();
const studentName = (order) => order.student_name || order.student_email || order.student_id || 'Aluno';
const createdAt = (order) => order.created_at_ms ?? Date.parse(order.savedAt);
const closedAt = (order) => order.closed_at_ms || Date.parse(order.updatedAt) || createdAt(order);
const timeFormat = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const startOfToday = () => new Date().setHours(0, 0, 0, 0);

const emptyStage = {
  active: 'Nenhum pedido ativo.',
  pending: 'Nenhum pedido novo.',
  confirmed: 'Nenhum pedido para iniciar.',
  preparing: 'Nenhum pedido em preparo.',
  ready: 'Nenhum pedido pronto para retirada.',
  closed: 'Nenhuma entrega ou cancelamento registrado hoje.',
};

async function loadBoard(since) {
  if (isLocalSession()) {
    return readLocalOrders().filter((order) => !isClosed(order) || closedAt(order) >= since);
  }
  const response = await apiRequest(`/api/v1/canteen/orders?closed_since_ms=${since}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível consultar a fila.'));
  const { items } = await response.json();
  if (!Array.isArray(items)) throw new Error('A fila retornou um formato inválido.');
  return items;
}

async function advanceOrder(order, status, paymentVerified) {
  if (isLocalSession()) return updateLocalOrderStatus(order.id, status, paymentVerified);
  const response = await apiRequest(`/api/v1/canteen/orders/${encodeURIComponent(order.id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status, payment_verified: paymentVerified }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível atualizar o pedido.'));
  return response.json();
}

function boardMarkup() {
  return `
    <section class="canteen-board-head">
      <div><h1>Pedidos da cantina</h1><p>Acompanhe a fila, o preparo e a retirada.</p></div>
      <div class="board-sync">
        <span class="board-sync-state" id="board-sync-state" data-state="loading">Conectando</span>
        <button class="board-button board-button--secondary" type="button" data-refresh-board>Atualizar fila</button>
      </div>
    </section>
    <nav class="board-stages" aria-label="Etapas dos pedidos">
      ${stages.map(([stage, label]) => `<button type="button" class="board-stage" data-stage="${stage}" aria-pressed="false">
        <span>${label}</span><strong data-stage-count>0</strong>
      </button>`).join('')}
    </nav>
    <section class="board-pickup" aria-labelledby="pickup-title" hidden>
      <div><h2 id="pickup-title">Retirada no balcão</h2><p>Digite o código mostrado pelo aluno para ver o pedido.</p></div>
      <form class="board-pickup-form">
        <label for="board-pickup-code">Código de retirada</label>
        <div class="board-pickup-controls">
          <input id="board-pickup-code" type="search" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" placeholder="Ex.: X8T4" />
          <button class="board-button board-button--primary" type="submit">Buscar pedido</button>
          <button class="board-button board-button--secondary" type="button" data-clear-pickup hidden>Limpar</button>
        </div>
      </form>
    </section>
    <div class="board-list-heading">
      <h2 id="board-list-title"></h2>
      <span id="board-list-count"></span>
    </div>
    <p class="board-feedback" role="status" id="board-feedback"></p>
    <p class="board-lookup-note" id="board-lookup-note" role="status" hidden></p>
    <p class="board-empty" id="board-empty">Carregando pedidos…</p>
    <section class="board-orders" aria-labelledby="board-list-title"></section>
    <dialog class="board-dialog" aria-labelledby="board-dialog-title" aria-describedby="board-dialog-text">
      <form method="dialog">
        <h2 id="board-dialog-title"></h2>
        <p id="board-dialog-text"></p>
        <div class="board-dialog-actions">
          <button class="board-button board-button--secondary" value="dismiss" autofocus>Voltar</button>
          <button class="board-button board-button--primary" value="accept"></button>
        </div>
      </form>
    </dialog>`;
}

function orderCard(order, stage, code) {
  const action = nextActions[order.status];
  const canDeliver = stage === 'ready' && code && code === pickupCode(order.pickup_code);
  let actionMarkup = '';
  if (action) {
    const [target, text] = action;
    if (target === 'delivered' && !canDeliver) {
      actionMarkup = '<button class="board-button board-button--secondary" type="button" data-focus-pickup>Digitar código para entregar</button>';
    } else {
      const checkPix = target === 'confirmed' && !order.payment_verified && ['pix', 'pix_qr'].includes(order.payment_method);
      actionMarkup = `<button class="board-button board-button--primary" type="button" data-order-action="${target}">
        ${checkPix ? 'Conferir Pix' : text}</button>`;
    }
  }
  return `
    <div class="board-order-header">
      <div class="board-order-identity">
        <span class="board-order-status">${escapeHtml(orderStatusLabels[order.status] ?? order.status)}</span>
        <h3>${escapeHtml(studentName(order))}</h3>
        <span class="board-order-age" data-order-age></span>
      </div>
      <div class="board-order-code"><span>Código de retirada</span><strong>${escapeHtml(order.pickup_code || '—')}</strong></div>
    </div>
    <ul class="board-order-items">${(order.items ?? []).map((item) => `
      <li><strong>${escapeHtml(String(item.quantity))}×</strong><span>${escapeHtml(item.product_name || item.name || 'Item')}</span></li>
    `).join('')}</ul>
    <div class="board-order-payment">
      <div><span>${paymentLabel(order.payment_method)}</span>
        <small class="${order.payment_verified ? 'is-verified' : ''}">${isSimulatedPayment(order.payment_method) ? 'Simulação, sem recebimento' : order.payment_verified ? 'Recebimento conferido' : 'Recebimento não conferido'}</small>
      </div>
      <strong>${money(order.total || 0)}</strong>
    </div>
    <p class="board-order-error" data-order-error hidden></p>
    ${actionMarkup ? `<div class="board-order-actions">${actionMarkup}
      ${canCancel(order) ? '<button class="board-button board-button--quiet" type="button" data-order-action="cancelled">Cancelar pedido</button>' : ''}
    </div>` : ''}`;
}

function relativeOrderTime(order) {
  const timestamp = isClosed(order) ? closedAt(order) : createdAt(order);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  if (isClosed(order)) return `Às ${timeFormat.format(timestamp)}`;
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (!minutes) return 'Agora';
  if (minutes < 60) return `Há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `Há ${hours} h${rest ? ` ${rest} min` : ''}`;
}

function confirmAction(dialog, { title, text, label }) {
  dialog.querySelector('h2').textContent = title;
  dialog.querySelector('p').textContent = text;
  dialog.querySelector('[value="accept"]').textContent = label;
  dialog.returnValue = '';
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'accept'), { once: true });
    dialog.showModal();
  });
}

export function renderCanteenOrders({ initialStage = 'active', onSessionExpired } = {}) {
  pageShell(initialStage === 'ready' ? 'canteen-pickup' : 'canteen', boardMarkup(), { role: 'canteen' });
  const board = document.querySelector('.board-orders');
  const stageNav = document.querySelector('.board-stages');
  const pickup = document.querySelector('.board-pickup');
  const lookup = document.querySelector('.board-pickup-form');
  const codeInput = document.querySelector('#board-pickup-code');
  const clearCode = document.querySelector('[data-clear-pickup]');
  const refreshButton = document.querySelector('[data-refresh-board]');
  const syncState = document.querySelector('#board-sync-state');
  const listTitle = document.querySelector('#board-list-title');
  const listCount = document.querySelector('#board-list-count');
  const lookupNote = document.querySelector('#board-lookup-note');
  const empty = document.querySelector('#board-empty');
  const feedback = document.querySelector('#board-feedback');
  const dialog = document.querySelector('.board-dialog');
  const cards = new Map();
  const busy = new Set();
  const errors = new Map();
  let orders = new Map();
  let stage = initialStage;
  let code = '';
  let refreshVersion = 0;
  let synced = false;
  let offline = false;

  function render() {
    const today = startOfToday();
    const all = [...orders.values()].filter((order) => !isClosed(order) || closedAt(order) >= today);
    const active = all.filter((order) => !isClosed(order));
    const closed = all.filter(isClosed);
    for (const filter of stageNav.querySelectorAll('[data-stage]')) {
      const view = filter.dataset.stage;
      const count = view === 'active' ? active.length : view === 'closed' ? closed.length
        : active.filter((order) => order.status === view).length;
      filter.querySelector('[data-stage-count]').textContent = count;
      filter.setAttribute('aria-pressed', String(stage === view));
    }
    pickup.hidden = stage !== 'ready';
    clearCode.hidden = !codeInput.value;
    const lookingUp = stage === 'ready' && code;
    const visible = lookingUp ? all.filter((order) => pickupCode(order.pickup_code) === code)
      : stage === 'active' ? active : stage === 'closed' ? closed : active.filter((order) => order.status === stage);
    const sorted = visible.sort((left, right) => isClosed(left) && isClosed(right)
      ? (closedAt(right) || 0) - (closedAt(left) || 0)
      : Number(isClosed(left)) - Number(isClosed(right)) || (createdAt(left) || 0) - (createdAt(right) || 0));
    listTitle.textContent = lookingUp ? 'Resultado da busca' : stage === 'ready'
      ? 'Prontos para retirada' : stages.find(([key]) => key === stage)[1];
    listCount.textContent = `${sorted.length} ${sorted.length === 1 ? 'pedido' : 'pedidos'}`;
    const note = lookingUp && sorted.length > 1
      ? 'Mais de um pedido usa esse código. Confira o nome do aluno antes de entregar.'
      : lookingUp && synced && !sorted.length && !offline ? `Nenhum pedido com o código ${code}.` : '';
    if (lookupNote.textContent !== note) lookupNote.textContent = note;
    lookupNote.hidden = !note;
    empty.hidden = sorted.length > 0 || Boolean(note);
    empty.textContent = !synced ? (offline ? 'Fila indisponível. Tente atualizar.' : 'Carregando pedidos…')
      : offline && lookingUp ? 'A busca está usando a última fila salva. Atualize a conexão para confirmar.'
        : lookingUp ? `Nenhum pedido com o código ${code}.` : emptyStage[stage];

    const focused = document.activeElement;
    const focusedCard = focused?.closest('.board-order');
    const kept = new Set(sorted.map((order) => order.id));
    for (const [id, entry] of cards) {
      if (kept.has(id)) continue;
      entry.node.remove();
      cards.delete(id);
    }
    let cursor = board.firstElementChild;
    for (const order of sorted) {
      const key = JSON.stringify([order, stage, code]);
      let entry = cards.get(order.id);
      if (!entry) {
        const node = document.createElement('article');
        node.className = 'board-order';
        node.dataset.orderId = order.id;
        entry = { node };
        cards.set(order.id, entry);
      }
      const { node } = entry;
      if (key !== entry.key) {
        node.dataset.status = order.status;
        node.innerHTML = orderCard(order, stage, code);
        entry.key = key;
      }
      if (node !== cursor) board.insertBefore(node, cursor);
      cursor = node.nextElementSibling;
      const age = node.querySelector('[data-order-age]');
      const ageLabel = relativeOrderTime(order);
      if (age.textContent !== ageLabel) age.textContent = ageLabel;
      const error = node.querySelector('[data-order-error]');
      error.textContent = errors.get(order.id) ?? '';
      error.hidden = !error.textContent;
      if (busy.has(order.id)) node.setAttribute('aria-busy', 'true');
      else node.removeAttribute('aria-busy');
      for (const button of node.querySelectorAll('[data-order-action]')) {
        if (busy.has(order.id)) button.setAttribute('aria-disabled', 'true');
        else button.removeAttribute('aria-disabled');
      }
    }
    if (focusedCard && !focused.isConnected && board.isConnected) {
      const replacement = cards.get(focusedCard.dataset.orderId)?.node.querySelector(
        '[data-order-action]:not([data-order-action="cancelled"]), [data-focus-pickup]',
      );
      const fallback = stage === 'ready' ? codeInput : stageNav.querySelector(`[data-stage="${stage}"]`);
      (replacement ?? fallback)?.focus({ preventScroll: true });
    }
  }

  function selectStage(next) {
    stage = next;
    code = '';
    codeInput.value = '';
    feedback.textContent = '';
    render();
    if (stage === 'ready') codeInput.focus();
  }

  async function refresh() {
    const version = ++refreshVersion;
    try {
      const items = await loadBoard(startOfToday());
      if (version !== refreshVersion || !board.isConnected) return;
      const refreshed = new Map(items.map((order) => [order.id, order]));
      for (const id of busy) {
        if (orders.has(id)) refreshed.set(id, orders.get(id));
      }
      orders = refreshed;
      synced = true;
      offline = false;
      syncState.dataset.state = 'live';
      syncState.textContent = `Sincronizado às ${timeFormat.format(Date.now())}`;
    } catch {
      if (version !== refreshVersion || !board.isConnected) return;
      if (!getAccessToken()) { onSessionExpired?.(); return; }
      offline = true;
      syncState.dataset.state = 'offline';
      syncState.textContent = synced ? 'Fila desatualizada' : 'Sem conexão com a fila';
    }
    render();
  }

  async function poll() {
    if (!board.isConnected) return;
    if (!document.hidden) await refresh();
    if (board.isConnected) window.setTimeout(poll, 5000);
  }

  stageNav.addEventListener('click', (event) => {
    const filter = event.target.closest('[data-stage]');
    if (filter) selectStage(filter.dataset.stage);
  });
  lookup.addEventListener('submit', (event) => {
    event.preventDefault();
    code = pickupCode(codeInput.value);
    codeInput.value = code;
    render();
    if (code) void refresh();
  });
  codeInput.addEventListener('input', () => {
    clearCode.hidden = !codeInput.value;
    if (code && code !== pickupCode(codeInput.value)) {
      code = '';
      render();
    }
  });
  clearCode.addEventListener('click', () => selectStage('ready'));
  refreshButton.addEventListener('click', refresh);

  board.addEventListener('click', async (event) => {
    if (event.target.closest('[data-focus-pickup]')) { selectStage('ready'); return; }
    const button = event.target.closest('[data-order-action]');
    const order = button && orders.get(button.closest('.board-order').dataset.orderId);
    if (!order || busy.has(order.id) || dialog.open) return;
    const target = button.dataset.orderAction;
    const cancelled = target === 'cancelled';
    if (cancelled ? !canCancel(order) : nextActions[order.status]?.[0] !== target) return;
    if (target === 'delivered' && (stage !== 'ready' || !code || code !== pickupCode(order.pickup_code))) return;
    const verifyPayment = !isSimulatedPayment(order.payment_method)
      && !order.payment_verified && (target === 'delivered'
      || (target === 'confirmed' && ['pix', 'pix_qr'].includes(order.payment_method)));
    if (cancelled || verifyPayment) {
      const heading = `${studentName(order)} · código ${order.pickup_code || '—'}`;
      const accepted = await confirmAction(dialog, cancelled ? {
        title: 'Cancelar pedido?',
        text: `${heading}. O aluno verá o cancelamento no acompanhamento.`,
        label: 'Cancelar pedido',
      } : {
        title: 'Conferir recebimento',
        text: `${heading}. Confirme somente após conferir o recebimento de ${money(order.total || 0)} por ${paymentLabel(order.payment_method)}.`,
        label: target === 'delivered' ? 'Registrar pagamento e entrega' : 'Registrar pagamento e confirmar',
      });
      if (!accepted || !board.isConnected) return;
      if (orders.get(order.id)?.status !== order.status) {
        feedback.dataset.state = 'error';
        feedback.textContent = 'O status mudou enquanto você conferia o pedido. Confira a etapa atual.';
        return;
      }
    }

    busy.add(order.id);
    errors.delete(order.id);
    refreshVersion++;
    feedback.textContent = '';
    feedback.dataset.state = '';
    render();
    try {
      const updated = await advanceOrder(order, target, verifyPayment);
      if (!board.isConnected) return;
      refreshVersion++;
      orders.set(order.id, updated);
      const message = cancelled ? 'Pedido cancelado' : nextActions[order.status][2];
      feedback.textContent = `${message}. Código ${order.pickup_code || '—'}.`;
      if (target === 'delivered' && stage === 'ready' && code === pickupCode(order.pickup_code)) {
        codeInput.focus({ preventScroll: true });
        codeInput.select();
      }
    } catch (error) {
      const message = error.message || 'Não foi possível atualizar o pedido.';
      errors.set(order.id, message);
      feedback.textContent = message;
      feedback.dataset.state = 'error';
    } finally {
      busy.delete(order.id);
      if (board.isConnected) {
        render();
        void refresh();
      }
    }
  });

  selectStage(initialStage);
  void poll();
}
