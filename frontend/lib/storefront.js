import { bindAddButtons } from './cart.js';
import { productImageMarkup } from './cards.js';
import { escapeHtml } from './dom.js';
import { money } from './format.js';

async function fetchJson(path) {
  try {
    const response = await fetch(path, { signal: AbortSignal.timeout(3500) });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export async function loadStorefront() {
  return await fetchJson('/storefront.json') ?? {};
}

function highlightsMarkup(products, { offers = false } = {}) {
  return products.map((product) => `
    <article class="highlight-product">
      ${productImageMarkup(product, 'highlight-picture')}
      <div class="highlight-copy">
        <h3>${escapeHtml(product.name)}</h3>
        <div class="highlight-price">${offers ? `<del>${money(product.previousPrice)}</del>` : ''}<strong>${money(product.price)}</strong></div>
      </div>
      <button class="highlight-add" type="button" data-add-product="${escapeHtml(product.id)}"
        aria-label="Adicionar ${escapeHtml(product.name)}" title="Adicionar ao carrinho">+</button>
    </article>`).join('');
}

export async function renderOrderHighlights(container, productsPromise) {
  const [products, ranking, storefront] = await Promise.all([
    productsPromise, fetchJson('/api/v1/orders/popular-products'), loadStorefront(),
  ]);
  if (!container.isConnected || !products.length) return;

  const available = new Map(products.filter((product) => product.available !== false)
    .map((product) => [product.id, product]));
  const rankedIds = Array.isArray(ranking?.product_ids) ? ranking.product_ids : [];
  const popular = [...new Set(rankedIds)].map((id) => available.get(id)).filter(Boolean).slice(0, 4);
  const offers = [];
  const promoted = new Set();
  const promotions = Array.isArray(storefront.promotions) ? storefront.promotions : [];
  for (const promotion of promotions) {
    const { productId, previousPrice } = promotion ?? {};
    const product = available.get(productId);
    if (!product || promoted.has(productId) || !Number.isSafeInteger(previousPrice)
      || previousPrice <= product.price) continue;
    offers.push({ ...product, previousPrice });
    promoted.add(productId);
    if (offers.length === 4) break;
  }
  const featured = popular.length ? popular : [...available.values()].filter((product) => product.image).slice(0, 3);
  if (!featured.length && !offers.length) return;

  container.innerHTML = `
    <header class="order-highlights-header">
      <h2>Peça na cantina</h2>
      <a href="/cardapio">Ver cardápio <span aria-hidden="true">→</span></a>
    </header>
    ${featured.length ? `<section class="highlight-section">
      <h3>${popular.length ? 'Mais pedidos' : 'Destaques do cardápio'}</h3>
      <div class="highlight-row">${highlightsMarkup(featured)}</div>
    </section>` : ''}
    <section class="highlight-section highlight-offers">
      <h3>Promoções</h3>
      ${offers.length ? `<div class="highlight-row">${highlightsMarkup(offers, { offers: true })}</div>`
        : '<p>Sem promoções ativas no momento.</p>'}
    </section>`;
  container.hidden = false;
  bindAddButtons(container, [...available.values()], { addedLabel: '✓' });
}
