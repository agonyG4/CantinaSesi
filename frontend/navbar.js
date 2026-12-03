const navigationLinks = [
  ['Início', '/', 'home'],
  ['Cardápio', '/cardapio', 'menu'],
  ['Meus pedidos', '/meus-pedidos', 'orders'],
];

const canteenNavigationLinks = [
  ['Retirada', '/cantina', 'canteen-pickup'],
  ['Gerenciar cardápio', '/cantina?view=menu', 'canteen-menu'],
  ['Ver loja', '/cardapio', 'menu'],
];

import { getSessionUser, isCanteenUser, isLocalSession } from './api.js';
import { readCart } from './lib/cart-storage.js';

function getCartCount() {
  try {
    return readCart().reduce((total, item) => total + item.quantity, 0);
  } catch {
    return 0;
  }
}

function navLink([label, href, key], activePage) {
  const isActive = activePage === key;
  return `<a class="app-nav-link${isActive ? ' is-active' : ''}" href="${href}"${isActive ? ' aria-current="page"' : ''}>${label}</a>`;
}

function getNavbarAccount() {
  try {
    const user = getSessionUser();
    return { staff: isCanteenUser(user), admin: user?.role === 'admin' && !isLocalSession() };
  } catch {
    return { staff: false, admin: false };
  }
}

export function createNavbar(activePage = '', { showAuth = false, role = 'student', showLogout = false } = {}) {
  // Quem é da cantina continua com acesso à loja; quem está na loja
  // (cardápio, carrinho, pedidos) ganha um atalho de volta para o painel.
  const { staff, admin } = getNavbarAccount();
  const links = [
    ...(role === 'canteen' ? canteenNavigationLinks : navigationLinks),
    ...(role === 'canteen' && admin ? [['Alunos', '/cantina?view=students', 'canteen-students']] : []),
    ...(role !== 'canteen' && staff ? [['Painel da cantina', '/cantina', 'canteen']] : []),
  ]
    .map((link) => navLink(link, activePage))
    .join('');

  const cartCount = getCartCount();
  const authActions = showAuth && !showLogout
    ? '<div class="app-auth-actions"><button class="app-auth-link" type="button" data-open-login>Entrar</button><a class="app-auth-signup" href="/cadastro">Cadastrar-se</a></div>'
    : '';
  const cartLink = role === 'canteen'
    ? ''
    : `<a class="app-cart-link${activePage === 'cart' ? ' is-active' : ''}" href="/carrinho"${activePage === 'cart' ? ' aria-current="page"' : ''}>Carrinho <span class="app-cart-count" data-cart-count>${cartCount || ''}</span></a>`;
  const logoutAction = showLogout ? '<button class="app-logout" type="button" data-logout>Sair</button>' : '';

  return `<header class="app-header"><a class="app-brand" href="${role === 'canteen' ? '/cantina' : '/'}">${role === 'canteen' ? 'Sabor Digital · Cantina' : 'Sabor Digital'}</a><nav class="app-nav" aria-label="Navegação principal">${links}</nav>${authActions}${cartLink}${logoutAction}</header>`;
}
