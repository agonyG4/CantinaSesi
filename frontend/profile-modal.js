import { getLocalAccount, saveLocalAccount } from './api.js';
import { createModal } from './modal.js';

const profileModalMarkup = `
  <div class="modal" data-modal="profile" hidden>
    <div class="modal-backdrop" data-modal-close></div>
    <section class="modal-dialog modal-dialog--wide" role="dialog" aria-modal="true" aria-labelledby="profile-title" aria-describedby="profile-description">
      <button class="modal-close" type="button" data-modal-close aria-label="Fechar edição de perfil">&times;</button>
      <p class="modal-kicker">SEU PERFIL</p>
      <h2 id="profile-title">Editar perfil</h2>
      <p class="modal-intro" id="profile-description">Mantenha seus dados atualizados para facilitar a retirada dos pedidos.</p>
      <form class="modal-form" data-profile-form>
        <label for="profile-name">Nome completo</label>
        <input id="profile-name" name="name" type="text" autocomplete="name" required />
        <label for="profile-email">E-mail</label>
        <input id="profile-email" name="email" type="email" autocomplete="email" readonly />
        <div class="modal-row">
          <div>
            <label for="profile-student-id">Matrícula</label>
            <input id="profile-student-id" name="studentId" type="text" autocomplete="off" required />
          </div>
          <div>
            <label for="profile-class">Turma</label>
            <input id="profile-class" name="className" type="text" required />
          </div>
        </div>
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
  form.elements.studentId.value = profile.studentId || '';
  form.elements.className.value = profile.className || '';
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

    const profile = {
      name: form.elements.name.value.trim(),
      email: form.elements.email.value.trim(),
      studentId: form.elements.studentId.value.trim(),
      className: form.elements.className.value.trim(),
    };
    localStorage.setItem(form.dataset.profileKey || `sabor-digital-profile:${profile.email}`, JSON.stringify(profile));
    const account = getLocalAccount(profile.email);
    if (account) saveLocalAccount({ ...account, name: profile.name, studentId: profile.studentId, className: profile.className });

    const status = form.querySelector('[data-profile-status]');
    if (status) {
      status.textContent = 'Perfil atualizado.';
      status.dataset.state = 'success';
    }
    document.dispatchEvent(new CustomEvent('profile-saved', { detail: profile }));
    window.setTimeout(() => profileModal.close(), 500);
  });
}
