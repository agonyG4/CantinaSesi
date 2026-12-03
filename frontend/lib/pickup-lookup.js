//! Busca de retirada para a fila já autorizada da cantina.
//! Somente o código admite consultas ao histórico. Busca por nome não usa e-mail nem matrícula.

export const pickupCode = (value) => String(value ?? '').replace(/\s/g, '').toUpperCase();

export function pickupName(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim();
}

export function validPickupName(name) {
  return /\p{Letter}/u.test(name) && name.replace(/\s/g, '').length >= 3;
}

export function matchesPickup(order, search) {
  if (!search?.value) return false;
  if (search.mode === 'code') return pickupCode(order.pickup_code) === search.value;
  if (search.mode !== 'name' || order.status !== 'ready' || !validPickupName(search.value)) return false;
  const name = pickupName(order.student_name);
  if (!name) return false;
  const words = name.split(' ');
  return search.value.split(' ').every((term) => words.some((word) => word.startsWith(term)));
}

export function canDeliverPickup(order, stage, search, offline) {
  return stage === 'ready' && order.status === 'ready'
    && !(search?.mode === 'name' && offline) && matchesPickup(order, search);
}
