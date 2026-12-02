//! Operações de carrinho que dependem de sessão e de UI.

import { getAccessToken } from '../api.js';
import { openLoginModal } from '../login-modal.js';
import { readCart, writeCart, clearCart as clearStoredCart } from './cart-storage.js';

function announceCartChange() {
  document.dispatchEvent(new CustomEvent('cart-changed'));
}

export function saveCart(cart) {
  writeCart(cart);
  announceCartChange();
}

export function clearCart() {
  clearStoredCart();
  announceCartChange();
}

export function addToCart(product) {
  if (!product) return false;
  if (!getAccessToken()) {
    openLoginModal();
    return false;
  }
  const cart = readCart();
  const existing = cart.find((item) => item.productId === product.id);
  if (existing) existing.quantity += 1;
  else cart.push({
    productId: product.id,
    name: product.name,
    unitPrice: product.price,
    quantity: 1,
    description: product.description,
    image: product.image,
    tone: product.tone,
  });
  saveCart(cart);
  return true;
}

export function bindAddButtons(scope, products, { onChange, addedLabel = 'Adicionado' } = {}) {
  scope.querySelectorAll('[data-add-product]').forEach((button) => {
    button.addEventListener('click', () => {
      const product = products.find((item) => item.id === button.dataset.addProduct);
      if (!addToCart(product)) return;
      const originalLabel = button.textContent;
      button.textContent = addedLabel;
      button.disabled = true;
      window.setTimeout(() => {
        button.textContent = originalLabel;
        button.disabled = false;
      }, 900);
      onChange?.();
    });
  });
}
