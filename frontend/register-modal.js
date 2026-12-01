import { apiErrorMessage, apiRequest } from './api.js';
import { createModal } from './modal.js';
import { openLoginModal } from './login-modal.js';

const registerModalMarkup = `
  <div class="modal" data-modal="register" hidden>
    <div class="modal-backdrop" data-modal-close></div>
    <section class="modal-dialog modal-dialog--wide" role="dialog" aria-modal="true" aria-labelledby="register-title" aria-describedby="register-description">
      <button class="modal-close" type="button" data-modal-close aria-label="Fechar cadastro">&times;</button>
      <p class="modal-kicker">SABOR DIGITAL</p>
      <h2 id="register-title">Crie sua conta</h2>
      <p class="modal-intro" id="register-description">Informe sua matrícula e o código fornecido pela escola.</p>
      <form class="modal-form" data-register-form>
        <label for="register-name">Nome completo</label>
        <input id="register-name" name="name" type="text" autocomplete="name" placeholder="Digite seu nome completo" required />
        <div class="modal-row">
          <div>
            <label for="register-email">E-mail</label>
            <input id="register-email" name="email" type="email" autocomplete="email" placeholder="voce@email.com" required />
          </div>
          <div>
            <label for="register-student-id">Matrícula</label>
            <input id="register-student-id" name="studentId" type="text" autocomplete="off" placeholder="Sua matrícula" maxlength="48" pattern="[A-Za-z0-9\\-]+" required />
          </div>
        </div>
        <label for="register-code">Código da escola</label>
        <input id="register-code" name="signupCode" type="password" autocomplete="off" required />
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

export function openRegisterModal() {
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
    if (submit) submit.disabled = true;
    setStatus(form, 'Criando sua conta...');

    try {
      const name = form.elements.name.value.trim();
      const email = form.elements.email.value.trim().toLowerCase();
      const studentId = form.elements.studentId.value.trim();
      const response = await apiRequest('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          student_id: studentId,
          password: password.value,
          signup_code: form.elements.signupCode.value.trim(),
        }),
      });
      if (!response.ok) {
        setStatus(form, await apiErrorMessage(response, 'Não foi possível criar a conta.'), 'error');
        return;
      }
      form.reset();
      const passwordInput = form.querySelector('#register-password');
      const passwordToggle = form.querySelector('[data-password-toggle]');
      if (passwordInput) passwordInput.type = 'password';
      if (passwordToggle) {
        passwordToggle.textContent = 'Mostrar';
        passwordToggle.setAttribute('aria-label', 'Mostrar senha');
        passwordToggle.setAttribute('aria-pressed', 'false');
      }
      setStatus(form, 'Conta criada. Agora você já pode entrar.', 'success');
    } catch {
      setStatus(form, 'Não foi possível criar a conta agora.', 'error');
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}
