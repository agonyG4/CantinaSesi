//! Códigos de retirada: servidor (quatro caracteres) e demo local (seis).

export const pickupCode = (value) => String(value ?? '').replace(/\s/g, '').toUpperCase();

export function validPickupCode(code, local = false) {
  return code.length === (local ? 6 : 4) && /^[A-Z0-9]+$/.test(code);
}

export function findLocalPickup(orders, code) {
  if (!validPickupCode(code, true)) return null;
  const matches = orders.filter((order) => order.status === 'ready' && pickupCode(order.pickup_code) === code);
  return matches.length === 1 ? matches[0] : null;
}

const foldName = (value) => String(value ?? '')
  .normalize('NFD')
  .replace(/\p{M}/gu, '')
  .toLocaleLowerCase('pt-BR')
  .replace(/[^a-z0-9]/g, '');

export function findLocalPickupsByName(orders, name) {
  const term = foldName(name);
  if (term.length < 2) return [];
  return orders.filter((order) => order.status === 'ready' && foldName(order.student_name).includes(term));
}
