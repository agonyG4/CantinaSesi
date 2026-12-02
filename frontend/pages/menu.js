//! Tela do cardápio do aluno.

import { pageShell } from '../lib/app-shell.js';
import { bindAddButtons } from '../lib/cart.js';
import { productCard } from '../lib/cards.js';
import { loadCategories, loadProducts, nameCategories } from '../lib/catalog.js';
import { escapeHtml } from '../lib/dom.js';
import { renderOrderHighlights } from '../lib/storefront.js';

const normalizedSearch = (value) => value.toLocaleLowerCase('pt-BR')
  .normalize('NFD').replace(/\p{Diacritic}/gu, '');

export async function renderMenu() {
  pageShell('menu', `
    <section class="page-heading menu-heading">
      <h1>Cardápio</h1>
      <p>Escolha seu lanche e retire no balcão quando estiver pronto.</p>
    </section>
    <section class="order-highlights" id="order-highlights" aria-label="Destaques e promoções" hidden></section>
    <section class="catalog-controls" aria-label="Filtros do cardápio">
      <label class="search-control">
        <span aria-hidden="true">⌕</span>
        <input id="product-search" type="search" placeholder="Buscar no cardápio" aria-label="Buscar no cardápio" />
      </label>
      <div class="category-controls"></div>
    </section>
    <p class="catalog-result" id="available-count" role="status"></p>
    <section class="catalog-grid" id="catalog-grid"><p class="loading-note">Carregando cardápio…</p></section>
    <section class="catalog-summary"><a class="small-red-button" href="/carrinho">Ir para o carrinho</a></section>
  `);

  const productsPromise = loadProducts();
  renderOrderHighlights(document.querySelector('#order-highlights'), productsPromise);
  const [items, categories] = await Promise.all([productsPromise, loadCategories()]);
  const products = nameCategories(items, categories);
  const grid = document.querySelector('#catalog-grid');
  const controls = document.querySelector('.category-controls');
  const searchInput = document.querySelector('#product-search');
  const availableCategories = new Set(products.map((item) => item.categoryId));

  controls.innerHTML = [
    { id: '', name: 'Todos' },
    ...categories.filter((category) => availableCategories.has(category.id)),
  ].map(({ id, name }, index) => `
    <button type="button" class="filter-button${index ? '' : ' is-selected'}"
      aria-pressed="${!index}" data-category="${escapeHtml(id)}">${escapeHtml(name)}</button>
  `).join('');

  let category = '';
  function render() {
    const search = normalizedSearch(searchInput.value.trim());
    const filtered = products.filter((item) => (!category || item.categoryId === category)
      && normalizedSearch(`${item.name} ${item.description || ''}`).includes(search));
    grid.innerHTML = filtered.length
      ? filtered.map((item) => productCard(item)).join('')
      : `<p class="empty-note">${products.length ? 'Nenhum produto encontrado.' : 'Nenhum item disponível no momento.'}</p>`;
    document.querySelector('#available-count').textContent =
      `${filtered.length} ${filtered.length === 1 ? 'item' : 'itens'}`;
    bindAddButtons(grid, products);
  }

  searchInput.addEventListener('input', render);
  const filters = controls.querySelectorAll('.filter-button');
  filters.forEach((button) => button.addEventListener('click', () => {
    category = button.dataset.category;
    filters.forEach((filter) => {
      const selected = filter === button;
      filter.classList.toggle('is-selected', selected);
      filter.setAttribute('aria-pressed', String(selected));
    });
    render();
  }));
  render();
}
