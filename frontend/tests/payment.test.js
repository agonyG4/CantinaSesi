import test from 'node:test';
import assert from 'node:assert/strict';
import { bindPixCopy, checkoutPaymentOptions, demoPix, paymentInstructions, presentationReference, presentationQrPayload } from '../lib/payment.js';

test('checkout keeps real and non-payable Pix options separate', () => {
  const methods = (config, local = false) => checkoutPaymentOptions(config, local).map(([id]) => id);
  assert.deepEqual(methods(demoPix), ['canteen', 'pix_demo', 'pix_qr_demo']);
  assert.deepEqual(methods(demoPix, true), ['canteen', 'pix_demo', 'pix_qr_demo']);
  assert.deepEqual(methods({ code: 'configured', qr: true }), ['canteen', 'pix', 'pix_qr']);
  assert.deepEqual(methods({ code: 'configured' }), ['canteen', 'pix']);
  assert.deepEqual(methods({ code: 'configured', qr: true }, true), ['canteen']);
});

test('saved simulated orders always display demo instructions, even with real Pix configured', () => {
  const configured = { code: 'configured', qr: true };
  const order = { id: 'complete-id-1', payment_method: 'pix_qr_demo', total: 500 };
  const qr = paymentInstructions(order, configured);
  assert.match(qr, /Ambiente de apresentação · não efetua cobrança/);
  assert.match(qr, /Copiar referência/);
  assert.match(qr, /role="status"/);
  assert.match(qr, /src="data:image\/svg\+xml,/);
  assert.ok(qr.includes(presentationReference(order)));
  assert.doesNotMatch(qr, /simulação|configured|app do banco/i);
  assert.doesNotMatch(paymentInstructions({ payment_method: 'pix_demo', total: 500 }), /<img/);
  assert.match(paymentInstructions({ payment_method: 'pix_qr', total: 500 }, configured), /src="\/pix-qr\.png"/);
});

test('demo copy announces the copied value is not payable', async (t) => {
  const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => {
    if (navigator) Object.defineProperty(globalThis, 'navigator', navigator);
    else delete globalThis.navigator;
  });
  let copied;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText: async (value) => { copied = value; } } },
  });
  const status = {};
  const reference = presentationReference({ id: 'order-test' });
  const code = { value: reference, closest: () => ({}) };
  let click;
  const elements = {
    '[data-copy-pix]': { addEventListener: (_, callback) => { click = callback; } },
    '[data-pix-code]': code,
    '.payment-instructions [role="status"]': status,
  };
  bindPixCopy({ querySelector: (selector) => elements[selector] });
  await click();
  assert.equal(copied, reference);
  assert.match(status.textContent, /Não efetua cobrança/);
});

test('presentation QR contains only a non-payable per-order reference', () => {
  const order = { id: 'order-1234', pickup_code: 'PICKUP-SECRET', student_name: 'Name' };
  const ref = presentationReference(order);
  assert.equal(presentationReference(order), ref);
  assert.notEqual(presentationReference({ ...order, id: 'order-5678' }), ref);
  assert.match(ref, /^REF\/APR-[0-9A-Z]{7}$/);
  assert.equal(presentationQrPayload(ref), `CANTINA SESI / ${ref} / SEM COBRANCA`);
});
