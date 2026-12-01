//! Catálogo: normalização, imagens, tons e carregamento (API → JSON → fallback).

import { readJson, CATALOG_OVERRIDES_KEY } from './storage.js';

export const CATEGORY_LABELS = { snacks: 'Lanche', drinks: 'Bebida', bakery: 'Padaria', sweets: 'Doce', healthy: 'Saudável' };

const PRODUCT_IMAGES = {
  'hamburgao-duplo': '/assets/burger-figma.png',
  'pao-de-queijo': '/assets/pao-de-queijo.png',
  'coxinha': '/assets/coxinha.svg',
  'coxinha-frango': '/assets/coxinha.svg',
  'brigadeiro': '/assets/brigadeiro.svg',
  'brownie': '/assets/brigadeiro.svg',
  'bolo-cenoura': '/assets/brigadeiro.svg',
  'suco-laranja': '/assets/suco-laranja.png',
  'suco-goiaba': '/assets/suco-laranja.png',
  'agua-mineral': '/assets/suco-laranja.png',
  'achocolatado': '/assets/suco-laranja.png',
  'refresco': '/assets/suco-laranja.png',
  'pastel-carne': '/assets/buns.png',
  'misto-quente': '/assets/buns.png',
  'sanduiche-natural': '/assets/buns.png',
  'salgado-assado': '/assets/buns.png',
  'salada-de-frutas': '/assets/suco-laranja.png',
};

const PRODUCT_DESCRIPTIONS = {
  'product_brigadeiro': 'Doce de chocolate com granulado.',
  'product_coxinha': 'Coxinha de frango com massa crocante.',
  'product_pao_de_queijo': 'Pão de queijo quentinho para o intervalo.',
  'product_refresco': 'Refresco de limão gelado, 300 ml.',
};

const fallbackProducts = [
  { id: 'hamburgao-duplo', name: 'Hamburgão duplo', description: 'Pão, carne, molho e bacon.', price: 900, category: 'Lanche', categoryId: 'snacks', image: '/assets/burger-figma.png', tone: 'cream' },
  { id: 'pao-de-queijo', name: 'Pão de queijo', description: 'Porção quentinha para o intervalo.', price: 450, category: 'Rápido', categoryId: 'snacks', image: '/assets/pao-de-queijo.png', tone: 'yellow' },
  { id: 'coxinha', name: 'Coxinha', description: 'Coxinha de frango com recheio cremoso.', price: 900, category: 'Lanche', categoryId: 'snacks', image: '/assets/coxinha.svg', tone: 'peach' },
  { id: 'suco-laranja', name: 'Suco de laranja', description: '300ml', price: 400, category: 'Bebida', categoryId: 'drinks', image: '/assets/suco-laranja.png', tone: 'white' },
  { id: 'agua-mineral', name: 'Água mineral', description: 'Garrafa de 500 ml sem gás.', price: 400, category: 'Bebida', categoryId: 'drinks', image: '/assets/suco-laranja.png', tone: 'white' },
  { id: 'brownie', name: 'Brownie', description: 'Brownie de chocolate com casquinha.', price: 600, category: 'Doce', categoryId: 'sweets', image: '/assets/brigadeiro.svg', tone: 'brown' },
  { id: 'sanduiche-natural', name: 'Sanduíche natural', description: 'Pão, presunto e queijo, tomate e salada.', price: 600, category: 'Saudável', categoryId: 'healthy', image: '/assets/buns.png', tone: 'cream' },
  { id: 'salgado-assado', name: 'Salgado assado', description: 'Assado quentinho para o intervalo.', price: 700, category: 'Indisponível', categoryId: 'snacks', image: '/assets/buns.png', tone: 'green', available: false },
];

export const featuredProducts = [
  { ...fallbackProducts[0], tag: 'MAIS PEDIDO', tagClass: 'tag-red' },
  { ...fallbackProducts[1], tag: 'RÁPIDO', tagClass: 'tag-yellow' },
  { ...fallbackProducts[3], tag: 'BEBIDA', tagClass: 'tag-black' },
];

function productImage(product) {
  const id = String(product.id || '').toLowerCase();
  const key = id.replace(/^product_/, '');
  if (PRODUCT_IMAGES[id]) return PRODUCT_IMAGES[id];
  if (PRODUCT_IMAGES[key]) return PRODUCT_IMAGES[key];

  const text = `${product.name || ''} ${id}`.toLowerCase();
  if (/brigadeiro|brownie|bolo|chocolate/.test(text)) return '/assets/brigadeiro.svg';
  if (/coxinha|pastel|salgado/.test(text)) return '/assets/coxinha.svg';
  if (/p[aã]o de queijo|tapioca/.test(text)) return '/assets/pao-de-queijo.png';
  if (/suco|refresco|lim[aã]o|água|agua|achocolatado|goiaba/.test(text)) return '/assets/suco-laranja.png';
  if (/hamburg|burger|x-salada|x-burger/.test(text)) return '/assets/burger-figma.png';
  return '/assets/buns.png';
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
    description: PRODUCT_DESCRIPTIONS[product.id] || product.description,
    image: productImage(product),
    tone: product.tone || productTone(product, categoryId),
  };
}

function applyCatalogOverrides(products) {
  const overrides = readJson(CATALOG_OVERRIDES_KEY, {});
  return products.map((product) => ({ ...product, ...(overrides[product.id] || {}) }));
}

export function saveCatalogProduct(product) {
  const overrides = readJson(CATALOG_OVERRIDES_KEY, {});
  overrides[product.id] = product;
  localStorage.setItem(CATALOG_OVERRIDES_KEY, JSON.stringify(overrides));
}

export async function loadProducts() {
  try {
    const response = await fetch('/api/v1/products');
    if (!response.ok) throw new Error('catalog unavailable');
    const payload = await response.json();
    if (!Array.isArray(payload.items) || !payload.items.length) throw new Error('empty catalog');
    return applyCatalogOverrides(payload.items.map(normalizeProduct));
  } catch {
    try {
      const response = await fetch('/data/catalog.json');
      if (!response.ok) throw new Error('local catalog unavailable');
      const payload = await response.json();
      if (!Array.isArray(payload.products) || !payload.products.length) throw new Error('empty local catalog');
      return applyCatalogOverrides(payload.products.map(normalizeProduct));
    } catch {
      return applyCatalogOverrides(fallbackProducts);
    }
  }
}
