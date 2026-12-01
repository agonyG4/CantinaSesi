import { apiErrorMessage, apiRequest, authenticateLocalUser, isCanteenUser, saveActiveUser, setAccessToken } from './api.js';
import { createModal } from './modal.js';

const loginModalMarkup = `
  <div class="modal" data-modal="login" hidden>
    <div class="modal-backdrop" data-modal-close></div>
    <section class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="login-title" aria-describedby="login-description">
      <button class="modal-close" type="button" data-modal-close aria-label="Fechar login">&times;</button>
      <p class="modal-kicker">SABOR DIGITAL</p>
      <h2 id="login-title">Entre na sua conta</h2>
      <p class="modal-intro" id="login-description">Acompanhe seus pedidos e monte seu lanche com antecedência.</p>
      <form class="modal-form" data-login-form>
        <label for="login-email">E-mail</label>
        <input id="login-email" name="email" type="text" autocomplete="username" placeholder="Digite seu e-mail" required />
        <label for="login-password">Senha</label>
        <div class="password-field">
          <input id="login-password" name="password" type="password" autocomplete="current-password" placeholder="Digite sua senha" required />
          <button class="password-toggle" type="button" data-password-toggle aria-label="Mostrar senha" aria-pressed="false">Mostrar</button>
        </div>
        <button class="modal-submit" type="submit">Entrar</button>
        <p class="modal-status" data-login-status aria-live="polite"></p>
      </form>
      <div class="modal-footer">
        <span>Primeiro acesso?</span>
        <a href="/cadastro" data-login-register>Crie sua conta</a>
      </div>
    </section>
  </div>`;

const loginModal = createModal({ name: 'login', markup: loginModalMarkup, focus: '#login-email' });

export function openLoginModal() {
  loginModal.open();
}

function setStatus(form, message, state = '') {
  const status = form.querySelector('[data-login-status]');
  if (!status) return;
  status.textContent = message;
  status.dataset.state = state;
}

function finishLogin(form, user, message) {
  setStatus(form, message, 'success');
  document.dispatchEvent(new CustomEvent('user-authenticated', { detail: user }));
  window.setTimeout(() => {
    loginModal.close();
    if (isCanteenUser(user) && window.location.pathname.replace(/\/$/, '') !== '/cantina') {
      window.location.href = '/cantina';
    }
  }, 600);
}

export function initLoginModal({ onRegister } = {}) {
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const loginTrigger = target.closest('[data-open-login], a[href="/login"]');
    if (loginTrigger && !loginTrigger.closest('[data-modal="register"]')) {
      event.preventDefault();
      openLoginModal();
      return;
    }

    if (target.closest('[data-login-register]')) {
      event.preventDefault();
      loginModal.close();
      window.setTimeout(() => onRegister?.(), 190);
    }
  });

  document.addEventListener('submit', (event) => {
    const form = event.target instanceof HTMLFormElement ? event.target : null;
    if (!form?.matches('[data-login-form]')) return;
    event.preventDefault();
    const submit = form.querySelector('.modal-submit');
    if (submit) submit.disabled = true;
    setStatus(form, 'Entrando...');

    (async () => {
      let apiFailure = new Error('E-mail ou senha inválidos.');
      try {
        const response = await apiRequest('/api/v1/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: form.elements.email.value.trim(),
            password: form.elements.password.value,
          }),
        });
        if (response.ok) {
          const payload = await response.json();
          setAccessToken(payload.access_token);
          saveActiveUser(payload.user);
          finishLogin(form, payload.user, `Bem-vindo, ${payload.user?.name || 'estudante'}!`);
          return;
        }
        apiFailure = new Error(await apiErrorMessage(response, 'E-mail ou senha inválidos.'));
      } catch (error) {
        apiFailure = error;
      }

      const localUser = await authenticateLocalUser(form.elements.email.value, form.elements.password.value);
      if (!localUser) throw apiFailure;
      setAccessToken(`local:${localUser.id}`);
      saveActiveUser(localUser);
      finishLogin(form, localUser, `Bem-vindo, ${localUser.name}!`);
    })()
      .catch((error) => setStatus(form, error.message || 'Não foi possível entrar agora.', 'error'))
      .finally(() => {
        if (submit) submit.disabled = false;
      });
  });
}
