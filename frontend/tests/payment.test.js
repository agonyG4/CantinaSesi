import test from 'node:test';
import assert from 'node:assert/strict';
import { bindPixCopy, checkoutPaymentOptions, demoPix, paymentInstructions } from '../lib/payment.js';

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
  const qr = paymentInstructions({ payment_method: 'pix_qr_demo', total: 500 }, configured);
  assert.match(qr, /MODO SIMULAÇÃO/);
  assert.match(qr, /Não faça transferência/);
  assert.match(qr, /Copiar chave de teste/);
  assert.match(qr, /role="status"/);
  assert.match(qr, /\/assets\/pix-simulacao\.png/);
  assert.ok(qr.includes(demoPix.key));
  assert.equal(demoPix.key, 'SIMULAÇÃO — NÃO PAGÁVEL');
  assert.doesNotMatch(demoPix.key, /[0-9@]/);
  assert.doesNotMatch(qr, /src="\/pix-qr\.png"|configured|Escaneie o código pelo aplicativo do seu banco/);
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
  const code = { value: demoPix.key, closest: () => ({}) };
  let click;
  const elements = {
    '[data-copy-pix]': { addEventListener: (_, callback) => { click = callback; } },
    '[data-pix-code]': code,
    '.payment-instructions [role="status"]': status,
  };
  bindPixCopy({ querySelector: (selector) => elements[selector] });
  await click();
  assert.equal(copied, demoPix.key);
  assert.match(status.textContent, /Não é pagável/);
});
