//! Status, rótulos e persistência local de pedidos.

import { getSessionUser } from '../api.js';
import { readJson, CURRENT_ORDER_KEY, ORDERS_KEY } from './storage.js';

export const orderStatuses = [
  ['pending', 'Aguardando confirmação'],
  ['confirmed', 'Pedido confirmado'],
  ['preparing', 'Em preparo'],
  ['ready', 'Pronto para retirada'],
  ['delivered', 'Entregue'],
  ['cancelled', 'Cancelado'],
];

export const orderStatusLabels = Object.fromEntries(orderStatuses);

export function orderStatusIndex(status) {
  return { pending: 0, confirmed: 0, preparing: 1, ready: 2, delivered: 3, cancelled: 3 }[status] ?? 0;
}

export function orderStatusLabel(status) {
  return (orderStatusLabels[status] || orderStatusLabels.pending).toUpperCase();
}

const allowedTransitions = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['ready'],
  ready: ['delivered'],
  delivered: [],
  cancelled: [],
};

/**
 * Opções do painel da cantina: o status atual (somente leitura) seguido dos
 * próximos status que a API aceita. Transições inválidas seriam recusadas com
 * 409, então nem aparecem.
 */
export function nextStatusOptions(currentStatus) {
  const currentLabel = orderStatusLabels[currentStatus] || 'Status atual';
  const next = (allowedTransitions[currentStatus] || [])
    .map((value) => `<option value="${value}">${orderStatusLabels[value]}</option>`)
    .join('');
  return `<option value="" selected disabled>${currentLabel}</option>${next}`;
}

export function orderIdLabel(order) {
  const pickupCode = order && typeof order === 'object' ? order.pickup_code : null;
  if (pickupCode) return `Pedido ${pickupCode}`;
  const value = String(order && typeof order === 'object' ? order.id || '' : order || '');
  if (!value) return '#—';
  if (value.startsWith('#')) return value;
  const local = value.match(/^local-order-(\d+)$/);
  if (local) return `#${local[1].slice(-6)}`;
  const numeric = value.match(/(\d+)$/);
  if (numeric) return `#${numeric[1]}`;
  return `#${value.replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase() || '—'}`;
}

export function orderItemsLabel(order) {
  return (order.items || [])
    .map((item) => `${item.product_name || item.name || 'Item'}${item.quantity > 1 ? ` (${item.quantity}x)` : ''}`)
    .join(' + ') || 'Itens do pedido';
}

export function saveCurrentOrder(order) {
  const savedOrder = { ...order, source: 'checkout', savedAt: new Date().toISOString() };
  localStorage.setItem(CURRENT_ORDER_KEY, JSON.stringify(savedOrder));
  const orders = readJson(ORDERS_KEY, []);
  const existing = Array.isArray(orders) ? orders.filter((item) => item.id !== savedOrder.id) : [];
  localStorage.setItem(ORDERS_KEY, JSON.stringify([savedOrder, ...existing]));
}

export function readLocalOrders() {
  const orders = readJson(ORDERS_KEY, []);
  if (Array.isArray(orders) && orders.length) return orders;
  const current = readJson(CURRENT_ORDER_KEY, null);
  return current ? [current] : [];
}

export function updateLocalOrderStatus(id, status) {
  const updatedAt = new Date().toISOString();
  const orders = readLocalOrders().map((order) => order.id === id ? { ...order, status, updatedAt } : order);
  localStorage.setItem(ORDERS_KEY, JSON.stringify(orders));
  const current = readJson(CURRENT_ORDER_KEY, null);
  if (current?.id === id) localStorage.setItem(CURRENT_ORDER_KEY, JSON.stringify({ ...current, status, updatedAt }));
}

function createPickupCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const values = crypto.getRandomValues(new Uint8Array(6));
  return [...values].map((value) => alphabet[value % alphabet.length]).join('');
}

export function createLocalOrder(cart) {
  const user = getSessionUser();
  return {
    id: `local-order-${Date.now()}`,
    student_id: user?.id || 'local_student',
    student_name: user?.name || 'Aluno',
    student_email: user?.email || '',
    status: 'pending',
    total: cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
    pickup_code: createPickupCode(),
    items: cart.map((item) => ({ product_id: item.productId, product_name: item.name, unit_price: item.unitPrice, quantity: item.quantity })),
  };
}
