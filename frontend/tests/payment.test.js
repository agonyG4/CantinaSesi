import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutPaymentOptions, demoPix, paymentInstructions } from '../lib/payment.js';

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
  assert.match(qr, /Simulação\. Não faça transferência/);
  assert.match(qr, /\/assets\/pix-simulacao\.png/);
  assert.ok(qr.includes(demoPix.key));
  assert.doesNotMatch(qr, /src="\/pix-qr\.png"|configured|app do banco/);
  assert.doesNotMatch(paymentInstructions({ payment_method: 'pix_demo', total: 500 }), /<img/);
  assert.match(paymentInstructions({ payment_method: 'pix_qr', total: 500 }, configured), /src="\/pix-qr\.png"/);
});
