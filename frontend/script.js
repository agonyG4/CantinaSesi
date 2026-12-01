//! Ponto de entrada do app: inicializa modais e despacha a rota atual.

import { clearAccessToken, clearActiveUser } from './api.js';
import { currentRoute, refreshNavbar, updateCartCount } from './lib/app-shell.js';
import { initFaqModal } from './faq-modal.js';
import { initLoginModal, openLoginModal } from './login-modal.js';
import { initProfileModal } from './profile-modal.js';
import { initRegisterModal, openRegisterModal } from './register-modal.js';
import { renderCart } from './pages/cart.js';
import { renderCanteen } from './pages/canteen.js';
import { initLanding } from './pages/landing.js';
import { renderMenu } from './pages/menu.js';
import { renderOrders } from './pages/orders.js';

document.addEventListener('cart-changed', updateCartCount);

initLoginModal({ onRegister: openRegisterModal });
initRegisterModal();
initProfileModal();
initFaqModal();

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target?.closest('[data-logout]')) return;
  clearAccessToken();
  clearActiveUser();
  window.location.href = '/login';
});

document.addEventListener('profile-saved', () => {
  if (currentRoute() === '/meus-pedidos') renderOrders();
});

document.addEventListener('user-authenticated', () => {
  refreshNavbar();
  if (currentRoute() === '/meus-pedidos') renderOrders();
  if (currentRoute() === '/cantina') renderCanteen();
});

const route = currentRoute();
if (route === '/cardapio') renderMenu();
else if (route === '/carrinho') renderCart();
else if (route === '/meus-pedidos') renderOrders();
else if (route === '/cantina') renderCanteen();
else {
  initLanding();
  if (route === '/login') openLoginModal();
  if (route === '/cadastro') openRegisterModal();
}
