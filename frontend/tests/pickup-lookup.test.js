import assert from 'node:assert/strict';
import test from 'node:test';
import { findLocalPickup, pickupCode, validPickupCode } from '../lib/pickup-lookup.js';

test('pickup requires the complete exact server or demo code', () => {
  assert.equal(pickupCode(' a2 b4 '), 'A2B4');
  assert.equal(validPickupCode('A2B4'), true);
  assert.equal(validPickupCode('A2B'), false);
  assert.equal(validPickupCode('A2-B'), false);
  assert.equal(validPickupCode('A2B4C6'), false);
  assert.equal(validPickupCode('A2B4C6', true), true);
});

test('local pickup selects only a single exact ready order', () => {
  const order = { id: 'demo', pickup_code: 'A2B4C6', status: 'ready' };
  assert.equal(findLocalPickup([order], 'A2B4C6'), order);
  assert.equal(findLocalPickup([order], 'A2B4'), null);
  assert.equal(findLocalPickup([order], 'A2B4C5'), null);
  assert.equal(findLocalPickup([{ ...order, status: 'delivered' }], 'A2B4C6'), null);
  assert.equal(findLocalPickup([order, { ...order, id: 'other' }], 'A2B4C6'), null);
});
