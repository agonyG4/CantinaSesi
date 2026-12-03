//! Tela do carrinho e checkout.

import { apiErrorMessage, apiRequest, getAccessToken, getSessionUser, isCanteenUser, isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { cartItem, productCard } from '../lib/cards.js';
import { clearCart, saveCart, bindAddButtons } from '../lib/cart.js';
import { readCart } from '../lib/cart-storage.js';
import { loadProducts } from '../lib/catalog.js';
import { money } from '../lib/format.js';
import { createLocalOrder, saveCurrentOrder } from '../lib/orders.js';
import { bindPixCopy, checkoutPaymentOptions, isSimulatedPayment, paymentInstructions, paymentOptions } from '../lib/payment.js';
import { loadStorefront } from '../lib/storefront.js';
import { openLoginModal } from '../login-modal.js';

export async function renderCart() {
  pageShell('cart', `
    <section class="page-heading"><h1>Seu carrinho</h1><p>Revise os itens antes de enviar o pedido.</p></section>
    <section class="cart-layout">
      <div class="cart-items" id="cart-items"></div>
      <aside class="order-summary">
        <h2>Resumo do pedido</h2>
        <div class="summary-total"><span>Total</span><strong id="cart-total">R$ 0,00</strong></div>
        <fieldset class="checkout-methods" id="checkout-methods" disabled>
          <legend>Forma de pagamento</legend>
          ${paymentOptions.map(([id, label, description]) => `
            <label class="payment-option" ${id === 'canteen' ? '' : 'hidden'}>
              <input type="radio" name="payment_method" value="${id}" ${id === 'canteen' ? 'checked' : 'disabled'} />
              <span><strong>${label}</strong><small>${description}</small></span>
            </label>`).join('')}
          <p class="payment-notice" id="checkout-pix-status"></p>
        </fieldset>
        <button class="primary-action" id="confirm-order" type="button" disabled>Enviar pedido</button>
        <p class="form-feedback" id="cart-feedback" role="status"></p>
        <button class="small-red-button" id="checkout-student-login" type="button" hidden>Entrar como aluno</button>
        <div id="checkout-payment-result"></div>
        <a class="refresh-order" id="track-submitted-order" href="/meus-pedidos" hidden>Acompanhar pedido</a>
      </aside>
    </section>
    <section class="suggestions"><h2>Sugestões para adicionar</h2><div class="suggestion-row" id="suggestion-row"></div></section>
  `);

  const itemsNode = document.querySelector('#cart-items');
  const suggestionRow = document.querySelector('#suggestion-row');
  const paymentFields = document.querySelector('#checkout-methods');
  const confirmButton = document.querySelector('#confirm-order');
  const feedback = document.querySelector('#cart-feedback');
  const result = document.querySelector('#checkout-payment-result');
  const studentLogin = document.querySelector('#checkout-student-login');
  studentLogin.addEventListener('click', () => openLoginModal({ student: true }));
  const trackLink = document.querySelector('#track-submitted-order');
  const pixStatus = document.querySelector('#checkout-pix-status');
  const [products, storefront] = await Promise.all([loadProducts(), loadStorefront()]);
  if (!itemsNode.isConnected) return;
  const pix = storefront.pix;
  const currentProducts = new Map(products.map((product) => [product.id, product]));
  const pricedCart = () => readCart().map((item) => {
    const product = currentProducts.get(item.productId);
    return product ? { ...item, unitPrice: product.price, image: product.image } : item;
  });
  let submitting = false;

  function syncPaymentOptions() {
    const options = checkoutPaymentOptions(pix, isLocalSession());
    const enabled = new Set(options.map(([method]) => method));
    paymentFields.querySelectorAll('input[name="payment_method"]').forEach((input) => {
      input.disabled = !enabled.has(input.value);
      input.closest('label').hidden = input.disabled;
    });
    if (paymentFields.querySelector(':checked').disabled) {
      paymentFields.querySelector('[value="canteen"]').checked = true;
    }
    pixStatus.textContent = pix?.simulated
      ? 'As opções de Pix são só para teste. Nenhum pagamento será feito.'
      : !enabled.has('pix') ? 'Pix indisponível nesta sessão.'
        : enabled.has('pix_qr') ? '' : 'QR Code indisponível. Use Pix Copia e Cola ou pague na cantina.';
  }
  syncPaymentOptions();
  const changeQuantity = (id, delta) => {
    const cart = readCart();
    const item = cart.find((entry) => entry.productId === id);
    if (!item) return;
    item.quantity += delta;
    saveCart(item.quantity <= 0 ? cart.filter((entry) => entry.productId !== id) : cart);
    refresh();
  };
  const render = () => {
    const cart = pricedCart();
    itemsNode.innerHTML = cart.length ? cart.map(cartItem).join('') : '<div class="empty-cart"><h2>Seu carrinho está vazio</h2><p>Escolha um lanche no cardápio para começar.</p><a class="small-red-button" href="/cardapio">Ver cardápio</a></div>';
    const subtotal = cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    document.querySelector('#cart-total').textContent = money(subtotal);
    itemsNode.querySelectorAll('[data-increase]').forEach((button) => button.addEventListener('click', () => changeQuantity(button.dataset.increase, 1)));
    itemsNode.querySelectorAll('[data-decrease]').forEach((button) => button.addEventListener('click', () => changeQuantity(button.dataset.decrease, -1)));
    itemsNode.querySelectorAll('[data-remove]').forEach((button) => button.addEventListener('click', () => {
      saveCart(readCart().filter((item) => item.productId !== button.dataset.remove));
      refresh();
    }));
  };
  const renderSuggestions = () => {
    const cart = readCart();
    const suggestions = products.filter((item) => !cart.some((entry) => entry.productId === item.id)).slice(0, 3);
    suggestionRow.innerHTML = suggestions.length
      ? suggestions.map((item) => productCard({ ...item, available: true }, { compact: true })).join('')
      : '<p class="empty-note">Você já adicionou todos os itens disponíveis.</p>';
    bindAddButtons(suggestionRow, products, { onChange: refresh });
  };
  function refresh() {
    render();
    renderSuggestions();
    confirmButton.disabled = submitting || !readCart().length;
    paymentFields.disabled = confirmButton.disabled;
  }

  function showStudentLogin(message) {
    feedback.textContent = message;
    feedback.dataset.state = 'error';
    studentLogin.hidden = false;
  }

  confirmButton.addEventListener('click', async () => {
    if (submitting) return;
    const cart = pricedCart();
    if (!cart.length) { feedback.textContent = 'Adicione pelo menos um item ao carrinho.'; feedback.dataset.state = 'error'; return; }
    if (!getAccessToken()) {
      showStudentLogin('Entre como aluno para enviar o pedido à cantina.');
      openLoginModal({ student: true });
      return;
    }
    if (isCanteenUser(getSessionUser())) {
      showStudentLogin('A conta da cantina gerencia pedidos. Entre como aluno para fazer um pedido. Seu carrinho fica salvo.');
      return;
    }
    studentLogin.hidden = true;

    syncPaymentOptions();
    const paymentMethod = paymentFields.querySelector(':checked').value;
    submitting = true;
    confirmButton.disabled = true;
    paymentFields.disabled = true;
    itemsNode.inert = true;
    suggestionRow.inert = true;
    result.replaceChildren();
    trackLink.hidden = true;
    feedback.dataset.state = '';
    feedback.textContent = 'Enviando pedido para a cantina...';
    try {
      let order;
      if (isLocalSession()) {
        order = createLocalOrder(cart, paymentMethod);
      } else {
        const response = await apiRequest('/api/v1/orders', {
          method: 'POST',
          body: JSON.stringify({
            items: cart.map((item) => ({ product_id: item.productId, quantity: item.quantity })),
            payment_method: paymentMethod,
          }),
        });
        if (response.status === 403) {
          const { error } = await response.json().catch(() => ({}));
          if (error?.code === 'ACCOUNT_INACTIVE') {
            throw new Error('Sua conta está inativa. Fale com a cantina para reativá-la.');
          }
          showStudentLogin('Esta sessão não pode enviar pedidos. Entre novamente com uma conta de aluno.');
          return;
        }
        if (response.status === 401) {
          showStudentLogin('Sua sessão expirou. Entre novamente para enviar o pedido.');
          return;
        }
        if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível enviar o pedido.'));
        order = await response.json();
      }
      if (isLocalSession()) saveCurrentOrder(order);
      clearCart();
      refresh();
      feedback.dataset.state = 'success';
      feedback.textContent = isLocalSession()
        ? `Pedido de demonstração salvo neste navegador. Código ${order.pickup_code}.`
        : `Pedido enviado para a cantina. Código de retirada ${order.pickup_code}.`;
      if (paymentMethod !== 'canteen' && order.payment_method !== paymentMethod) {
        feedback.textContent += isSimulatedPayment(paymentMethod)
          ? ' A simulação Pix não foi registrada.'
          : ' O Pix não foi registrado neste pedido. Pague na cantina.';
      }
      result.innerHTML = paymentInstructions(order, pix);
      bindPixCopy(result);
      trackLink.hidden = false;
    } catch (error) {
      feedback.dataset.state = 'error';
      feedback.textContent = error.message || 'Não foi possível enviar o pedido.';
    } finally {
      submitting = false;
      confirmButton.disabled = !readCart().length;
      paymentFields.disabled = confirmButton.disabled;
      itemsNode.inert = false;
      suggestionRow.inert = false;
    }
  });

  refresh();
}
