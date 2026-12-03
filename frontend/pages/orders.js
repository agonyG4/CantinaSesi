//! Tela "Meus pedidos": perfil e acompanhamento do pedido atual.

import { apiErrorMessage, apiRequest, getAccessToken, getSessionUser, isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { loadProducts } from '../lib/catalog.js';
import { escapeHtml } from '../lib/dom.js';
import { generateGuardianInvite, loadGuardianChild, loadLinkedGuardian } from '../lib/family-account.js';
import { itemCountLabel, money } from '../lib/format.js';
import {
  normalizeOrderStatus,
  orderStatusLabels,
  orderItemsLabel,
  readLocalOrders,
} from '../lib/orders.js';
import { readJson, PROFILE_KEY } from '../lib/storage.js';
import { bindPixCopy, paymentInstructions, paymentLabel } from '../lib/payment.js';
import { loadStorefront, renderOrderHighlights } from '../lib/storefront.js';
import { openProfileModal } from '../profile-modal.js';

let orderRefreshTimer;
let clearGuardianInvite = () => {};
const highlights = '<section class="order-highlights" id="order-highlights" aria-label="Destaques e promoções" hidden></section>';

function loadProfile() {
  const user = getSessionUser();
  const profileKey = `${PROFILE_KEY}:${user?.id || user?.email || 'default'}`;
  const savedName = readJson(profileKey, {})?.name;
  return {
    name: typeof savedName === 'string' && savedName.trim() ? savedName.trim() : user?.name || 'Estudante',
    email: user?.email || '',
    profileKey,
  };
}

function isFinishedOrder(status) {
  return status === 'delivered' || status === 'cancelled';
}

const orderDate = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
});

function statusLabel(order) {
  return orderStatusLabels[normalizeOrderStatus(order.status)] || 'Status indisponível';
}

function orderDateLabel(order) {
  const date = new Date(order.created_at_ms || order.savedAt || NaN);
  return Number.isFinite(date.getTime()) ? orderDate.format(date) : '';
}

function emptyOrderMarkup() {
  return `<article class="current-order-card orders-empty">
    <h3>Nenhum pedido para retirar</h3>
    <p>Quando fizer um pedido, o código de retirada vai aparecer aqui.</p>
    <a class="small-red-button" href="/cardapio">Ver cardápio</a>
  </article>`;
}

function trackingMarkup(order) {
  const ready = normalizeOrderStatus(order.status) === 'ready';
  const quantity = (order.items || []).reduce((total, item) => total + (Number(item.quantity) || 0), 0);
  return `<article class="current-order-card order-ticket${ready ? ' is-ready' : ''}">
    <div class="order-ticket-head">
      <div><span class="order-ticket-kicker">BALCÃO DA CANTINA</span><h3>${escapeHtml(statusLabel(order))}</h3></div>
      <strong>${money(order.total || 0)}</strong>
    </div>
    ${order.pickup_code ? `<div class="pickup-code">
      <span>Código de retirada</span>
      <strong>${escapeHtml(order.pickup_code)}</strong>
    </div>
    <p class="order-ticket-hint">Mostre este código no balcão.</p>` : ''}
    <div class="order-ticket-details"><span>${escapeHtml(itemCountLabel(quantity))}</span><p>${escapeHtml(orderItemsLabel(order))}</p></div>
  </article>`;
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
  if (!orders.length) return '<p class="history-empty">Ainda não há outros pedidos.</p>';
  return `<ul class="order-history-rows">${orders.map((entry) => {
    const date = orderDateLabel(entry);
    const status = normalizeOrderStatus(entry.status);
    return `<li class="order-history-row">
      <div class="order-history-product"><strong>${escapeHtml(orderItemsLabel(entry))}</strong>
        ${date ? `<span>${escapeHtml(date)}</span>` : ''}
        ${!isFinishedOrder(entry.status) && entry.pickup_code ? `<span class="history-pickup-code">Código de retirada: <b>${escapeHtml(entry.pickup_code)}</b></span>` : ''}
      </div>
      <div class="order-history-meta"><strong>${money(entry.total || 0)}</strong>
        <span class="order-history-status${status === 'ready' ? ' is-ready' : status === 'cancelled' ? ' is-cancelled' : ''}">${escapeHtml(statusLabel(entry))}</span>
      </div>
    </li>`;
  }).join('')}</ul>`;
}

