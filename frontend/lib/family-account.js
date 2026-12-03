//! Interface com a conta vinculada, sem guardar matrícula ou convite no navegador.

import { apiRequest } from '../api.js';

export function isOrderingAccount(role) {
  return role === 'student' || role === 'guardian' || role === 'admin';
}

export async function loadLinkedGuardian() {
  const response = await apiRequest('/api/v1/auth/guardian');
  if (response.status === 204) return null;
  if (!response.ok) throw new Error('Não foi possível consultar o responsável vinculado. Tente novamente.');
  const guardian = await response.json();
  if (typeof guardian?.name !== 'string' || !guardian.name.trim()) {
    throw new Error('Não foi possível confirmar o responsável vinculado.');
  }
  return guardian;
}

export async function loadGuardianChild() {
  const response = await apiRequest('/api/v1/auth/guardian-child');
  if (!response.ok) throw new Error('Não foi possível consultar o aluno vinculado. Tente novamente.');
  const child = await response.json();
  if (typeof child?.name !== 'string' || !child.name.trim()
      || typeof child.student_id !== 'string' || !child.student_id.trim()) {
    throw new Error('Não foi possível confirmar o vínculo com o aluno.');
  }
  return child;
}

// Envia apenas as credenciais da nova conta; nunca reutiliza a sessão aberta.
export function registerAccount({ name, email, password, studentId, studentKind, inviteCode, guardian }) {
  return fetch(guardian ? '/api/v1/auth/register-guardian' : '/api/v1/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name, email, password, student_id: studentId,
      ...(guardian ? { invite_code: inviteCode } : { student_kind: studentKind || 'teen' }),
    }),
  });
}

export async function generateGuardianInvite() {
  const response = await apiRequest('/api/v1/auth/guardian-invite', { method: 'POST' });
  if (!response.ok) throw new Error(response.status === 401
    ? 'Entre novamente para gerar o convite.'
    : 'Não foi possível gerar o convite. Confira se a sua conta está vinculada a uma matrícula.');
  const { code, expires_in_seconds: seconds } = await response.json();
  if (typeof code !== 'string' || !code.trim() || !Number.isSafeInteger(seconds) || seconds <= 0) {
    throw new Error('Não foi possível confirmar o código do convite. Tente novamente.');
  }
  return { code, seconds };
}
