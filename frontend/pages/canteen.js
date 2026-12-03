//! Painel da cantina: pedidos, edição de cardápio e alunos.
//!
//! Sessões reais usam a API (`/api/v1/canteen`); contas de demonstração
//! (`local:`) continuam usando o armazenamento do navegador.

import {
  getAccessToken,
  getActiveUser,
  isCanteenUser,
  isLocalSession,
} from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { openLoginModal } from '../login-modal.js';
import { renderCanteenMenu } from './canteen-menu.js';
import { renderCanteenOrders } from './canteen-orders.js';
import { renderAdminStudents } from './canteen-students.js';

export function renderCanteen() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view') || 'orders';
  const admin = params.get('acesso') === 'admin' || view === 'students';
  const activeUser = getActiveUser();
  const allowed = admin ? activeUser?.role === 'admin' && !isLocalSession() : isCanteenUser(activeUser);
  if (!getAccessToken() || !allowed) {
    pageShell('canteen', `<section class="access-denied">
      <h1>${admin ? 'Acesso administrativo' : 'Acesso da cantina'}</h1>
      <p>${view === 'students' ? 'Entre como administrador para consultar e atualizar a matrícula e a turma dos alunos.' : 'Entre para gerenciar o cardápio e acompanhar a fila de pedidos.'}</p>
      <button class="primary-action" type="button" ${admin ? 'data-open-admin-login' : 'data-open-login'}>
        ${admin ? 'Entrar como administrador' : 'Entrar como equipe da cantina'}
      </button>
    </section>`, { role: 'canteen', showAuth: !admin });
    if (admin) openLoginModal({ admin: true });
    return;
  }

  if (view === 'menu') { renderCanteenMenu(); return; }
  if (view === 'students') { renderAdminStudents(); return; }
  renderCanteenOrders({
    initialStage: view === 'history' ? 'closed' : 'ready',
    onSessionExpired: renderCanteen,
  });
}
