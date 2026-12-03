import assert from 'node:assert/strict';
import test from 'node:test';
import { generateGuardianInvite, isOrderingAccount, loadGuardianChild, registerAccount } from '../lib/family-account.js';

function mockSessionStorage(t, token) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true, value: { getItem: () => token },
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'sessionStorage', descriptor);
    else delete globalThis.sessionStorage;
  });
}

test('checkout allows students, guardians and admins, but not canteen staff', () => {
  for (const role of ['student', 'guardian', 'admin']) assert.equal(isOrderingAccount(role), true);
  for (const role of ['canteen', undefined]) assert.equal(isOrderingAccount(role), false);
});

test('guardian signup sends the enrollment and invitation without reusing a session', async (t) => {
  mockSessionStorage(t, 'student-session');
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    calls.push({ path, payload: JSON.parse(options.body) });
    assert.equal(new Headers(options.headers).has('Authorization'), false);
    return Response.json({}, { status: 201 });
  });
  const details = { name: 'Responsável', email: 'family@example.test', studentId: 'MAT-TESTE', password: 'not-a-secret', inviteCode: 'invite' };
  await registerAccount({ ...details, guardian: true });
  await registerAccount({ ...details, guardian: false });
  assert.equal(calls[0].path, '/api/v1/auth/register-guardian');
  assert.equal(calls[0].payload.invite_code, 'invite');
  assert.equal(calls[0].payload.student_id, 'MAT-TESTE');
  assert.equal(calls[1].path, '/api/v1/auth/register');
  assert.equal('invite_code' in calls[1].payload, false);
  assert.equal(calls[1].payload.student_kind, 'teen');
  await registerAccount({ ...details, guardian: false, studentKind: 'child' });
  assert.equal(calls[2].payload.student_kind, 'child');
});

test('authenticated family lookups require valid server responses', async (t) => {
  mockSessionStorage(t, 'authorized-session');
  let validChild = true;
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    assert.equal(options.headers.get('Authorization'), 'Bearer authorized-session');
    if (path.endsWith('/guardian-child')) {
      return Response.json(validChild ? { name: 'Aluno', student_id: 'MAT-TESTE' } : {});
    }
    assert.equal(path, '/api/v1/auth/guardian-invite');
    assert.equal(options.method, 'POST');
    return Response.json({ code: 'test-code', expires_in_seconds: 120 });
  });
  assert.deepEqual(await loadGuardianChild(), { name: 'Aluno', student_id: 'MAT-TESTE' });
  validChild = false;
  await assert.rejects(loadGuardianChild(), /confirmar o vínculo/);
  assert.deepEqual(await generateGuardianInvite(), { code: 'test-code', seconds: 120 });
});
