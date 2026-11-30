const markupByName = new Map();
let activeModalName = null;
let behaviorReady = false;

function initModalBehavior() {
  if (behaviorReady) return;
  behaviorReady = true;

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const closeTrigger = target.closest('[data-modal-close]');
    if (closeTrigger) {
      const modal = closeTrigger.closest('[data-modal]');
      if (modal) closeModal(modal.dataset.modal);
      return;
    }

    const passwordToggle = target.closest('[data-password-toggle]');
    if (!passwordToggle) return;
    const input = passwordToggle.closest('.password-field')?.querySelector('input');
    if (!input) return;
    const isVisible = input.type === 'text';
    input.type = isVisible ? 'password' : 'text';
    passwordToggle.textContent = isVisible ? 'Mostrar' : 'Ocultar';
    passwordToggle.setAttribute('aria-label', isVisible ? 'Mostrar senha' : 'Ocultar senha');
    passwordToggle.setAttribute('aria-pressed', String(!isVisible));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && activeModalName) closeModal(activeModalName);
  });
}

function ensureModal(name) {
  let modal = document.querySelector(`[data-modal="${name}"]`);
  if (modal) return modal;
  const markup = markupByName.get(name);
  if (!markup) return null;
  document.body.insertAdjacentHTML('beforeend', markup);
  return document.querySelector(`[data-modal="${name}"]`);
}

export function createModal({ name, markup, focus }) {
  initModalBehavior();
  markupByName.set(name, markup);
  ensureModal(name);

  return {
    name,
    get element() {
      return ensureModal(name);
    },
    open() {
      const modal = ensureModal(name);
      if (!modal) return;
      document.querySelectorAll('.modal.is-open').forEach((openModal) => {
        openModal.classList.remove('is-open');
        openModal.hidden = true;
      });
      modal.hidden = false;
      document.body.classList.add('modal-open');
      activeModalName = name;
      window.requestAnimationFrame(() => {
        modal.classList.add('is-open');
        if (focus) modal.querySelector(focus)?.focus();
      });
    },
    close() {
      closeModal(name);
    },
  };
}

export function closeModal(name) {
  const modal = document.querySelector(`[data-modal="${name}"]`);
  if (!modal) {
    if (!document.querySelector('.modal.is-open')) document.body.classList.remove('modal-open');
    return;
  }
  modal.classList.remove('is-open');
  if (!document.querySelector('.modal.is-open')) document.body.classList.remove('modal-open');
  window.setTimeout(() => {
    modal.hidden = true;
  }, 180);
  if (activeModalName === name) activeModalName = null;
}
