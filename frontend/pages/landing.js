//! Landing page: navbar compartilhada e produtos em destaque.

import { getAccessToken } from '../api.js';
import { bindAddButtons } from '../lib/cart.js';
import { productCard } from '../lib/cards.js';
import { loadProducts, selectFeaturedProducts } from '../lib/catalog.js';
import { createNavbar } from '../navbar.js';

async function renderFeaturedProducts() {
  const grid = document.querySelector('#featured-products');
  if (!grid) return;
  const featured = selectFeaturedProducts(await loadProducts());
  grid.innerHTML = featured.length
    ? featured.map((product) => productCard(product, { featured: true })).join('')
    : '<p class="empty-note">Cardápio indisponível no momento.</p>';
  bindAddButtons(grid, featured);
}

export function initLanding() {
  document.body.classList.remove('app-screen');
  document.body.classList.remove('modal-open');
  delete document.body.dataset.page;
  const navbarHost = document.querySelector('[data-shared-navbar]');
  if (navbarHost) navbarHost.outerHTML = `<div class="app-navbar-shell">${createNavbar('home', { showAuth: !getAccessToken(), showLogout: Boolean(getAccessToken()) })}</div>`;
  if (window.location.hash === '#inicio') {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    window.requestAnimationFrame(() => window.scrollTo(0, 0));
    window.setTimeout(() => window.scrollTo(0, 0), 80);
  }
  renderFeaturedProducts();
}