function guardianInviteMarkup() {
  return `<h3 id="family-invite-title">Vincular responsável</h3>
    <p>Gere um convite de uso único e envie apenas para seu responsável. Não compartilhe sua senha.</p>
    <button class="dark-action" type="button" data-family-invite>Gerar convite</button>
    <div class="family-invite-result" hidden>
      <label for="family-invite-code">Código do convite</label>
      <input id="family-invite-code" type="text" autocomplete="off" spellcheck="false" readonly />
      <button class="refresh-order" type="button" data-copy-invite>Copiar convite</button>
    </div>
    <p class="family-invite-status" role="status" data-family-invite-status></p>`;
}

function bindGuardianInvite(sessionToken) {
  const button = document.querySelector('[data-family-invite]');
  const copy = document.querySelector('[data-copy-invite]');
  const result = document.querySelector('.family-invite-result');
  const field = document.querySelector('#family-invite-code');
  const status = document.querySelector('[data-family-invite-status]');
  let expires = 0;
  let timer;
  const currentSession = () => button.isConnected && getAccessToken() === sessionToken;
  function hideCode() {
    window.clearTimeout(timer);
    field.value = '';
    result.hidden = true;
    expires = 0;
  }
  document.addEventListener('session-expired', hideCode, { once: true });
  clearGuardianInvite = () => {
    document.removeEventListener('session-expired', hideCode);
    hideCode();
  };
  button.addEventListener('click', async () => {
    if (!currentSession() || button.disabled) return;
    button.disabled = true;
    hideCode();
    status.textContent = 'Gerando convite…';
    try {
      const { code, seconds } = await generateGuardianInvite();
      if (!currentSession()) return;
      field.value = code;
      expires = Date.now() + seconds * 1000;
      result.hidden = false;
      button.textContent = 'Gerar novo convite';
      const validity = seconds >= 60
        ? `cerca de ${Math.round(seconds / 60)} min`
        : `${seconds} s`;
      status.textContent = `Válido por ${validity}. Use com a sua matrícula no cadastro de responsável.`;
      timer = window.setTimeout(() => {
        hideCode();
        if (currentSession()) status.textContent = 'Este convite expirou. Gere outro se precisar.';
      }, seconds * 1000);
    } catch (error) {
      if (button.isConnected) status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  copy.addEventListener('click', async () => {
    if (!currentSession() || !field.value || Date.now() >= expires) return;
    try {
      await navigator.clipboard.writeText(field.value);
      status.textContent = 'Convite copiado. Compartilhe apenas com seu responsável.';
    } catch {
      field.focus();
      field.select();
      status.textContent = 'Código selecionado. Use o comando Copiar do seu dispositivo.';
    }
  });
}

export function renderOrders() {
  window.clearTimeout(orderRefreshTimer);
  clearGuardianInvite();
  clearGuardianInvite = () => {};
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
  const sessionUser = getSessionUser();
  const sessionToken = getAccessToken();
  const guardian = sessionUser?.role === 'guardian' && !isLocalSession();
  const student = sessionUser?.role === 'student' && !isLocalSession();
  const firstName = escapeHtml(profile.name.split(' ')[0] || 'estudante');
  const initial = escapeHtml(profile.name.trim().charAt(0).toUpperCase() || 'E');
  pageShell('orders', `
    <section class="page-heading orders-heading">
      <span class="section-kicker">CANTINA SESI</span>
      <h1>Meus pedidos</h1>
      <p>Olá, ${firstName}. ${guardian ? 'Acompanhe os pedidos que você fez para o aluno vinculado.' : 'Acompanhe a retirada dos seus pedidos.'}</p>
    </section>
    <section class="orders-layout orders-redesign">
      <section class="current-order" aria-labelledby="order-current-title">
        <div class="orders-section-head"><h2 id="order-current-title">Pedido atual</h2>
          <button class="refresh-order" type="button" data-refresh-order>Atualizar</button>
        </div>
        <div id="current-order-content"><p class="loading-note">Consultando pedidos…</p></div>
        <div id="current-order-payment"></div>
        <p class="order-last-updated" id="order-last-updated" role="status"></p>
      </section>
      <section class="order-history" aria-labelledby="order-history-title">
        <div class="orders-section-head"><h2 id="order-history-title">Histórico de pedidos</h2></div>
        <div id="order-history-content" class="history-list"></div>
      </section>
      <article class="profile-card">
        <div class="orders-profile-header">
          <div class="avatar" aria-hidden="true">${initial}</div>
          <div class="profile-name"><span>Minha conta</span><h2>${escapeHtml(profile.name)}</h2></div>
        </div>
        ${guardian ? `<section class="family-panel family-profile" aria-label="Vínculo do responsável">
          <span class="family-eyebrow">Conta de responsável</span>
          <p id="family-linked-child" role="status">Consultando o vínculo…</p>
        </section>` : '<button class="dark-action" type="button" data-edit-profile>Editar perfil neste navegador</button>'}
        ${student ? '<section class="family-panel family-profile" id="family-link-panel" aria-live="polite"><p>Consultando vínculo…</p></section>' : ''}
      </article>
    </section>
    <section class="orders-help"><p>Precisa de ajuda? Procure a equipe da cantina.</p><button class="refresh-order" type="button" data-open-faq>Ver dúvidas frequentes</button></section>
  `);

  const current = document.querySelector('#current-order-content');
  const payment = document.querySelector('#current-order-payment');
  const storefront = loadStorefront();
  const history = document.querySelector('#order-history-content');
  const updated = document.querySelector('#order-last-updated');
  const refreshButton = document.querySelector('[data-refresh-order]');
  if (guardian) {
    const linked = document.querySelector('#family-linked-child');
    loadGuardianChild().then((child) => {
      if (linked.isConnected && getAccessToken() === sessionToken) linked.textContent = `Aluno vinculado: ${child.name}`;
    }).catch((error) => {
      if (linked.isConnected && getAccessToken() === sessionToken) linked.textContent = error.message;
    });
  }
  if (student) loadFamilyLink();
  let previous;
  let refreshing = false;

  async function loadFamilyLink() {
    const panel = document.querySelector('#family-link-panel');
    if (!panel) return;
    try {
      const guardian = await loadLinkedGuardian();
      if (!panel.isConnected || getAccessToken() !== sessionToken) return;
      if (guardian) {
        panel.innerHTML = `<span class="family-eyebrow">Responsável vinculado</span>
          <p><strong>${escapeHtml(guardian.name)}</strong>${guardian.email ? ` · ${escapeHtml(guardian.email)}` : ''}</p>
          <p class="family-link-note">Este aluno já possui um responsável vinculado.</p>`;
        return;
      }
      panel.innerHTML = guardianInviteMarkup();
      bindGuardianInvite(sessionToken);
    } catch (error) {
      if (panel.isConnected) {
        panel.innerHTML = `<p>${escapeHtml(error.message || 'Não foi possível consultar o vínculo.')}</p>`;
      }
    }
  }

  async function refresh() {
    if (refreshing || !current.isConnected) return;
    refreshing = true;
    refreshButton.disabled = true;
    try {
      const orders = await loadOrderHistory();
      const snapshot = JSON.stringify(orders);
      if (snapshot !== previous) {
        const order = orders.find((entry) => !isFinishedOrder(entry.status));
        current.innerHTML = order ? trackingMarkup(order) : emptyOrderMarkup();
        history.innerHTML = orderHistoryMarkup(orders.filter((entry) => entry !== order));
        payment.replaceChildren();
        if (order && order.payment_method && order.payment_method !== 'canteen') {
          if (!order.payment_verified) {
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
