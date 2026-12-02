//! Painel da cantina: pedidos, edição de cardápio e alunos.
//!
//! Sessões reais usam a API (`/api/v1/canteen`); contas de demonstração
//! (`local:`) continuam usando o armazenamento do navegador.

import {
  apiErrorMessage,
  apiRequest,
  getAccessToken,
  getActiveUser,
  getLocalAccounts,
  isCanteenUser,
  isLocalSession,
} from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { escapeHtml } from '../lib/dom.js';
import { itemCountLabel, money } from '../lib/format.js';
import {
  nextStatusOptions,
  orderIdLabel,
  orderItemsLabel,
  readLocalOrders,
  updateLocalOrderStatus,
} from '../lib/orders.js';
import { openLoginModal } from '../login-modal.js';
import { renderCanteenMenu } from './canteen-menu.js';
import { paymentLabel } from '../lib/payment.js';

/** Busca os pedidos ativos no servidor. */
async function fetchCanteenOrders() {
  const response = await apiRequest('/api/v1/canteen/orders');
  if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível carregar os pedidos.'));
  const payload = await response.json();
  return Array.isArray(payload.items) ? payload.items : [];
}

/** Salva o novo status no servidor (sessões reais) ou no navegador (demo). */
async function changeOrderStatus(id, status) {
  if (isLocalSession()) {
    updateLocalOrderStatus(id, status);
    return;
  }
  const response = await apiRequest(`/api/v1/canteen/orders/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível atualizar o status.'));
}

function canteenOrderCard(order) {
  const studentName = order.student_name || order.student_email || order.student_id || 'Aluno';
  const itemCount = order.items?.reduce((total, item) => total + (item.quantity || 0), 0) || 0;
  const payment = order.payment_method === 'pix' || order.payment_method === 'pix_qr'
    ? `${paymentLabel(order.payment_method)} · Confira o recebimento antes de confirmar.`
    : 'Pagamento no balcão';
  return `<article class="canteen-order-card"><div class="canteen-order-heading"><div><span class="canteen-order-id">${escapeHtml(orderIdLabel(order))}</span><h2>${escapeHtml(studentName)}</h2><p>${itemCountLabel(itemCount)} • ${money(order.total || 0)}</p></div><div class="canteen-pickup"><span>Retirada</span><strong>${escapeHtml(order.pickup_code || '—')}</strong></div></div><p class="canteen-order-items">${escapeHtml(orderItemsLabel(order))}</p><p class="canteen-order-payment">${escapeHtml(payment)}</p><label class="canteen-status-label" for="status-${escapeHtml(order.id)}">Atualizar status<select id="status-${escapeHtml(order.id)}" data-order-id="${escapeHtml(order.id)}">${nextStatusOptions(order.status)}</select></label></article>`;
}

function renderCanteenStudents() {
  const local = isLocalSession();
  const accounts = local ? getLocalAccounts().filter((account) => account.role !== 'canteen') : [];
  const content = !local
    ? '<div class="canteen-empty"><h2>Contas de aluno no servidor</h2><p>A API de pedidos e cardápio já está conectada. A listagem de contas de aluno ainda será exposta pela API; por enquanto, a cantina vê cada aluno pelo pedido.</p></div>'
    : accounts.length
      ? `<section class="canteen-student-grid">${accounts.map((account) => `<article class="canteen-student-card"><div class="student-avatar">${escapeHtml((account.name || 'A').charAt(0).toUpperCase())}</div><div><h2>${escapeHtml(account.name || 'Aluno')}</h2><p>${escapeHtml(account.email || 'E-mail não informado')}</p><span>Matrícula: ${escapeHtml(account.studentId || 'Não informada')}</span><small>${escapeHtml(account.className || 'Turma não informada')}</small></div></article>`).join('')}</section>`
      : '<div class="canteen-empty"><h2>Nenhum aluno cadastrado</h2><p>Os alunos criados neste navegador aparecerão aqui.</p></div>';
  pageShell('canteen-students', `<section class="page-heading canteen-heading"><span class="section-kicker">ALUNOS</span><h1>Alunos cadastrados</h1><p>Consulte os alunos que podem fazer pedidos nesta instalação.</p></section><div class="student-count"><strong>${accounts.length}</strong><span>${accounts.length === 1 ? 'aluno cadastrado' : 'alunos cadastrados'}</span></div>${content}`, { role: 'canteen' });
}

async function renderCanteenOrders() {
  pageShell('canteen', `<section class="page-heading canteen-heading"><span class="section-kicker">PAINEL DA CANTINA</span><h1>Pedidos para preparar</h1><p>Confirme cada pedido e atualize o status para o aluno acompanhar.</p></section><section class="canteen-stats"><article><strong id="canteen-total">0</strong><span>Pedidos ativos</span></article><article><strong id="canteen-preparing">0</strong><span>Em preparo</span></article><article><strong id="canteen-ready">0</strong><span>Prontos para retirada</span></article></section><p class="form-feedback" id="canteen-feedback" aria-live="polite"></p><section class="canteen-orders" id="canteen-orders" aria-live="polite"><p class="loading-note">Carregando pedidos...</p></section>`, { role: 'canteen' });

  const ordersNode = document.querySelector('#canteen-orders');
  const feedback = document.querySelector('#canteen-feedback');

  const render = (orders) => {
    document.querySelector('#canteen-total').textContent = orders.length;
    document.querySelector('#canteen-preparing').textContent = orders.filter((order) => order.status === 'preparing').length;
    document.querySelector('#canteen-ready').textContent = orders.filter((order) => order.status === 'ready').length;
    ordersNode.innerHTML = orders.length
      ? orders.map(canteenOrderCard).join('')
      : '<div class="canteen-empty"><h2>Nenhum pedido recebido</h2><p>Novos pedidos aparecerão aqui assim que um aluno confirmar a compra.</p></div>';
  };

  let rendered;
  let refreshVersion = 0;
  let changing = false;
  let refreshError;
  const refresh = async ({ force = false } = {}) => {
    const version = ++refreshVersion;
    try {
      const orders = isLocalSession()
        ? readLocalOrders().filter((order) => !['cancelled', 'delivered'].includes(order.status))
        : await fetchCanteenOrders();
      if (version !== refreshVersion || (changing && !force)) return;
      const snapshot = JSON.stringify(orders);
      if ((force || !ordersNode.contains(document.activeElement)) && snapshot !== rendered) {
        render(orders);
        rendered = snapshot;
      }
      if (feedback.textContent === refreshError) feedback.textContent = '';
      refreshError = undefined;
    } catch (error) {
      if (version !== refreshVersion || (changing && !force)) return;
      if (!getAccessToken() && ordersNode.isConnected) {
        renderCanteen();
        return;
      }
      if (!rendered) ordersNode.innerHTML = '<div class="canteen-empty"><h2>Fila temporariamente indisponível</h2><p>O painel tentará se conectar novamente.</p></div>';
      refreshError = error.message || 'Não foi possível carregar os pedidos.';
      feedback.textContent = refreshError;
      feedback.dataset.state = 'error';
    }
  };

  const poll = async () => {
    if (!ordersNode.isConnected || !getAccessToken()) return;
    if (!document.hidden && !changing) await refresh();
    window.setTimeout(poll, 5000);
  };

  ordersNode.addEventListener('change', async (event) => {
    const select = event.target instanceof Element ? event.target.closest('[data-order-id]') : null;
    if (!select || !select.value) return;
    if (changing) { select.value = ''; return; }
    changing = true;
    const status = select.value;
    select.disabled = true;
    feedback.textContent = 'Atualizando status...';
    feedback.dataset.state = '';
    try {
      await changeOrderStatus(select.dataset.orderId, status);
      feedback.textContent = 'Status atualizado.';
      feedback.dataset.state = 'success';
      rendered = undefined;
      await refresh({ force: true });
    } catch (error) {
      feedback.textContent = error.message || 'Não foi possível atualizar o status.';
      feedback.dataset.state = 'error';
    } finally {
      changing = false;
      select.value = '';
      select.disabled = false;
    }
  });

  await refresh();
  window.setTimeout(poll, 5000);
}

export function renderCanteen() {
  const params = new URLSearchParams(window.location.search);
  const admin = params.get('acesso') === 'admin';
  const activeUser = getActiveUser();
  const allowed = admin ? activeUser?.role === 'admin' && !isLocalSession() : isCanteenUser(activeUser);
  if (!getAccessToken() || !allowed) {
    pageShell('canteen', `<section class="access-denied">
      <h1>${admin ? 'Acesso administrativo' : 'Acesso da cantina'}</h1>
      <p>Entre para gerenciar o cardápio e acompanhar a fila de pedidos.</p>
      <button class="primary-action" type="button" ${admin ? 'data-open-admin-login' : 'data-open-login'}>
        ${admin ? 'Entrar como administrador' : 'Entrar como equipe da cantina'}
      </button>
    </section>`, { role: 'canteen', showAuth: !admin });
    if (admin) openLoginModal({ admin: true });
    return;
  }

  const view = params.get('view') || 'orders';
  if (view === 'menu') { renderCanteenMenu(); return; }
  if (view === 'students') { renderCanteenStudents(); return; }
  renderCanteenOrders();
}
