import assert from 'node:assert/strict';
import test from 'node:test';
import { canDeliverPickup, matchesPickup, pickupCode, pickupName, validPickupName } from '../lib/pickup-lookup.js';

test('name pickup tolerates accents, spacing, order of names and partial names', () => {
  const query = { mode: 'name', value: pickupName('   OLIVÉIRA   JOÃ   ') };
  assert.equal(query.value, 'oliveira joa');
  assert.equal(matchesPickup({ student_name: 'João de Oliveira', status: 'ready' }, query), true);
  assert.equal(matchesPickup({ student_name: 'João Almeida', status: 'ready' }, query), false);
  assert.equal(validPickupName(pickupName('   J.  ')), false);
  assert.equal(validPickupName(pickupName('2401')), false);
});

test('name never matches a non-ready order, email or matrícula and cannot deliver offline', () => {
  const order = { student_name: 'Ana Luz', student_email: 'ana.luz@example.test', student_id: 'aluno-luz', status: 'ready' };
  const query = { mode: 'name', value: 'ana luz' };
  assert.equal(matchesPickup({ ...order, status: 'delivered' }, query), false);
  assert.equal(matchesPickup({ ...order, status: 'preparing' }, query), false);
  assert.equal(matchesPickup({ ...order, student_name: null }, query), false);
  assert.equal(canDeliverPickup(order, 'ready', query, true), false);
  assert.equal(canDeliverPickup(order, 'active', query, false), false);
  assert.equal(canDeliverPickup(order, 'ready', query, false), true);
  assert.equal(canDeliverPickup(order, 'ready', query, true), false);
});

test('code lookup still matches all statuses and only delivers ready orders', () => {
  const query = { mode: 'code', value: pickupCode(' a2 b4 ') };
  const order = { pickup_code: 'A2B4', status: 'ready' };
  assert.equal(matchesPickup({ ...order, status: 'delivered' }, query), true);
  assert.equal(canDeliverPickup({ ...order, status: 'delivered' }, 'ready', query, false), false);
  assert.equal(canDeliverPickup(order, 'ready', query, false), true);
  assert.equal(canDeliverPickup(order, 'ready', query, true), false);
});
