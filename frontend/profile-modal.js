import { getLocalAccount, saveLocalAccount } from './api.js';
import { createModal } from './modal.js';

const profileModalMarkup = `
  <div class="modal" data-modal="profile" hidden>
    <div class="modal-backdrop" data-modal-close></div>
    <section class="modal-dialog modal-dialog--wide" role="dialog" aria-modal="true" aria-labelledby="profile-title" aria-describedby="profile-description">
      <button class="modal-close" type="button" data-modal-close aria-label="Fechar edição de perfil">&times;</button>
      <p class="modal-kicker">SEU PERFIL</p>
      <h2 id="profile-title">Editar perfil</h2>
      <p class="modal-intro" id="profile-description">Você pode mudar o nome exibido neste navegador. Matrícula e turma são atualizadas pela administração da cantina.</p>
      <form class="modal-form" data-profile-form>
        <label for="profile-name">Nome completo</label>
        <input id="profile-name" name="name" type="text" autocomplete="name" required />
        <label for="profile-email">E-mail</label>
        <input id="profile-email" name="email" type="email" autocomplete="email" readonly />
        <button class="modal-submit" type="submit">Salvar alterações</button>
        <p class="modal-status" data-profile-status aria-live="polite"></p>
      </form>
    </section>
  </div>`;

const profileModal = createModal({ name: 'profile', markup: profileModalMarkup, focus: '#profile-name' });

export function openProfileModal(profile = {}) {
  const form = profileModal.element.querySelector('[data-profile-form]');
  form.dataset.profileKey = profile.profileKey || `sabor-digital-profile:${profile.email || 'default'}`;
  form.elements.name.value = profile.name || '';
  form.elements.email.value = profile.email || '';
  const status = form.querySelector('[data-profile-status]');
  if (status) {
    status.textContent = '';
    status.dataset.state = '';
  }
  profileModal.open();
}

export function initProfileModal() {
  document.addEventListener('submit', (event) => {
    const form = event.target instanceof HTMLFormElement ? event.target : null;
    if (!form?.matches('[data-profile-form]')) return;
    event.preventDefault();

    const name = form.elements.name.value.trim();
    const email = form.elements.email.value.trim();
    const status = form.querySelector('[data-profile-status]');
    if (!name) {
      status.textContent = 'Informe o nome a ser exibido.';
      status.dataset.state = 'error';
      return;
    }
    const profile = { name };
    localStorage.setItem(form.dataset.profileKey || `sabor-digital-profile:${email}`, JSON.stringify(profile));
    const account = getLocalAccount(email);
    if (account) saveLocalAccount({ ...account, name });

    if (status) {
      status.textContent = 'Perfil atualizado.';
      status.dataset.state = 'success';
    }
    document.dispatchEvent(new CustomEvent('profile-saved', { detail: profile }));
    window.setTimeout(() => profileModal.close(), 500);
  });
}
