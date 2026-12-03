//! Catálogo: normalização e carregamento.
//!
//! A fonte da verdade é a API (`/api/v1/products`). O snapshot
//! `frontend/data/catalog.json` existe apenas para quando a API está fora do
//! ar e é regenerado por `scripts/sync-catalog.mjs`; não deve ser editado à mão.

import { apiErrorMessage, apiRequest, isLocalSession } from '../api.js';
import { productPhotoPath } from './product-photo.js';
import { readJson, CATALOG_OVERRIDES_KEY } from './storage.js';

export const CATEGORY_LABELS = { snacks: 'Lanche', drinks: 'Bebida', bakery: 'Padaria', sweets: 'Doce', healthy: 'Saudável' };

const DEFAULT_CATEGORIES = [
  ['snacks', 'Snacks', 'Lanches'],
  ['drinks', 'Drinks', 'Bebidas'],
  ['bakery', 'Bakery', 'Padaria'],
  ['sweets', 'Sweets', 'Doces'],
  ['healthy', 'Healthy', 'Saudáveis'],
];

function normalizeCategory({ id, name }) {
  const key = id.replace(/^category_/, '');
  const seeded = DEFAULT_CATEGORIES.find(([value, original]) => value === key && original === name);
  return { id: key, apiId: id, name: seeded?.[2] ?? name };
}

export async function loadCategories({ strict = false } = {}) {
  try {
    const response = await fetch('/api/v1/categories');
    if (!response.ok) throw new Error('Não foi possível carregar as categorias.');
    const { items } = await response.json();
    return items.map(normalizeCategory);
  } catch (error) {
    if (strict) throw error;
    return DEFAULT_CATEGORIES.map(([id, , name]) => ({ id, apiId: `category_${id}`, name }));
  }
}

export function nameCategories(products, categories) {
  const labels = new Map(categories.map(({ id, name }) => [id, name]));
  return products.map((product) => ({
    ...product,
    category: labels.get(product.categoryId) ?? product.category,
  }));
}

const PRODUCT_IMAGES = {
  'hamburgao-duplo': '/assets/burger-figma.png',
  'pao-de-queijo': '/assets/pao-de-queijo.png',
  'coxinha': '/assets/coxinha.svg',
  'coxinha-frango': '/assets/coxinha.svg',
  'pastel-carne': '/assets/coxinha.svg',
  'brigadeiro': '/assets/brigadeiro.svg',
  'brownie': '/assets/brigadeiro.svg',
  'bolo-cenoura': '/assets/brigadeiro.svg',
  'suco-laranja': '/assets/suco-laranja.png',
  'suco-goiaba': '/assets/suco-laranja.png',
  'agua-mineral': '/assets/suco-laranja.png',
  'achocolatado': '/assets/suco-laranja.png',
  'refresco': '/assets/suco-laranja.png',
  'misto-quente': '/assets/buns.png',
  'sanduiche-natural': '/assets/buns.png',
  'salgado-assado': '/assets/buns.png',
  'salada-de-frutas': '/assets/suco-laranja.png',
  'tapioca-queijo': '/assets/pao-de-queijo.png',
};

const featuredSlots = [
  { id: 'product_hamburgao_duplo', tag: 'DESTAQUE', tagClass: 'tag-red' },
  { id: 'product_pao_de_queijo', tag: 'RÁPIDO', tagClass: 'tag-yellow' },
  { id: 'product_suco_laranja', tag: 'BEBIDA', tagClass: 'tag-black' },
];

function productImage(product) {
  const id = String(product.id || '').toLowerCase();
  const key = id.replace(/^product_/, '').replace(/_/g, '-');
  if (PRODUCT_IMAGES[id]) return PRODUCT_IMAGES[id];
  if (PRODUCT_IMAGES[key]) return PRODUCT_IMAGES[key];

  const text = `${product.name || ''} ${id}`.toLowerCase();
  if (/brigadeiro|brownie|bolo|chocolate/.test(text)) return '/assets/brigadeiro.svg';
  if (/coxinha|pastel|salgado/.test(text)) return '/assets/coxinha.svg';
  if (/p[aã]o de queijo|tapioca/.test(text)) return '/assets/pao-de-queijo.png';
  if (/suco|refresco|lim[aã]o|água|agua|achocolatado|goiaba|salada de frutas/.test(text)) return '/assets/suco-laranja.png';
  if (/hamburg|burger|x-salada|x-burger/.test(text)) return '/assets/burger-figma.png';
  return null;
}

