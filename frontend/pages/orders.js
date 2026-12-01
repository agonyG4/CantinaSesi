//! Tela "Meus pedidos": perfil e acompanhamento do pedido atual.

import { apiRequest, getAccessToken, getSessionUser, isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { escapeHtml } from '../lib/dom.js';
import { itemCountLabel, money } from '../lib/format.js';
import {
  orderIdLabel,
  orderItemsLabel,
  orderStatusIndex,
  orderStatusLabel,
  orderStatuses,
  readLocalOrders,
} from '../lib/orders.js';
import { readJson, CURRENT_ORDER_KEY, PROFILE_KEY } from '../lib/storage.js';
import { openProfileModal } from '../profile-modal.js';

const demoProfile = { name: 'Lucas Almeida', email: 'lucas@example.com', studentId: '20251234', className: '3º ano • Desenvolvimento de Sistemas' };
const demoOrder = { id: '67', status: 'preparing', total: 2750, items: [{ product_name: 'Hamburgão duplo', quantity: 2 }, { product_name: 'Suco de laranja', quantity: 1 }] };
const demoHistory = '<div><strong>#1039</strong><small>15 Jul 2026</small><span>X-Salada, Suco de laranja</span></div><div><strong>#1027</strong><small>18 Jul 2026</small><span>Coxinha, Água mineral</span></div><div><strong>#1012</strong><small>11 Jul 2026</small><span>Misto quente, Brownie</span></div>';

let orderRefreshTimer;

async function loadProfile() {
  const accessToken = getAccessToken();
  const activeUser = getSessionUser();
  let profile = { ...demoProfile, ...(activeUser || {}) };
  if (accessToken && !isLocalSession()) {
    try {
      const response = await apiRequest('/api/v1/auth/me');
      if (response.ok) {
        const user = await response.json();
        profile = { ...profile, name: user.name || profile.name, email: user.email || profile.email };
      }
    } catch { /* The local profile remains available while the API is offline. */ }
  }
  const profileKey = `${PROFILE_KEY}:${profile.id || profile.email || 'default'}`;
  const stored = readJson(profileKey, activeUser ? {} : readJson(PROFILE_KEY, {}));
  return { ...profile, ...stored, profileKey };
}

function isFinishedOrder(status) {
  return status === 'delivered' || status === 'cancelled';
}

async function loadTrackedOrder() {
  const stored = readJson(CURRENT_ORDER_KEY, null);
  if (!stored) {
    if (isLocalSession()) return { ...demoOrder, isDemo: true };
    const orders = await loadOrderHistory(null);
    const active = orders.find((order) => !isFinishedOrder(order.status));
    return active || orders[0] || { empty: true };
  }
  if (String(stored.id).startsWith('local-order-')) return stored;
  if (stored.source === 'checkout' && stored.id) {
    try {
      const response = await apiRequest(`/api/v1/orders/${encodeURIComponent(stored.id)}`);
      if (response.ok) {
        const latest = await response.json();
        const merged = { ...stored, ...latest, source: 'checkout' };
        localStorage.setItem(CURRENT_ORDER_KEY, JSON.stringify(merged));
        return merged;
      }
    } catch { /* Keep the last known status so tracking still works offline. */ }
  }
  return stored;
}

function emptyOrderMarkup() {
  return '<article class="current-order-card"><span class="order-status-pill">SEM PEDIDOS</span><h3>Nenhum pedido em andamento</h3><p>Escolha algo no cardápio e retire na cantina com o código de retirada.</p></article>';
}

function trackingMarkup(order, { trackedId = '' } = {}) {
  const currentIndex = orderStatusIndex(order.status);
  const labels = [
    order.status === 'pending' ? orderStatuses[0][1] : orderStatuses[1][1],
    orderStatuses[2][1],
    orderStatuses[3][1],
    orderStatuses[4][1],
  ];
  const tracker = order.status === 'cancelled'
    ? ''
    : `<ol class="status-tracker">${labels.map((label, index) => `<li class="${currentIndex > index ? 'done' : currentIndex === index ? 'current' : ''}"><span class="status-dot"></span>${label}</li>`).join('')}</ol>`;
  const statusClass = order.status === 'cancelled' ? ' is-cancelled' : '';
  const idAttribute = trackedId ? ` id="${trackedId}"` : '';
  return `<article class="current-order-card${statusClass}"${idAttribute}><span class="order-status-pill">${orderStatusLabel(order.status)}</span><h3>${escapeHtml(orderIdLabel(order))}</h3><p>${itemCountLabel(order.items?.reduce((total, item) => total + (item.quantity || 0), 0))} • ${money(order.total || 0)}</p>${tracker}${order.pickup_code ? `<div class="pickup-code"><span>Código de retirada</span><strong>${escapeHtml(order.pickup_code)}</strong></div>` : ''}${order.status === 'cancelled' ? '<p class="order-cancelled-note">Este pedido foi cancelado.</p>' : ''}</article>`;
}

function updateOrderTracking(order) {
  const card = document.querySelector('#tracked-order-card');
  if (card) card.outerHTML = trackingMarkup(order, { trackedId: 'tracked-order-card' });
  const updated = document.querySelector('#order-last-updated');
  if (updated) updated.textContent = `Última atualização: ${new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date())}`;
}

/**
 * Histórico de pedidos. Sessões reais leem a API (`GET /api/v1/orders`);
 * sessões demo e a API fora do ar caem nos pedidos guardados localmente.
 */
async function loadOrderHistory(order) {
  try {
    const response = await apiRequest('/api/v1/orders');
    if (response.ok) {
      const payload = await response.json();
      if (Array.isArray(payload.items)) return payload.items;
    }
  } catch { /* Fall back to the tracked order below. */ }
  return order && !order.empty ? [order] : [];
}

/** Histórico da conta demo: `null` quando ainda não há pedidos locais. */
async function loadHistory(order) {
  if (!isLocalSession()) return loadOrderHistory(order);
  const local = readLocalOrders();
  return local.length ? local : null;
}

function orderHistoryMarkup(orders) {
  if (!orders.length) return '<p class="history-empty">Você ainda não fez pedidos.</p>';
  return orders
    .map((entry) => `<div><strong>${escapeHtml(orderIdLabel(entry))}</strong><small>${escapeHtml(orderStatusLabel(entry.status))}</small><span>${escapeHtml(orderItemsLabel(entry))} • ${money(entry.total || 0)}</span></div>`)
    .join('');
}

async function refreshTrackedOrder(order) {
  if (!order?.id || order.isDemo || order.source !== 'checkout') return;
  if (String(order.id).startsWith('local-order-')) {
    const latest = readJson(CURRENT_ORDER_KEY, order);
    if (latest.status !== order.status) {
      order.status = latest.status;
      updateOrderTracking(latest);
    }
    return;
  }
  try {
    const response = await apiRequest(`/api/v1/orders/${encodeURIComponent(order.id)}`);
    if (!response.ok) return;
    const latest = { ...order, ...(await response.json()), source: 'checkout' };
    localStorage.setItem(CURRENT_ORDER_KEY, JSON.stringify(latest));
    updateOrderTracking(latest);
  } catch { /* Keep the last known status visible. */ }
}

export async function renderOrders() {
  if (!getAccessToken()) {
    window.location.replace('/login');
    return;
  }
  window.clearInterval(orderRefreshTimer);
  const [profile, order] = await Promise.all([loadProfile(), loadTrackedOrder()]);
  if (!getAccessToken()) {
    window.location.replace('/login');
    return;
  }
  const firstName = escapeHtml(profile.name.split(' ')[0] || 'estudante');
  const initial = escapeHtml(profile.name.trim().charAt(0).toUpperCase() || 'L');
  const historyOrders = await loadHistory(order);
  const history = historyOrders === null ? demoHistory : orderHistoryMarkup(historyOrders);
  pageShell('orders', `<section class="page-heading"><h1>Olá, ${firstName} 👋</h1><p>Acompanhe seus pedidos e gerencie seus dados.</p></section><section class="orders-layout"><article class="profile-card"><div class="avatar">${initial}</div><div class="profile-name"><h2>${escapeHtml(profile.name)}</h2><span>Matrícula: ${escapeHtml(profile.studentId || 'Não informada')}</span></div><span class="student-status">Aluno cadastrado</span><p class="profile-label">Turma</p><strong>${escapeHtml(profile.className || 'Turma não informada')}</strong><button class="dark-action" type="button" data-edit-profile>Editar perfil</button></article><section class="current-order"><h2>Pedido atual</h2>${order.empty ? emptyOrderMarkup() : trackingMarkup(order, { trackedId: 'tracked-order-card' })}<p class="order-last-updated" id="order-last-updated">${order.empty ? 'Assim que você pedir, o acompanhamento aparece aqui.' : 'Acompanhe as atualizações da cantina aqui.'}</p><button class="refresh-order" type="button" data-refresh-order>Atualizar status</button></section><section class="order-history"><h2>Histórico de pedidos</h2><div class="history-list">${history}</div></section></section><section class="help-banner"><div><h2>Precisa de ajuda?</h2><p>Procure a equipe da cantina ou fale com a coordenação da escola.</p></div><button class="yellow-action" type="button" data-open-faq>Ver dúvidas frequentes</button></section>`);
  document.querySelector('[data-edit-profile]')?.addEventListener('click', () => openProfileModal(profile));
  document.querySelector('[data-refresh-order]')?.addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    await refreshTrackedOrder(order);
    event.currentTarget.disabled = false;
  });
  if (order.source === 'checkout' && order.id) orderRefreshTimer = window.setInterval(() => refreshTrackedOrder(order), 10000);
}
