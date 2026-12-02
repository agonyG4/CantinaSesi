//! Markup compartilhado de produto e item de carrinho.

import { money } from './format.js';
import { escapeHtml } from './dom.js';

export function productImageMarkup(product, className = 'catalog-product-image') {
  const image = product.image
    ? `<img src="${escapeHtml(product.image)}" alt="" decoding="async" loading="lazy" />`
    : '<span class="no-product-image">Sem foto</span>';
  return `<div class="${className} tone-${escapeHtml(product.tone || 'cream')}">${image}</div>`;
}

export function productCard(product, { compact = false, featured = false } = {}) {
  const disabled = product.available === false;
  const classes = [
    'catalog-product',
    compact ? 'is-compact' : '',
    featured ? 'is-featured' : '',
    product.categoryId === 'drinks' ? 'is-drink' : '',
    disabled ? 'is-disabled' : '',
  ].filter(Boolean).join(' ');
  const badge = featured && product.tag
    ? `<span class="product-tag ${escapeHtml(product.tagClass || 'tag-red')}">${escapeHtml(product.tag)}</span>`
    : `<span class="category-badge badge-${escapeHtml(product.categoryId || 'snacks')}">${escapeHtml(product.category || 'Lanche')}</span>`;
  const action = disabled
    ? '<span class="unavailable-label">Indisponível</span>'
    : `<button class="${featured ? 'add-button add-red' : 'small-red-button'}" data-add-product="${escapeHtml(product.id)}" type="button">Adicionar</button>`;
  const picture = product.image
    ? productImageMarkup(product)
    : '';
  return `<article class="${classes}${picture ? '' : ' catalog-product--text'}">${picture}${badge}<h3>${escapeHtml(product.name)}</h3><p>${escapeHtml(product.description || '')}</p><div class="product-footer"><strong>${money(product.price)}</strong>${action}</div></article>`;
}

export function cartItem(item) {
  const picture = item.image ? `<img src="${escapeHtml(item.image)}" alt="" decoding="async" />` : '';
  return `<article class="cart-item"><div class="cart-thumb tone-${escapeHtml(item.tone || 'cream')}" aria-hidden="true">${picture}</div><div class="cart-item-copy"><strong>${escapeHtml(item.name)}</strong><span>${money(item.unitPrice)} cada</span><div class="quantity-control"><button data-decrease="${escapeHtml(item.productId)}" aria-label="Diminuir quantidade">−</button><span>${item.quantity}</span><button data-increase="${escapeHtml(item.productId)}" aria-label="Aumentar quantidade">+</button></div></div><div class="cart-item-price"><strong>${money(item.unitPrice * item.quantity)}</strong><button data-remove="${escapeHtml(item.productId)}">Remover</button></div></article>`;
}
