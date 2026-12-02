import { escapeHtml } from './dom.js';
import { money } from './format.js';

export const paymentOptions = [
  ['canteen', 'Na cantina', 'Pague no balcão ao retirar seu pedido.'],
  ['pix', 'Pix Copia e Cola', 'Cole o código no aplicativo do seu banco.'],
  ['pix_qr', 'QR Code Pix', 'Escaneie o código pelo aplicativo do seu banco.'],
];

export function paymentLabel(method) {
  return (paymentOptions.find(([id]) => id === method) ?? paymentOptions[0])[1];
}

export function paymentInstructions(order, pix) {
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
    try {
      await navigator.clipboard.writeText(code.value);
      status.textContent = 'Código Pix copiado.';
    } catch {
      code.focus();
      code.select();
      const copied = document.execCommand('copy');
      status.textContent = copied ? 'Código Pix copiado.' : 'Código selecionado. Copie pelo menu do navegador.';
    }
  });
}
