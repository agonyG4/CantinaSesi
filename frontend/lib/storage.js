//! Chaves e leitura segura do armazenamento local.

export const CART_KEY = 'sabor-digital-cart';
export const PAYMENT_KEY = 'sabor-digital-payment';
export const CURRENT_ORDER_KEY = 'sabor-digital-current-order';
export const ORDERS_KEY = 'sabor-digital-orders';
export const PROFILE_KEY = 'sabor-digital-profile';
export const CATALOG_OVERRIDES_KEY = 'sabor-digital-catalog-overrides';

export function readJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; } catch { return fallback; }
}
