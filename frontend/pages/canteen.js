//! Painel da cantina: pedidos, edição de cardápio e alunos.
//!
//! Sessões reais usam a API (`/api/v1/canteen`); contas de demonstração
//! (`local:`) continuam usando o armazenamento do navegador.

import {
  getAccessToken,
  getActiveUser,
  getLocalAccounts,
  isCanteenUser,
  isLocalSession,
} from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { escapeHtml } from '../lib/dom.js';
import { openLoginModal } from '../login-modal.js';
import { renderCanteenMenu } from './canteen-menu.js';
import { renderCanteenOrders } from './canteen-orders.js';

function renderCanteenStudents() {
  const local = isLocalSession();
  const accounts = local ? getLocalAccounts().filter((account) => account.role !== 'canteen') : [];
  const content = !local
    ? '<div class="canteen-empty"><h2>Contas de aluno no servidor</h2><p>A API de pedidos e cardápio já está conectada. A listagem de contas de aluno ainda será exposta pela API; por enquanto, a cantina vê cada aluno pelo pedido.</p></div>'
    : accounts.length
      ? `<section class="canteen-student-grid">${accounts.map((account) => `<article class="canteen-student-card"><div class="student-avatar">${escapeHtml((account.name || 'A').charAt(0).toUpperCase())}</div><div><h2>${escapeHtml(account.name || 'Aluno')}</h2><p>${escapeHtml(account.email || 'E-mail não informado')}</p><span>Matrícula: ${escapeHtml(account.studentId || 'Não informada')}</span><small>${escapeHtml(account.className || 'Turma não informada')}</small></div></article>`).join('')}</section>`
      : '<div class="canteen-empty"><h2>Nenhum aluno cadastrado</h2><p>Os alunos criados neste navegador aparecerão aqui.</p></div>';
  pageShell('canteen-students', `<section class="page-heading canteen-heading"><span class="section-kicker">ALUNOS</span><h1>Alunos cadastrados</h1><p>Consulte os alunos que podem fazer pedidos nesta instalação.</p></section><div class="student-count"><strong>${accounts.length}</strong><span>${accounts.length === 1 ? 'aluno cadastrado' : 'alunos cadastrados'}</span></div>${content}`, { role: 'canteen' });
}

export function renderCanteen() {
  const params = new URLSearchParams(window.location.search);
  const admin = params.get('acesso') === 'admin';
  const activeUser = getActiveUser();
  const allowed = admin ? activeUser?.role === 'admin' && !isLocalSession() : isCanteenUser(activeUser);
  if (!getAccessToken() || !allowed) {
    pageShell('canteen', `<section class="access-denied">
      <h1>${admin ? 'Acesso administrativo' : 'Acesso da cantina'}</h1>
      <p>Entre para gerenciar o cardápio e acompanhar a fila de pedidos.</p>
      <button class="primary-action" type="button" ${admin ? 'data-open-admin-login' : 'data-open-login'}>
        ${admin ? 'Entrar como administrador' : 'Entrar como equipe da cantina'}
      </button>
    </section>`, { role: 'canteen', showAuth: !admin });
    if (admin) openLoginModal({ admin: true });
    return;
  }

  const view = params.get('view') || 'orders';
  if (view === 'menu') { renderCanteenMenu(); return; }
  if (view === 'students') { renderCanteenStudents(); return; }
  renderCanteenOrders({
    initialStage: view === 'pickup' ? 'ready' : 'active',
    onSessionExpired: renderCanteen,
  });
}
