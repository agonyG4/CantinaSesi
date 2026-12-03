import { escapeHtml } from './dom.js';
import { money } from './format.js';

export const paymentOptions = [
  ['canteen', 'Na cantina', 'Pague no balcão ao retirar seu pedido.'],
  ['pix', 'Pix Copia e Cola', 'Cole o código no aplicativo do seu banco.'],
  ['pix_qr', 'QR Code Pix', 'Escaneie o código pelo aplicativo do seu banco.'],
  ['pix_demo', 'Chave Pix de teste', 'Experimente copiar uma chave que não pode ser paga.'],
  ['pix_qr_demo', 'QR Code Pix de teste', 'Escaneie com a câmera. Não é um código de pagamento.'],
];

export const demoPix = Object.freeze({
  simulated: true,
  key: 'SIMULAÇÃO — NÃO PAGÁVEL',
});

export function isSimulatedPayment(method) {
  return method === 'pix_demo' || method === 'pix_qr_demo';
}

export function checkoutPaymentOptions(pix, local) {
  return paymentOptions.filter(([method]) => method === 'canteen'
    || (pix?.simulated ? isSimulatedPayment(method)
      : !local && pix?.code && (method === 'pix' || (method === 'pix_qr' && pix.qr))));
}

export function paymentLabel(method) {
  return (paymentOptions.find(([id]) => id === method) ?? paymentOptions[0])[1];
}

export function paymentInstructions(order, pix) {
  if (isSimulatedPayment(order.payment_method)) {
    const qr = order.payment_method === 'pix_qr_demo'
      ? `<figure class="payment-demo-qr">
          <img class="payment-qr" width="184" height="184" src="/assets/pix-simulacao.png" alt="QR Code que contém apenas um aviso de simulação" />
          <figcaption>Escaneie com a câmera para ler o aviso. Não use o app do banco.</figcaption>
        </figure>`
      : '';
    return `<section class="payment-instructions payment-instructions--demo" aria-label="Pix de simulação" data-pix-demo>
      <p class="payment-demo-badge">MODO SIMULAÇÃO</p>
      <h3>${paymentLabel(order.payment_method)}</h3>
      <p><strong>Não faça transferência.</strong> Total do pedido de teste: ${money(order.total)}.</p>
      ${qr}
      <label>Chave de teste (não pagável)
        <textarea readonly rows="2" spellcheck="false" translate="no" data-pix-code>${escapeHtml(demoPix.key)}</textarea>
      </label>
      <button class="small-red-button" type="button" data-copy-pix>Copiar chave de teste</button>
      <p class="payment-notice" role="status"></p>
    </section>`;
  }
  if (!['pix', 'pix_qr'].includes(order.payment_method)) return '';
  if (!pix?.code) return '<p class="payment-notice">Confirme os dados do Pix com a cantina antes de pagar.</p>';

  const qr = order.payment_method === 'pix_qr' && pix.qr
    ? '<img class="payment-qr" width="184" height="184" src="/pix-qr.png" alt="QR Code Pix da cantina" />'
    : '';
  return `<section class="payment-instructions" aria-label="Instruções para pagamento">
    <h3>${paymentLabel(order.payment_method)}</h3>
    <p>Informe <strong>${money(order.total)}</strong> no app do banco. A cantina confere o pagamento.</p>
    ${qr}
    <label>Pix Copia e Cola
      <textarea readonly rows="2" spellcheck="false" data-pix-code>${escapeHtml(pix.code)}</textarea>
    </label>
    <button class="small-red-button" type="button" data-copy-pix>Copiar código Pix</button>
    <p class="payment-notice" role="status"></p>
  </section>`;
}

export function bindPixCopy(container) {
  container.querySelector('[data-copy-pix]')?.addEventListener('click', async () => {
    const code = container.querySelector('[data-pix-code]');
    const status = container.querySelector('.payment-instructions [role="status"]');
    const isDemo = Boolean(code.closest('[data-pix-demo]'));
    const copiedMessage = isDemo ? 'Chave de teste copiada. Não é pagável.' : 'Código Pix copiado.';
    try {
      await navigator.clipboard.writeText(code.value);
      status.textContent = copiedMessage;
    } catch {
      code.focus();
      code.select();
      let copied = false;
      try { copied = document.execCommand?.('copy') ?? false; } catch { /* Use the selection. */ }
      status.textContent = copied ? copiedMessage : isDemo
        ? 'Chave de teste selecionada. Copie pelo menu do navegador.'
        : 'Código selecionado. Copie pelo menu do navegador.';
    }
  });
}
