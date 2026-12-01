//! Persistência pura do carrinho (sem DOM, sem modais).

import { CART_KEY } from './storage.js';

export function readCart() {
  try { return JSON.parse(localStorage.getItem(CART_KEY) || '[]'); } catch { return []; }
}

export function writeCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
}

export function clearCart() {
  localStorage.removeItem(CART_KEY);
}

export function cartCount() {
  return readCart().reduce((total, item) => total + item.quantity, 0);
}
