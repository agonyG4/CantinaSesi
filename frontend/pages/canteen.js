//! Painel da cantina: pedidos, edição de cardápio e alunos.

import { getAccessToken, getActiveUser, getLocalAccounts, isCanteenUser } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { productCard } from '../lib/cards.js';
import { CATEGORY_LABELS, loadProducts, saveCatalogProduct } from '../lib/catalog.js';
import { escapeHtml } from '../lib/dom.js';
import { itemCountLabel, money, parsePriceInput } from '../lib/format.js';
import {
  orderIdLabel,
  orderItemsLabel,
  readLocalOrders,
  statusOptions,
  updateLocalOrderStatus,
} from '../lib/orders.js';

function canteenOrderCard(order) {
  const studentName = order.student_name || order.student_email || order.student_id || 'Aluno';
  const itemCount = order.items?.reduce((total, item) => total + (item.quantity || 0), 0) || 0;
  return `<article class="canteen-order-card"><div class="canteen-order-heading"><div><span class="canteen-order-id">${escapeHtml(orderIdLabel(order.id))}</span><h2>${escapeHtml(studentName)}</h2><p>${itemCountLabel(itemCount)} • ${money(order.total || 0)}</p></div><div class="canteen-pickup"><span>Retirada</span><strong>${escapeHtml(order.pickup_code || '—')}</strong></div></div><p class="canteen-order-items">${escapeHtml(orderItemsLabel(order))}</p><label class="canteen-status-label" for="status-${escapeHtml(order.id)}">Atualizar status<select id="status-${escapeHtml(order.id)}" data-order-id="${escapeHtml(order.id)}">${statusOptions(order.status)}</select></label></article>`;
}

