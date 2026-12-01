//! Tela do carrinho e checkout.

import { apiErrorMessage, apiRequest, getAccessToken, isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { cartItem, productCard } from '../lib/cards.js';
import { clearCart, saveCart, bindAddButtons } from '../lib/cart.js';
import { readCart } from '../lib/cart-storage.js';
import { loadProducts } from '../lib/catalog.js';
import { money } from '../lib/format.js';
import { createLocalOrder, orderIdLabel, saveCurrentOrder } from '../lib/orders.js';
import { PAYMENT_KEY } from '../lib/storage.js';
import { openLoginModal } from '../login-modal.js';

export async function renderCart() {
  pageShell('cart', `<section class="page-heading"><h1>Seu carrinho</h1><p>Revise os itens antes de confirmar o pedido.</p></section><section class="cart-layout"><div class="cart-items" id="cart-items"></div><aside class="order-summary"><h2>Resumo do pedido</h2><div class="summary-row"><span>Subtotal</span><strong id="cart-subtotal">R$ 0,00</strong></div><div class="summary-row"><span>Taxa</span><strong>R$ 0,00</strong></div><div class="summary-total"><span>Total</span><strong id="cart-total">R$ 0,00</strong></div><h3>Forma de pagamento</h3><label class="payment-option"><input type="radio" name="payment" value="pix" /> Pix</label><label class="payment-option"><input type="radio" name="payment" value="card" /> Cartão de crédito</label><button class="primary-action" id="confirm-order">Confirmar pedido</button><p class="form-feedback" id="cart-feedback"></p></aside></section><section class="pickup-banner"><div><h2>Retirada rápida</h2><p>Você receberá uma atualização quando o pedido estiver pronto. Mostre o número do pedido na cantina.</p></div><span>Tempo estimado: 10-15 min</span></section><section class="suggestions"><h2>Sugestões para adicionar</h2><div class="suggestion-row" id="suggestion-row"></div></section>`);

  const products = await loadProducts();
  const itemsNode = document.querySelector('#cart-items');
  const suggestionRow = document.querySelector('#suggestion-row');
  const changeQuantity = (id, delta) => {
    const cart = readCart();
    const item = cart.find((entry) => entry.productId === id);
    if (!item) return;
    item.quantity += delta;
    saveCart(item.quantity <= 0 ? cart.filter((entry) => entry.productId !== id) : cart);
    refresh();
  };
  const render = () => {
    const cart = readCart();
    itemsNode.innerHTML = cart.length ? cart.map(cartItem).join('') : '<div class="empty-cart"><h2>Seu carrinho está vazio</h2><p>Escolha um lanche no cardápio para começar.</p><a class="small-red-button" href="/cardapio">Ver cardápio</a></div>';
    const subtotal = cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    document.querySelector('#cart-subtotal').textContent = money(subtotal);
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
  }

  document.querySelectorAll('input[name="payment"]').forEach((input) => {
    input.checked = input.value === (localStorage.getItem(PAYMENT_KEY) || 'pix');
    input.addEventListener('change', () => localStorage.setItem(PAYMENT_KEY, input.value));
  });

  document.querySelector('#confirm-order').addEventListener('click', async () => {
    const feedback = document.querySelector('#cart-feedback');
    const cart = readCart();
    const payment = document.querySelector('input[name="payment"]:checked')?.value;
    if (!cart.length) { feedback.textContent = 'Adicione pelo menos um item ao carrinho.'; feedback.dataset.state = 'error'; return; }
    if (!payment) { feedback.textContent = 'Escolha uma forma de pagamento.'; feedback.dataset.state = 'error'; return; }
    if (!getAccessToken()) {
      feedback.textContent = 'Entre na sua conta para enviar o pedido à cantina.';
      feedback.dataset.state = 'error';
      openLoginModal();
      return;
    }

    const button = document.querySelector('#confirm-order');
    button.disabled = true;
    feedback.dataset.state = '';
    feedback.textContent = 'Enviando pedido para a cantina...';
    try {
      let order;
      if (isLocalSession()) {
        order = createLocalOrder(cart);
      } else {
        const response = await apiRequest('/api/v1/orders', {
          method: 'POST',
          body: JSON.stringify({ items: cart.map((item) => ({ product_id: item.productId, quantity: item.quantity })) }),
        });
        if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível enviar o pedido.'));
        order = await response.json();
      }
      saveCurrentOrder(order);
      clearCart();
      refresh();
      feedback.dataset.state = 'success';
      feedback.textContent = `${isLocalSession() ? 'Pedido registrado' : 'Pedido enviado para a cantina'}: ${orderIdLabel(order.id)}. Retire com o código ${order.pickup_code}. Pagamento: ${payment === 'pix' ? 'Pix' : 'cartão'}.`;
    } catch (error) {
      feedback.dataset.state = 'error';
      feedback.textContent = error.message || 'Não foi possível enviar o pedido.';
    } finally {
      button.disabled = false;
    }
  });

  refresh();
}
