//! Tela "Meus pedidos": perfil e acompanhamento do pedido atual.

import { apiErrorMessage, apiRequest, getAccessToken, getSessionUser, isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { loadProducts } from '../lib/catalog.js';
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
import { readJson, PROFILE_KEY } from '../lib/storage.js';
import { bindPixCopy, paymentInstructions, paymentLabel } from '../lib/payment.js';
import { loadStorefront, renderOrderHighlights } from '../lib/storefront.js';
import { openProfileModal } from '../profile-modal.js';

let orderRefreshTimer;
const highlights = '<section class="order-highlights" id="order-highlights" aria-label="Destaques e promoções" hidden></section>';

function loadProfile() {
  const user = getSessionUser();
  const profileKey = `${PROFILE_KEY}:${user?.id || user?.email || 'default'}`;
  return { name: 'Estudante', ...user, ...readJson(profileKey, {}), profileKey };
}

function isFinishedOrder(status) {
  return status === 'delivered' || status === 'cancelled';
}

function emptyOrderMarkup() {
  return '<article class="current-order-card"><h3>Nenhum pedido em andamento</h3><p>Escolha algo no cardápio e retire na cantina com o código de retirada.</p></article>';
}

function trackingMarkup(order) {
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
  return `<article class="current-order-card${statusClass}"><span class="order-status-pill">${orderStatusLabel(order.status)}</span><h3>${escapeHtml(orderIdLabel(order))}</h3><p>${itemCountLabel(order.items?.reduce((total, item) => total + (item.quantity || 0), 0))} • ${money(order.total || 0)}</p>${tracker}${order.pickup_code ? `<div class="pickup-code"><span>Código de retirada</span><strong>${escapeHtml(order.pickup_code)}</strong></div>` : ''}${order.status === 'cancelled' ? '<p class="order-cancelled-note">Este pedido foi cancelado.</p>' : ''}</article>`;
}

async function loadOrderHistory() {
  if (isLocalSession()) {
    const userId = getSessionUser()?.id;
    return readLocalOrders().filter((order) => order.student_id === userId);
  }
  const response = await apiRequest('/api/v1/orders');
  if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível consultar seus pedidos.'));
  const { items } = await response.json();
  return items;
}

function orderHistoryMarkup(orders) {
  if (!orders.length) return '<p class="history-empty">Você ainda não fez pedidos.</p>';
  return orders
    .map((entry) => `<div><strong>${escapeHtml(orderIdLabel(entry))}</strong><small>${escapeHtml(orderStatusLabel(entry.status))}</small><span>${escapeHtml(orderItemsLabel(entry))} • ${money(entry.total || 0)}</span></div>`)
    .join('');
}

export function renderOrders() {
  window.clearTimeout(orderRefreshTimer);
  if (!getAccessToken()) {
    pageShell('orders', `<section class="access-denied">
      <h1>Meus pedidos</h1>
      <p>Entre para acompanhar seus pedidos e ver o código de retirada.</p>
      <button class="primary-action" type="button" data-open-login>Entrar</button>
    </section>${highlights}`);
    renderOrderHighlights(document.querySelector('#order-highlights'), loadProducts());
    return;
  }

  const profile = loadProfile();
  const firstName = escapeHtml(profile.name.split(' ')[0] || 'estudante');
  const initial = escapeHtml(profile.name.trim().charAt(0).toUpperCase() || 'E');
  pageShell('orders', `
    <section class="page-heading"><h1>Olá, ${firstName}</h1><p>Acompanhe seus pedidos da cantina.</p></section>
    ${highlights}
    <section class="orders-layout">
      <section class="current-order">
        <h2>Pedido atual</h2>
        <div id="current-order-content"><p class="loading-note">Consultando pedidos…</p></div>
        <div id="current-order-payment"></div>
        <p class="order-last-updated" id="order-last-updated" role="status"></p>
        <button class="refresh-order" type="button" data-refresh-order>Atualizar status</button>
      </section>
      <article class="profile-card">
        <div class="avatar">${initial}</div>
        <div class="profile-name"><h2>${escapeHtml(profile.name)}</h2><span>${escapeHtml(profile.email || '')}</span></div>
        <button class="dark-action" type="button" data-edit-profile>Editar perfil neste navegador</button>
      </article>
      <section class="order-history"><h2>Histórico de pedidos</h2><div id="order-history-content" class="history-list"></div></section>
    </section>
    <section class="help-banner"><div><h2>Precisa de ajuda?</h2><p>Procure a equipe da cantina ou fale com a coordenação da escola.</p></div><button class="yellow-action" type="button" data-open-faq>Ver dúvidas frequentes</button></section>
  `);

  const current = document.querySelector('#current-order-content');
  const payment = document.querySelector('#current-order-payment');
  renderOrderHighlights(document.querySelector('#order-highlights'), loadProducts());
  const storefront = loadStorefront();
  const history = document.querySelector('#order-history-content');
  const updated = document.querySelector('#order-last-updated');
  const refreshButton = document.querySelector('[data-refresh-order]');
  let previous;
  let refreshing = false;

  async function refresh() {
    if (refreshing || !current.isConnected) return;
    refreshing = true;
    refreshButton.disabled = true;
    try {
      const orders = await loadOrderHistory();
      const snapshot = JSON.stringify(orders);
      if (snapshot !== previous) {
        const active = orders.find((order) => !isFinishedOrder(order.status));
        const order = active ?? orders[0];
        current.innerHTML = order ? trackingMarkup(order) : emptyOrderMarkup();
        history.innerHTML = orderHistoryMarkup(orders);
        payment.replaceChildren();
        if (order && order.payment_method && order.payment_method !== 'canteen') {
          if (order.status === 'pending') {
            payment.innerHTML = paymentInstructions(order, (await storefront).pix);
            bindPixCopy(payment);
          } else {
            payment.textContent = `Forma de pagamento: ${paymentLabel(order.payment_method)}`;
          }
        }
        previous = snapshot;
      }
      updated.textContent = '';
    } catch (error) {
      if (!getAccessToken() && current.isConnected) {
        renderOrders();
        return;
      }
      if (previous === undefined) current.textContent = 'Pedidos temporariamente indisponíveis.';
      updated.textContent = error.message || 'Não foi possível consultar seus pedidos.';
    } finally {
      refreshButton.disabled = false;
      refreshing = false;
    }
  }

  async function poll() {
    if (!current.isConnected) return;
    if (!document.hidden) await refresh();
    if (current.isConnected) orderRefreshTimer = window.setTimeout(poll, 10000);
  }

  document.querySelector('[data-edit-profile]')?.addEventListener('click', () => openProfileModal(profile));
  refreshButton.addEventListener('click', refresh);
  refresh();
  orderRefreshTimer = window.setTimeout(poll, 10000);
}
