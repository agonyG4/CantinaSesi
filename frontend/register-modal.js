import { apiErrorMessage } from './api.js';
import { registerAccount } from './lib/family-account.js';
import { createModal } from './modal.js';
import { openLoginModal } from './login-modal.js';

const registerModalMarkup = `
  <div class="modal" data-modal="register" hidden>
    <div class="modal-backdrop" data-modal-close></div>
    <section class="modal-dialog modal-dialog--wide" role="dialog" aria-modal="true" aria-labelledby="register-title" aria-describedby="register-description">
      <button class="modal-close" type="button" data-modal-close aria-label="Fechar cadastro">&times;</button>
      <p class="modal-kicker">SABOR DIGITAL</p>
      <h2 id="register-title">Crie sua conta</h2>
      <p class="modal-intro" id="register-description">Informe seus dados para criar sua conta.</p>
      <form class="modal-form" data-register-form>
        <fieldset class="family-role-choice">
          <legend>Tipo de conta</legend>
          <label for="register-role-student"><input id="register-role-student" name="accountRole" type="radio" value="student" checked /> Aluno</label>
          <label for="register-role-guardian"><input id="register-role-guardian" name="accountRole" type="radio" value="guardian" /> Responsável</label>
        </fieldset>
        <fieldset class="family-role-choice family-student-kind" data-student-kind>
          <legend>Faixa etária do aluno</legend>
          <label for="register-kind-child"><input id="register-kind-child" name="studentKind" type="radio" value="child" /> Criança</label>
          <label for="register-kind-teen"><input id="register-kind-teen" name="studentKind" type="radio" value="teen" checked /> Adolescente</label>
        </fieldset>
        <p class="family-help" data-student-kind-help>Crianças são chamadas pelo nome na retirada; o responsável faz o pedido. Adolescentes retiram com o código.</p>
        <label for="register-name">Nome completo</label>
        <input id="register-name" name="name" type="text" autocomplete="name" placeholder="Digite seu nome completo" required />
        <div class="modal-row">
          <div>
            <label for="register-email">E-mail</label>
            <input id="register-email" name="email" type="email" autocomplete="email" placeholder="voce@email.com" required />
          </div>
          <div>
            <label for="register-student-id" data-student-number-label>Matrícula</label>
            <input id="register-student-id" name="studentId" type="text" autocomplete="off" placeholder="Sua matrícula" maxlength="48" pattern="[A-Za-z0-9\\-]+" required />
          </div>
        </div>
        <div class="family-invite-fields" data-guardian-register hidden>
          <label for="register-guardian-invite">Convite de vínculo</label>
          <input id="register-guardian-invite" name="inviteCode" type="text" autocomplete="off"
            autocapitalize="none" spellcheck="false" maxlength="256" disabled aria-describedby="register-guardian-help" />
          <p class="family-help" id="register-guardian-help">Na conta do aluno, abra <strong>Meus pedidos → Vincular responsável</strong> para gerar um convite de uso único. Não é preciso compartilhar a senha do aluno.</p>
        </div>
        <label for="register-password">Senha</label>
        <div class="password-field">
          <input id="register-password" name="password" type="password" autocomplete="new-password" placeholder="Mínimo de 8 caracteres" minlength="8" maxlength="128" required />
          <button class="password-toggle" type="button" data-password-toggle aria-label="Mostrar senha" aria-pressed="false">Mostrar</button>
        </div>
        <label for="register-password-confirmation">Confirme sua senha</label>
        <input id="register-password-confirmation" name="passwordConfirmation" type="password" autocomplete="new-password" placeholder="Digite a senha novamente" minlength="8" maxlength="128" required />
        <button class="modal-submit" type="submit">Criar conta</button>
        <p class="modal-status" data-register-status aria-live="polite"></p>
      </form>
      <div class="modal-footer">
        <span>Já tem uma conta?</span>
        <button type="button" data-login-handoff>Entrar</button>
      </div>
    </section>
  </div>`;

const registerModal = createModal({ name: 'register', markup: registerModalMarkup, focus: '#register-name' });

