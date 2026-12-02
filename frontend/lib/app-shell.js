//! Shell das telas internas: rota atual, navbar e contador do carrinho.

import { createNavbar } from '../navbar.js';
import { getAccessToken } from '../api.js';
import { cartCount } from './cart-storage.js';

const pageTitles = {
  menu: 'Cardápio',
  cart: 'Carrinho',
  orders: 'Meus pedidos',
  canteen: 'Painel da cantina',
  'canteen-pickup': 'Retirada no balcão',
  'canteen-menu': 'Painel da cantina',
  'canteen-students': 'Painel da cantina',
};

export function currentRoute() {
  return window.location.pathname.replace(/\/$/, '') || '/';
}

export function updateCartCount() {
  const count = cartCount();
  document.querySelectorAll('[data-cart-count]').forEach((node) => { node.textContent = count || ''; });
}

export function pageShell(active, content, navOptions = {}) {
  document.body.classList.add('app-screen');
  document.body.classList.remove('modal-open');
  document.body.dataset.page = active;
  const authenticated = Boolean(getAccessToken());
  const effectiveNavOptions = {
    ...navOptions,
    showAuth: navOptions.showAuth ?? !authenticated,
    showLogout: navOptions.showLogout ?? authenticated,
  };
  document.body.innerHTML = `<div class="app-screen-shell">${createNavbar(active, effectiveNavOptions)}<main class="app-main">${content}</main></div>`;
  document.title = `Sabor Digital | ${pageTitles[active] || 'Cantina SESI'}`;
  updateCartCount();
}

export function refreshNavbar() {
  const active = document.body.dataset.page || 'home';
  const currentHeader = document.querySelector('.app-header');
  if (!currentHeader) return;
  const authenticated = Boolean(getAccessToken());
  const role = active.startsWith('canteen') ? 'canteen' : 'student';
  currentHeader.outerHTML = createNavbar(active, { role, showAuth: !authenticated, showLogout: authenticated });
  updateCartCount();
}
