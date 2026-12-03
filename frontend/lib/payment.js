import { escapeHtml } from './dom.js';
import { money } from './format.js';
import { renderSVG } from './vendor/uqr.js';

export const paymentOptions = [
  ['canteen', 'Na cantina', 'Pague no balcão ao retirar seu pedido.'],
  ['pix', 'Pix Copia e Cola', 'Cole o código no aplicativo do seu banco.'],
  ['pix_qr', 'QR Code Pix', 'Escaneie o código pelo aplicativo do seu banco.'],
  ['pix_demo', 'Pix por referência', 'Consulte a referência do pedido.'],
  ['pix_qr_demo', 'Pix por QR Code', 'Acesse o QR Code e a referência do pedido.'],
];

export const demoPix = Object.freeze({ simulated: true });
export const presentationDisclosure = 'Ambiente de apresentação · não efetua cobrança';

export function presentationReference(order) {
  // Display identifier only: not a Pix key, not an order/pickup credential.
  let hash = 2_166_136_261;
  for (const char of String(order.id || 'pedido')) {
    hash = Math.imul(hash ^ char.codePointAt(0), 16_777_619);
  }
  return `REF/APR-${(hash >>> 0).toString(36).toUpperCase().padStart(7, '0')}`;
}

export function presentationQrPayload(reference) {
  return `CANTINA SESI / ${reference} / SEM COBRANCA`;
}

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
    const reference = presentationReference(order);
    const qr = order.payment_method === 'pix_qr_demo'
      ? `<figure class="payment-demo-qr">
          <img class="payment-qr" width="208" height="208"
            src="data:image/svg+xml,${encodeURIComponent(renderSVG(presentationQrPayload(reference), { border: 4 }))}"
            alt="QR Code da referência deste pedido, sem cobrança" />
          <figcaption>Leia com a câmera para consultar a referência.</figcaption>
        </figure>`
      : '';
    return `<section class="payment-instructions payment-instructions--demo" aria-label="Dados do Pix" data-pix-demo>
      <div class="payment-demo-heading">
        <span class="payment-demo-tag">PIX</span>
        <h3>${paymentLabel(order.payment_method)}</h3>
        <p>Total do pedido <strong>${money(order.total)}</strong></p>
      </div>
      ${qr}
      <label class="payment-demo-reference">Referência do pedido
        <input readonly spellcheck="false" translate="no" value="${reference}" data-pix-code />
      </label>
      <button class="small-red-button" type="button" data-copy-pix>Copiar referência</button>
      <p class="payment-notice payment-demo-disclosure">${presentationDisclosure}</p>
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
    const copiedMessage = isDemo ? 'Referência copiada. Não efetua cobrança.' : 'Código Pix copiado.';
    try {
      await navigator.clipboard.writeText(code.value);
      status.textContent = copiedMessage;
    } catch {
      code.focus();
      code.select();
      let copied = false;
      try { copied = document.execCommand?.('copy') ?? false; } catch { /* Use the selection. */ }
      status.textContent = copied ? copiedMessage : isDemo
        ? 'Referência selecionada. Copie pelo menu do navegador.'
        : 'Código selecionado. Copie pelo menu do navegador.';
    }
  });
}