function syncAccountRole(form) {
  const guardian = form.elements.accountRole.value === 'guardian';
  form.querySelector('[data-guardian-register]').hidden = !guardian;
  const kindField = form.querySelector('[data-student-kind]');
  const kindHelp = form.querySelector('[data-student-kind-help]');
  kindField.hidden = guardian;
  kindHelp.hidden = guardian;
  for (const input of kindField.querySelectorAll('input')) input.disabled = guardian;
  form.querySelector('[data-student-number-label]').textContent = guardian ? 'Matrícula do aluno' : 'Matrícula';
  form.elements.studentId.placeholder = guardian ? 'Matrícula do aluno' : 'Sua matrícula';
  form.elements.inviteCode.disabled = !guardian;
  form.elements.inviteCode.required = guardian;
  if (!guardian) form.elements.inviteCode.value = '';
  registerModal.element.querySelector('#register-description').textContent = guardian
    ? 'Crie sua própria conta para fazer pedidos para o aluno vinculado.'
    : 'Informe seus dados para criar sua conta.';
}

export function openRegisterModal() {
  const form = registerModal.element.querySelector('[data-register-form]');
  form.elements.inviteCode.value = '';
  syncAccountRole(form);
  registerModal.open();
}

function setStatus(form, message, state = '') {
  const status = form.querySelector('[data-register-status]');
  if (!status) return;
  status.textContent = message;
  status.dataset.state = state;
}

export function initRegisterModal() {
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const registerTrigger = target.closest('[data-open-register], a[href="/cadastro"]');
    if (registerTrigger && !registerTrigger.closest('[data-modal="login"]')) {
      event.preventDefault();
      openRegisterModal();
      return;
    }

    if (target.closest('[data-login-handoff]')) {
      event.preventDefault();
      registerModal.close();
      window.setTimeout(openLoginModal, 190);
    }
  });

  document.addEventListener('change', (event) => {
    if (!event.target.matches?.('[data-register-form] [name="accountRole"]')) return;
    syncAccountRole(event.target.form);
    setStatus(event.target.form, '');
  });

  document.addEventListener('submit', async (event) => {
    const form = event.target instanceof HTMLFormElement ? event.target : null;
    if (!form?.matches('[data-register-form]')) return;
    event.preventDefault();

    const password = form.querySelector('#register-password');
    const confirmation = form.querySelector('#register-password-confirmation');
    if (password.value !== confirmation.value) {
      confirmation.setCustomValidity('As senhas precisam ser iguais.');
      confirmation.reportValidity();
      confirmation.setCustomValidity('');
      setStatus(form, 'Confira a confirmação da senha.', 'error');
      return;
    }

    const submit = form.querySelector('.modal-submit');
    if (submit?.disabled) return;
    if (submit) submit.disabled = true;
    const choices = form.querySelector('.family-role-choice');
    choices.disabled = true;
    setStatus(form, 'Criando sua conta...');

    try {
      const name = form.elements.name.value.trim();
      const email = form.elements.email.value.trim().toLowerCase();
      const studentId = form.elements.studentId.value.trim();
      const guardian = form.elements.accountRole.value === 'guardian';
      const response = await registerAccount({
        name, email, studentId, password: password.value, guardian,
        studentKind: form.elements.studentKind.value || 'teen',
        inviteCode: form.elements.inviteCode.value.trim(),
      });
      if (!response.ok) {
        const message = guardian
          ? (response.status === 409
              ? 'Não foi possível cadastrar com este e-mail. Se já tiver conta, entre por ela.'
              : 'Não foi possível validar o vínculo. Confira a matrícula e gere um novo convite na conta do aluno, se necessário.')
          : await apiErrorMessage(response, 'Não foi possível criar a conta.');
        setStatus(form, message, 'error');
        return;
      }
      form.reset();
      syncAccountRole(form);
      const passwordInput = form.querySelector('#register-password');
      const passwordToggle = form.querySelector('[data-password-toggle]');
      if (passwordInput) passwordInput.type = 'password';
      if (passwordToggle) {
        passwordToggle.textContent = 'Mostrar';
        passwordToggle.setAttribute('aria-label', 'Mostrar senha');
        passwordToggle.setAttribute('aria-pressed', 'false');
      }
      setStatus(form, guardian ? 'Conta de responsável criada e vinculada. Agora você já pode entrar.' : 'Conta criada. Agora você já pode entrar.', 'success');
    } catch {
      setStatus(form, 'Não foi possível criar a conta agora.', 'error');
    } finally {
      choices.disabled = false;
      if (submit) submit.disabled = false;
    }
  });
}
