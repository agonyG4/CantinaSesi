//! Status, rótulos e persistência local de pedidos.

import { getSessionUser } from '../api.js';
import { isSimulatedPayment } from './payment.js';
import { readJson, CURRENT_ORDER_KEY, ORDERS_KEY } from './storage.js';

export const orderStatusLabels = {
  ready: 'Pronto para retirada',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

export function normalizeOrderStatus(status) {
  return ['pending', 'confirmed', 'preparing'].includes(status) ? 'ready' : status;
}

export function orderStatusLabel(status) {
  return (orderStatusLabels[normalizeOrderStatus(status)] || 'Status indisponível').toUpperCase();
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
  if (Array.isArray(orders) && orders.length) return orders.map(normalizeLocalOrder);
  const current = readJson(CURRENT_ORDER_KEY, null);
  return current ? [normalizeLocalOrder(current)] : [];
}

function normalizeLocalOrder(order) {
  return { ...order, status: normalizeOrderStatus(order.status) };
}

export function updateLocalOrderStatus(id, status, paymentVerified = false) {
  const now = Date.now();
  const orders = readLocalOrders();
  const currentOrder = orders.find((order) => order.id === id);
  if (!currentOrder) throw new Error('Pedido não encontrado.');
  if (currentOrder.status !== 'ready' || !['delivered', 'cancelled'].includes(status)) {
    throw new Error('Este pedido já foi encerrado ou não está disponível para retirada.');
  }
  const updated = {
    ...currentOrder,
    status,
    payment_verified: !isSimulatedPayment(currentOrder.payment_method)
      && (paymentVerified || Boolean(currentOrder.payment_verified)),
    updatedAt: new Date(now).toISOString(),
    ...(['delivered', 'cancelled'].includes(status) ? { closed_at_ms: now } : {}),
  };
  const nextOrders = orders.map((order) => order.id === id ? updated : order);
  localStorage.setItem(ORDERS_KEY, JSON.stringify(nextOrders));
  const current = readJson(CURRENT_ORDER_KEY, null);
  if (current?.id === id) localStorage.setItem(CURRENT_ORDER_KEY, JSON.stringify(updated));
  return updated;
}

function createPickupCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const values = crypto.getRandomValues(new Uint8Array(6));
  return [...values].map((value) => alphabet[value % alphabet.length]).join('');
}

export function createLocalOrder(cart, paymentMethod = 'canteen') {
  const user = getSessionUser();
  return {
    id: `local-order-${Date.now()}`,
    student_id: user?.id || 'local_student',
    student_name: user?.name || 'Aluno',
    student_email: user?.email || '',
    status: 'ready',
    payment_method: isSimulatedPayment(paymentMethod) ? paymentMethod : 'canteen',
    created_at_ms: Date.now(),
    total: cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
    pickup_code: createPickupCode(),
    items: cart.map((item) => ({ product_id: item.productId, product_name: item.name, unit_price: item.unitPrice, quantity: item.quantity })),
  };
}