function canteenMenuProduct(product) {
  return `<article class="canteen-menu-card"><div class="canteen-menu-preview">${productCard({ ...product, available: true }, { compact: true })}</div><form data-menu-form="${escapeHtml(product.id)}"><label>Nome<input name="name" value="${escapeHtml(product.name)}" required /></label><label>Descrição<input name="description" value="${escapeHtml(product.description || '')}" /></label><div class="canteen-form-row"><label>Preço (R$)<input name="price" type="text" inputmode="decimal" autocomplete="off" value="${(product.price / 100).toFixed(2).replace('.', ',')}" required /></label><label>Categoria<select name="categoryId">${Object.entries(CATEGORY_LABELS).map(([value, label]) => `<option value="${value}" ${value === product.categoryId ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div><label class="canteen-checkbox"><input name="available" type="checkbox" ${product.available !== false ? 'checked' : ''} /> Disponível para os alunos</label><button class="primary-action" type="submit">Salvar item</button><p class="canteen-form-feedback" aria-live="polite"></p></form></article>`;
}

async function renderCanteenMenu() {
  pageShell('canteen-menu', `<section class="page-heading canteen-heading"><span class="section-kicker">CARDÁPIO</span><h1>Editar cardápio</h1><p>Atualize os itens que os alunos encontram no pedido.</p></section><section class="canteen-menu-grid" id="canteen-menu-grid"><p class="loading-note">Carregando itens...</p></section>`, { role: 'canteen' });

  const products = await loadProducts();
  const grid = document.querySelector('#canteen-menu-grid');
  grid.innerHTML = products.map(canteenMenuProduct).join('');
  grid.querySelectorAll('[data-menu-form]').forEach((form) => form.addEventListener('submit', (event) => {
    event.preventDefault();
    const product = products.find((item) => item.id === form.dataset.menuForm);
    if (!product) return;
    const priceCents = parsePriceInput(form.elements.price.value);
    const feedback = form.querySelector('.canteen-form-feedback');
    if (priceCents === null) {
      feedback.textContent = 'Informe um preço válido, por exemplo 7,50.';
      feedback.dataset.state = 'error';
      return;
    }
    const categoryId = form.elements.categoryId.value;
    saveCatalogProduct({
      ...product,
      name: form.elements.name.value.trim(),
      description: form.elements.description.value.trim(),
      price: priceCents,
      categoryId,
      category: CATEGORY_LABELS[categoryId],
      available: form.elements.available.checked,
    });
    feedback.textContent = 'Item salvo para o cardápio dos alunos.';
    feedback.dataset.state = 'success';
  }));
}

function renderCanteenStudents() {
  const accounts = getLocalAccounts().filter((account) => account.role !== 'canteen');
  const students = accounts.length
    ? accounts.map((account) => `<article class="canteen-student-card"><div class="student-avatar">${escapeHtml((account.name || 'A').charAt(0).toUpperCase())}</div><div><h2>${escapeHtml(account.name || 'Aluno')}</h2><p>${escapeHtml(account.email || 'E-mail não informado')}</p><span>Matrícula: ${escapeHtml(account.studentId || 'Não informada')}</span><small>${escapeHtml(account.className || 'Turma não informada')}</small></div></article>`).join('')
    : '<div class="canteen-empty"><h2>Nenhum aluno cadastrado</h2><p>Os alunos criados neste navegador aparecerão aqui.</p></div>';
  pageShell('canteen-students', `<section class="page-heading canteen-heading"><span class="section-kicker">ALUNOS</span><h1>Alunos cadastrados</h1><p>Consulte os alunos que podem fazer pedidos nesta instalação.</p></section><div class="student-count"><strong>${accounts.length}</strong><span>${accounts.length === 1 ? 'aluno cadastrado' : 'alunos cadastrados'}</span></div><section class="canteen-student-grid">${students}</section>`, { role: 'canteen' });
}

export function renderCanteen() {
  const activeUser = getActiveUser();
  if (!getAccessToken() || !isCanteenUser(activeUser)) {
    pageShell('canteen', `<section class="access-denied"><span class="section-kicker">ÁREA RESTRITA</span><h1>Acesso da cantina</h1><p>Entre com o usuário administrativo para confirmar pedidos e atualizar os status.</p><button class="primary-action" type="button" data-open-login>Entrar como cantina</button></section>`, { role: 'canteen' });
    return;
  }

  const view = new URLSearchParams(window.location.search).get('view') || 'orders';
  if (view === 'menu') { renderCanteenMenu(); return; }
  if (view === 'students') { renderCanteenStudents(); return; }

  pageShell('canteen', `<section class="page-heading canteen-heading"><span class="section-kicker">PAINEL DA CANTINA</span><h1>Pedidos para preparar</h1><p>Confirme cada pedido e atualize o status para o aluno acompanhar.</p></section><section class="canteen-stats"><article><strong id="canteen-total">0</strong><span>Pedidos recebidos</span></article><article><strong id="canteen-preparing">0</strong><span>Em preparo</span></article><article><strong id="canteen-ready">0</strong><span>Prontos para retirada</span></article></section><section class="canteen-orders" id="canteen-orders" aria-live="polite"></section>`, { role: 'canteen' });
  const render = () => {
    const orders = readLocalOrders();
    document.querySelector('#canteen-total').textContent = orders.length;
    document.querySelector('#canteen-preparing').textContent = orders.filter((order) => order.status === 'preparing').length;
    document.querySelector('#canteen-ready').textContent = orders.filter((order) => order.status === 'ready').length;
    document.querySelector('#canteen-orders').innerHTML = orders.length
      ? orders.map(canteenOrderCard).join('')
      : '<div class="canteen-empty"><h2>Nenhum pedido recebido</h2><p>Novos pedidos aparecerão aqui assim que um aluno confirmar a compra.</p></div>';
    document.querySelectorAll('[data-order-id]').forEach((select) => select.addEventListener('change', () => {
      updateLocalOrderStatus(select.dataset.orderId, select.value);
      render();
    }));
  };
  render();
}
