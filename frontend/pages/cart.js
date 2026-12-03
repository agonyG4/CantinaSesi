//! Tela do carrinho e checkout.

import { apiErrorMessage, apiRequest, getAccessToken, getSessionUser, isCanteenUser, isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { cartItem, productCard } from '../lib/cards.js';
import { clearCart, saveCart, bindAddButtons } from '../lib/cart.js';
import { readCart } from '../lib/cart-storage.js';
import { loadProducts } from '../lib/catalog.js';
import { money } from '../lib/format.js';
import { escapeHtml } from '../lib/dom.js';
import { loadGuardianChild } from '../lib/family-account.js';
import { createLocalOrder, saveCurrentOrder } from '../lib/orders.js';
import { bindPixCopy, checkoutPaymentOptions, isSimulatedPayment, paymentInstructions, paymentOptions } from '../lib/payment.js';
import { loadStorefront } from '../lib/storefront.js';
import { openLoginModal } from '../login-modal.js';

export async function renderCart() {
  const guardian = getSessionUser()?.role === 'guardian';
  const sessionToken = getAccessToken();
  pageShell('cart', `
    <section class="page-heading"><h1>Seu carrinho</h1><p>Revise os itens antes de enviar o pedido.</p></section>
    <section class="cart-layout" id="cart-layout">
      <div class="cart-main">
        <div class="cart-items" id="cart-items"></div>
        <section class="checkout-receipt" id="checkout-receipt" aria-labelledby="checkout-receipt-title" hidden>
          <header class="checkout-receipt-heading">
            <h2 id="checkout-receipt-title" tabindex="-1"></h2>
            <p id="checkout-receipt-status"></p>
          </header>
          <div class="checkout-receipt-details">
            <div class="checkout-receipt-pickup">
              <div id="checkout-pickup-result"></div>
              <a class="refresh-order" href="/meus-pedidos">Acompanhar pedido</a>
            </div>
            <div id="checkout-payment-result" hidden></div>
          </div>
        </section>
      </div>
      <aside class="order-summary" id="checkout-summary">
        <h2>Resumo do pedido</h2>
        <div class="summary-total"><span>Total</span><strong id="cart-total">R$ 0,00</strong></div>
        ${guardian ? `<section class="family-panel family-checkout" aria-label="Aluno do pedido">
          <span class="family-eyebrow">Retirada pelo aluno</span>
          <p id="checkout-for-student" role="status">Consultando o aluno vinculado…</p>
          <button class="refresh-order" id="checkout-retry-link" type="button" hidden>Tentar de novo</button>
        </section>` : ''}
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
        <button class="small-red-button" id="checkout-student-login" type="button" hidden>Entrar como aluno ou responsável</button>
      </aside>
    </section>
    <section class="suggestions"><h2>Sugestões para adicionar</h2><div class="suggestion-row" id="suggestion-row"></div></section>
  `);

  const layout = document.querySelector('#cart-layout');
  const summary = document.querySelector('#checkout-summary');
  const receipt = document.querySelector('#checkout-receipt');
  const receiptTitle = document.querySelector('#checkout-receipt-title');
  const receiptStatus = document.querySelector('#checkout-receipt-status');
  const itemsNode = document.querySelector('#cart-items');
  const suggestionRow = document.querySelector('#suggestion-row');
  const paymentFields = document.querySelector('#checkout-methods');
  const confirmButton = document.querySelector('#confirm-order');
  const feedback = document.querySelector('#cart-feedback');
  const result = document.querySelector('#checkout-payment-result');
  const pickupResult = document.querySelector('#checkout-pickup-result');
  const studentLogin = document.querySelector('#checkout-student-login');
  studentLogin.addEventListener('click', () => openLoginModal({ customer: true }));
  const guardianStatus = document.querySelector('#checkout-for-student');
  const retryGuardian = document.querySelector('#checkout-retry-link');
  let linkedChild;
  let checkingChild = false;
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

  function renderReceipt(order, requestedPayment) {
    const isDemoOrder = isLocalSession();
    const ready = order.status === 'ready';
    receiptTitle.textContent = isDemoOrder
      ? 'Pedido de demonstração salvo'
      : ready ? 'Pedido pronto para retirada' : 'Pedido enviado';
    const studentName = order.student_name || linkedChild?.name;
    const student = guardian && studentName ? `Pedido para ${studentName}. ` : '';
    receiptStatus.textContent = isDemoOrder ? 'O pedido de teste fica salvo neste navegador.'
      : student + (ready ? 'Mostre o código no balcão da cantina.' : 'Use o acompanhamento para ver o status da retirada.');
    if (requestedPayment !== 'canteen' && order.payment_method !== requestedPayment) {
      receiptStatus.textContent += isSimulatedPayment(requestedPayment)
        ? ' A simulação Pix não foi registrada.'
        : ' O Pix não foi registrado neste pedido. Pague na cantina.';
    }
    pickupResult.innerHTML = order.pickup_code
      ? `<div class="pickup-code"><span>Código de retirada</span><strong translate="no">${escapeHtml(order.pickup_code)}</strong></div>`
      : '';
    const payment = paymentInstructions(order, pix)
      || (order.payment_method === 'canteen' && !isDemoOrder && requestedPayment === 'canteen'
        ? '<p class="checkout-receipt-payment-note">Pague no balcão ao retirar o pedido.</p>' : '');
    result.innerHTML = payment;
    result.hidden = !payment;
    bindPixCopy(result);
    receipt.hidden = false;
  }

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
    const receiptOnly = !cart.length && !receipt.hidden;
    itemsNode.hidden = receiptOnly;
    summary.hidden = receiptOnly;
    layout.classList.toggle('cart-layout--submitted', receiptOnly);
    itemsNode.innerHTML = cart.length ? cart.map(cartItem).join('') : receiptOnly ? ''
      : '<div class="empty-cart"><h2>Seu carrinho está vazio</h2><p>Escolha um lanche no cardápio para começar.</p><a class="small-red-button" href="/cardapio">Ver cardápio</a></div>';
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
    confirmButton.disabled = submitting || !readCart().length || (guardian && !linkedChild);
    paymentFields.disabled = confirmButton.disabled;
  }

  function showCustomerLogin(message) {
    feedback.textContent = message;
    feedback.dataset.state = 'error';
    studentLogin.hidden = false;
  }

  async function checkGuardianLink() {
    if (!guardian || checkingChild || !guardianStatus?.isConnected || getAccessToken() !== sessionToken) return;
    checkingChild = true;
    guardianStatus.textContent = 'Consultando o aluno vinculado…';
    retryGuardian.hidden = true;
    try {
      if (isLocalSession()) throw new Error('A conta de responsável precisa acessar o servidor da cantina.');
      const child = await loadGuardianChild();
      if (!guardianStatus.isConnected || getAccessToken() !== sessionToken) return;
      linkedChild = child;
      guardianStatus.textContent = `Pedido para ${child.name}. O aluno também poderá acompanhar pela conta dele.`;
    } catch (error) {
      if (!guardianStatus.isConnected) return;
      linkedChild = undefined;
      guardianStatus.textContent = error.message;
      retryGuardian.hidden = getAccessToken() !== sessionToken || isLocalSession();
    } finally {
      checkingChild = false;
      if (guardianStatus.isConnected) refresh();
    }
  }

  retryGuardian?.addEventListener('click', checkGuardianLink);
  confirmButton.addEventListener('click', async () => {
    if (submitting) return;
    const cart = pricedCart();
    if (!cart.length) { feedback.textContent = 'Adicione pelo menos um item ao carrinho.'; feedback.dataset.state = 'error'; return; }
    if (!getAccessToken()) {
      showCustomerLogin('Entre como aluno ou responsável para enviar o pedido à cantina.');
      openLoginModal({ customer: true });
      return;
    }
    if (isCanteenUser(getSessionUser())) {
      showCustomerLogin('A conta da cantina gerencia pedidos. Entre como aluno ou responsável para fazer um pedido. Seu carrinho fica salvo.');
      return;
    }
    if (guardian && (!linkedChild || isLocalSession() || getAccessToken() !== sessionToken)) return;
    studentLogin.hidden = true;

    syncPaymentOptions();
    const paymentMethod = paymentFields.querySelector(':checked').value;
    submitting = true;
    confirmButton.disabled = true;
    paymentFields.disabled = true;
    itemsNode.inert = true;
    suggestionRow.inert = true;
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
          if (guardian) {
            linkedChild = undefined;
            guardianStatus.textContent = 'O vínculo não está disponível. Confira a conta do aluno e tente novamente.';
            retryGuardian.hidden = false;
            return;
          }
          showCustomerLogin('Esta sessão não pode enviar pedidos. Entre novamente com uma conta de aluno ou responsável.');
          return;
        }
        if (response.status === 401) {
          showCustomerLogin('Sua sessão expirou. Entre novamente para enviar o pedido.');
          return;
        }
        if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível enviar o pedido.'));
        order = await response.json();
      }
      if (isLocalSession()) saveCurrentOrder(order);
      clearCart();
      if (!receipt.isConnected) return;
      renderReceipt(order, paymentMethod);
      feedback.dataset.state = '';
      feedback.textContent = '';
      refresh();
      receiptTitle.focus();
    } catch (error) {
      feedback.dataset.state = 'error';
      feedback.textContent = error.message || 'Não foi possível enviar o pedido.';
    } finally {
      submitting = false;
      confirmButton.disabled = !readCart().length || (guardian && !linkedChild);
      paymentFields.disabled = confirmButton.disabled;
      itemsNode.inert = false;
      suggestionRow.inert = false;
    }
  });

  refresh();
  if (guardian) checkGuardianLink();
}
