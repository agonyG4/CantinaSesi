//! Ponto de entrada do app: inicializa modais e despacha a rota atual.

import { apiRequest, clearAccessToken, clearActiveUser, getAccessToken, isLocalSession } from './api.js';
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

document.addEventListener('click', async (event) => {
  const target = event.target instanceof Element ? event.target.closest('[data-logout]') : null;
  if (!target) return;
  target.disabled = true;
  try {
    if (getAccessToken() && !isLocalSession()) {
      await apiRequest('/api/v1/auth/logout', { method: 'POST', signal: AbortSignal.timeout(3000) });
    }
  } catch {
    // End the browser session even when the API is unavailable.
  } finally {
    clearAccessToken();
    clearActiveUser();
    window.location.href = '/login';
  }
});

document.addEventListener('profile-saved', () => {
  if (currentRoute() === '/meus-pedidos') renderOrders();
});

document.addEventListener('user-authenticated', () => {
  refreshNavbar();
  if (currentRoute() === '/meus-pedidos') renderOrders();
  if (currentRoute() === '/carrinho') renderCart();
  if (currentRoute() === '/cantina') renderCanteen();
});

document.addEventListener('session-expired', () => {
  // A 401 means the bearer token is gone (expired or API restarted). Drop the
  // stale admin navbar and ask for credentials again instead of failing every
  // action with "authentication is required".
  refreshNavbar();
  openLoginModal({ admin: currentRoute() === '/cantina' });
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
