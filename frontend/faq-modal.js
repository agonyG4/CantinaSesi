import { createModal } from './modal.js';

const faqModalMarkup = `
  <div class="modal" data-modal="faq" hidden>
    <div class="modal-backdrop" data-modal-close></div>
    <section class="modal-dialog modal-dialog--wide" role="dialog" aria-modal="true" aria-labelledby="faq-title">
      <button class="modal-close" type="button" data-modal-close aria-label="Fechar dúvidas frequentes">&times;</button>
      <p class="modal-kicker">AJUDA RÁPIDA</p>
      <h2 id="faq-title">Dúvidas frequentes</h2>
      <p class="modal-intro">Tudo o que você precisa saber para pedir no intervalo.</p>
      <div class="faq-list">
        <details open><summary>Como acompanho meu pedido?</summary><p>Acesse “Meus pedidos”. O status é atualizado automaticamente e você também pode tocar em “Atualizar status”.</p></details>
        <details><summary>Quando posso retirar o lanche?</summary><p>Espere o status mudar para “Pronto para retirada” e mostre o número do pedido no balcão da cantina.</p></details>
        <details><summary>O que faço se não conseguir entrar?</summary><p>Confira o e-mail e a senha. Se você criou uma conta neste MVP, use os mesmos dados cadastrados neste navegador.</p></details>
        <details><summary>Como altero meus dados?</summary><p>Em “Meus pedidos”, toque em “Editar perfil” para atualizar nome, matrícula e turma.</p></details>
      </div>
    </section>
  </div>`;

const faqModal = createModal({ name: 'faq', markup: faqModalMarkup });

export function initFaqModal() {
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[data-open-faq]')) {
      event.preventDefault();
      faqModal.open();
    }
  });
}