function productTone(product, categoryId) {
  if (categoryId === 'drinks') return 'white';
  if (categoryId === 'sweets') return 'brown';
  if (categoryId === 'healthy') return 'green';
  if (categoryId === 'bakery') return 'yellow';
  const text = `${product.name || ''} ${product.id || ''}`.toLowerCase();
  if (/coxinha|pastel|salgado/.test(text)) return 'peach';
  return 'cream';
}

export function normalizeProduct(product) {
  const categoryId = String(product.categoryId || product.category_id || 'category_snacks').replace(/^category_/, '');
  return {
    ...product,
    category: CATEGORY_LABELS[categoryId] || product.category || 'Lanche',
    categoryId,
    image: product.has_photo === true ? productPhotoPath(product.id) : productImage(product),
    tone: String(product.id).toLowerCase().replace(/^product_/, '').replace(/_/g, '-') === 'pao-de-queijo'
      ? 'clear'
      : product.tone || productTone(product, categoryId),
  };
}

/** Escolhe os destaques da landing entre os produtos carregados. */
export function selectFeaturedProducts(products) {
  const selected = featuredSlots
    .map((feature) => {
      const product = products.find((item) => item.id === feature.id);
      return product ? { ...product, tag: feature.tag, tagClass: feature.tagClass } : null;
    })
    .filter(Boolean);
  return selected.length ? selected : products.slice(0, 3);
}

function applyCatalogOverrides(products) {
  if (!isLocalSession()) return products;
  const overrides = readJson(CATALOG_OVERRIDES_KEY, {});
  return products.map((product) => ({ ...product, ...(overrides[product.id] || {}) }));
}

function normalizeList(payload) {
  const items = Array.isArray(payload?.items) ? payload.items : payload?.products;
  if (!Array.isArray(items)) throw new Error('Cardápio em formato inválido.');
  return items.map(normalizeProduct);
}

/**
 * Carrega o cardápio: API → snapshot offline → lista vazia.
 *
 * `includeUnavailable` é usado pelo painel da cantina; a loja do aluno só vê
 * itens disponíveis, como a própria API já filtra por padrão.
 */
export async function loadProducts({ includeUnavailable = false, strict = false } = {}) {
  const query = includeUnavailable ? '?include_unavailable=true' : '';
  try {
    const response = await fetch(`/api/v1/products${query}`);
    if (!response.ok) throw new Error('catalog unavailable');
    const products = normalizeList(await response.json());
    return applyCatalogOverrides(products);
  } catch (error) {
    if (strict) throw error;
    try {
      const response = await fetch('/data/catalog.json');
      if (!response.ok) throw new Error('local catalog unavailable');
      const products = normalizeList(await response.json())
        .filter((product) => includeUnavailable || product.available !== false);
      if (!products.length) throw new Error('empty local catalog');
      return applyCatalogOverrides(products);
    } catch {
      return [];
    }
  }
}

/**
 * Salva um item do cardápio.
 *
 * Sessões de demonstração (token `local:`) guardam o override no navegador;
 * sessões reais gravam na API, que é a fonte da verdade.
 */
export async function updateCatalogProduct(product) {
  if (isLocalSession()) {
    const overrides = readJson(CATALOG_OVERRIDES_KEY, {});
    overrides[product.id] = product;
    localStorage.setItem(CATALOG_OVERRIDES_KEY, JSON.stringify(overrides));
    return product;
  }

  const response = await apiRequest(`/api/v1/products/${encodeURIComponent(product.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      name: product.name,
      description: product.description,
      price: product.price,
      category_id: product.categoryApiId ?? `category_${product.categoryId}`,
    }),
  });
  if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível salvar o item.'));

  const saved = await response.json();
  const available = product.available !== false;
  if (saved.available === available) return normalizeProduct(saved);

  const availability = await apiRequest(`/api/v1/products/${encodeURIComponent(product.id)}/availability`, {
    method: 'PATCH',
    body: JSON.stringify({ available }),
  });
  if (!availability.ok) throw new Error(await apiErrorMessage(availability, 'Não foi possível atualizar a disponibilidade.'));

  return normalizeProduct(await availability.json());
}

/** Adiciona um produto ao cardápio compartilhado. */
export async function createCatalogProduct(product) {
  const response = await apiRequest('/api/v1/products', {
    method: 'POST',
    body: JSON.stringify({
      name: product.name,
      description: product.description,
      price: product.price,
      category_id: product.categoryApiId,
      available: product.available,
    }),
  });
  if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível adicionar o item.'));
  return normalizeProduct(await response.json());
}

/** Troca somente a foto do produto no cardápio compartilhado. */
export async function updateCatalogPhoto(id, image) {
  const response = await apiRequest(productPhotoPath(id), {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: image,
  });
  if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível salvar a foto.'));
  return normalizeProduct(await response.json());
}
