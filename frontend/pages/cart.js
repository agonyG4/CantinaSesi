//! Tela do carrinho e checkout.

import { apiErrorMessage, apiRequest, getAccessToken, isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { cartItem, productCard } from '../lib/cards.js';
import { clearCart, saveCart, bindAddButtons } from '../lib/cart.js';
import { readCart } from '../lib/cart-storage.js';
import { loadProducts } from '../lib/catalog.js';
import { money } from '../lib/format.js';
import { createLocalOrder, saveCurrentOrder } from '../lib/orders.js';
import { bindPixCopy, paymentInstructions, paymentOptions } from '../lib/payment.js';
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
            <label class="payment-option">
              <input type="radio" name="payment_method" value="${id}" ${id === 'canteen' ? 'checked' : 'disabled'} />
              <span><strong>${label}</strong><small>${description}</small></span>
            </label>`).join('')}
          <p class="payment-notice" id="checkout-pix-status"></p>
        </fieldset>
        <button class="primary-action" id="confirm-order" type="button" disabled>Enviar pedido</button>
        <p class="form-feedback" id="cart-feedback" role="status"></p>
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
  const trackLink = document.querySelector('#track-submitted-order');
  const pixStatus = document.querySelector('#checkout-pix-status');
  const [products, storefront] = await Promise.all([loadProducts(), loadStorefront()]);
  if (!itemsNode.isConnected) return;
  const pix = storefront.pix;
  const currentPrices = new Map(products.map((product) => [product.id, product.price]));
  const pricedCart = () => readCart().map((item) => ({
    ...item,
    unitPrice: currentPrices.get(item.productId) ?? item.unitPrice,
  }));
  let submitting = false;

  function syncPaymentOptions() {
    const enabled = Boolean(pix?.code) && !isLocalSession();
    paymentFields.querySelector('[value="pix"]').disabled = !enabled;
    paymentFields.querySelector('[value="pix_qr"]').disabled = !enabled || !pix.qr;
    if (paymentFields.querySelector(':checked').disabled) {
      paymentFields.querySelector('[value="canteen"]').checked = true;
    }
    pixStatus.textContent = !enabled
      ? 'Pix indisponível nesta sessão.'
      : pix.qr ? '' : 'QR Code indisponível. Use Pix Copia e Cola ou pague na cantina.';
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

  confirmButton.addEventListener('click', async () => {
    if (submitting) return;
    const cart = pricedCart();
    if (!cart.length) { feedback.textContent = 'Adicione pelo menos um item ao carrinho.'; feedback.dataset.state = 'error'; return; }
    if (!getAccessToken()) {
      feedback.textContent = 'Entre na sua conta para enviar o pedido à cantina.';
      feedback.dataset.state = 'error';
      openLoginModal();
      return;
    }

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
        order = createLocalOrder(cart);
      } else {
        const response = await apiRequest('/api/v1/orders', {
          method: 'POST',
          body: JSON.stringify({
            items: cart.map((item) => ({ product_id: item.productId, quantity: item.quantity })),
            payment_method: paymentMethod,
          }),
        });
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
        feedback.textContent += ' O Pix não foi registrado neste pedido. Pague na cantina.';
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
