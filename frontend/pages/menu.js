//! Tela do cardápio do aluno.

import { pageShell } from '../lib/app-shell.js';
import { bindAddButtons } from '../lib/cart.js';
import { productCard } from '../lib/cards.js';
import { loadProducts } from '../lib/catalog.js';

export async function renderMenu() {
  pageShell('menu', `<section class="page-heading"><h1>Cardápio</h1><p>Escolha seus itens e monte o pedido antes do intervalo.</p></section><section class="catalog-controls"><label class="search-control"><span aria-hidden="true">⌕</span><input id="product-search" placeholder="Buscar produto..." /></label><div class="category-controls"><button class="filter-button is-selected" data-category="all">Todos</button><button class="filter-button" data-category="snacks">Lanches</button><button class="filter-button" data-category="drinks">Bebidas</button><button class="filter-button" data-category="bakery">Padaria</button><button class="filter-button" data-category="sweets">Doces</button><button class="filter-button" data-category="healthy">Saudáveis</button></div></section><section class="catalog-grid" id="catalog-grid" aria-live="polite"><p class="loading-note">Carregando cardápio...</p></section><section class="catalog-summary"><div><strong id="available-count">0 produtos disponíveis hoje</strong><small>Valores ilustrativos para o pedido.</small></div><a class="small-red-button" href="/carrinho">Ir para o carrinho</a></section>`);

  const products = await loadProducts();
  const grid = document.querySelector('#catalog-grid');
  const render = () => {
    const search = document.querySelector('#product-search').value.trim().toLowerCase();
    const category = document.querySelector('.filter-button.is-selected')?.dataset.category || 'all';
    const filtered = products.filter((item) => (category === 'all' || item.categoryId === category) && (!search || `${item.name} ${item.description}`.toLowerCase().includes(search)));
    grid.innerHTML = filtered.length ? filtered.map((item) => productCard(item)).join('') : '<p class="empty-note">Nenhum produto encontrado.</p>';
    document.querySelector('#available-count').textContent = `${products.filter((item) => item.available !== false).length} produtos disponíveis hoje`;
    bindAddButtons(grid, products);
  };

  document.querySelector('#product-search').addEventListener('input', render);
  document.querySelectorAll('.filter-button').forEach((button) => button.addEventListener('click', () => {
    document.querySelectorAll('.filter-button').forEach((item) => item.classList.remove('is-selected'));
    button.classList.add('is-selected');
    render();
  }));
  render();
}
