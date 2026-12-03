//! Cadastro institucional, disponível apenas na sessão administrativa do servidor.

import { apiErrorMessage, apiRequest, getAccessToken, getSessionUser, isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';

const endpoint = '/api/v1/admin/students';
const studentRecord = ({ id, name, student_id, class_name, student_kind }) => ({ id, name, student_id, class_name, student_kind });
const kindLabel = (kind) => kind === 'child' ? 'Criança' : 'Adolescente';
const lower = (value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');

function rowMarkup() {
  return `<summary><strong></strong><span></span><small></small></summary>
    <form class="canteen-product-form">
      <div class="canteen-form-row">
        <label>Matrícula<input name="student_id" required maxlength="48" autocomplete="off" pattern="[A-Za-z0-9\\-]+" /></label>
        <label>Turma<input name="class_name" maxlength="80" autocomplete="off" placeholder="Sem turma" /></label>
      </div>
      <button class="primary-action" type="submit">Salvar dados do aluno</button>
      <p class="canteen-form-feedback" role="status"></p>
    </form>`;
}

export async function renderAdminStudents() {
  const token = getAccessToken();
  const allowed = () => Boolean(token) && token === getAccessToken()
    && getSessionUser()?.role === 'admin' && !isLocalSession();
  if (!allowed()) return;
  pageShell('canteen-students', `
    <section class="page-heading canteen-heading">
      <span class="section-kicker">ADMINISTRAÇÃO</span>
      <h1>Alunos cadastrados</h1>
      <p>Consulte e atualize a matrícula e a turma dos alunos.</p>
    </section>
    <section class="family-admin" aria-label="Cadastro institucional de alunos">
      <label for="family-admin-search">Buscar aluno</label>
      <input id="family-admin-search" type="search" placeholder="Nome, matrícula ou turma" disabled />
      <p data-family-admin-count role="status">Carregando alunos…</p>
      <button type="button" class="refresh-order" data-family-admin-retry hidden>Tentar novamente</button>
      <div data-family-admin-list></div>
    </section>
  `, { role: 'canteen' });

  const root = document.querySelector('.family-admin');
  const list = root.querySelector('[data-family-admin-list]');
  const search = root.querySelector('#family-admin-search');
  const count = root.querySelector('[data-family-admin-count]');
  const retry = root.querySelector('[data-family-admin-retry]');
  const rows = new Map();
  const current = () => root.isConnected && allowed();

  function filterStudents() {
    const terms = lower(search.value).trim().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const { row, record } of rows.values()) {
      const text = [record.name, record.student_id, record.class_name, kindLabel(record.student_kind)].map(lower).join(' ');
      row.hidden = !terms.every((term) => text.includes(term));
      if (!row.hidden) shown++;
    }
    count.textContent = !rows.size ? 'Nenhum aluno cadastrado.'
      : !shown ? 'Nenhum aluno encontrado para essa busca.'
        : `${shown} ${shown === 1 ? 'aluno' : 'alunos'}${terms.length ? ` de ${rows.size}` : ''}`;
  }

  function appendStudent(record) {
    const row = document.createElement('details');
    row.className = 'canteen-menu-card family-admin-row';
    row.innerHTML = rowMarkup();
    const form = row.querySelector('form');
    const button = form.querySelector('button');
    const feedback = form.querySelector('[role="status"]');
    const item = { row, record };
    rows.set(record.id, item);
    function updateFields(saved) {
      const [name, studentId, className] = row.querySelector('summary').children;
      name.textContent = saved.name;
      studentId.textContent = saved.student_id;
      className.textContent = `${saved.class_name || 'Sem turma'} · ${kindLabel(saved.student_kind)}`;
      form.elements.student_id.value = saved.student_id;
      form.elements.class_name.value = saved.class_name || '';
    }
    updateFields(record);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!current() || button.disabled) return;
      const student_id = form.elements.student_id.value.trim();
      const class_name = form.elements.class_name.value.trim() || null;
      button.disabled = true;
      form.elements.student_id.disabled = true;
      form.elements.class_name.disabled = true;
      feedback.dataset.state = '';
      feedback.textContent = 'Salvando…';
      try {
        const response = await apiRequest(`${endpoint}/${encodeURIComponent(record.id)}`, {
          method: 'PATCH', body: JSON.stringify({ student_id, class_name }),
        });
        if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível atualizar o cadastro.'));
        const saved = studentRecord(await response.json());
        if (!current()) return;
        item.record = saved;
        updateFields(saved);
        filterStudents();
        feedback.dataset.state = 'success';
        feedback.textContent = 'Cadastro atualizado.';
        if (row.hidden) count.textContent = `Cadastro atualizado. ${count.textContent}`;
      } catch (error) {
        if (!root.isConnected) return;
        feedback.dataset.state = 'error';
        feedback.textContent = error.message || 'Não foi possível atualizar o cadastro.';
      } finally {
        if (current()) {
          button.disabled = false;
          form.elements.student_id.disabled = false;
          form.elements.class_name.disabled = false;
        }
      }
    });
    list.append(row);
  }

  async function loadStudents() {
    if (!current()) return;
    retry.hidden = true;
    search.disabled = true;
    count.textContent = 'Carregando alunos…';
    try {
      const response = await apiRequest(endpoint);
      if (!response.ok) throw new Error(await apiErrorMessage(response, 'Não foi possível carregar os alunos.'));
      const { items } = await response.json();
      if (!current()) return;
      rows.clear();
      list.replaceChildren();
      for (const record of items.map(studentRecord)) appendStudent(record);
      search.disabled = !rows.size;
      filterStudents();
    } catch (error) {
      if (!root.isConnected) return;
      count.textContent = error.message || 'Não foi possível carregar os alunos.';
      retry.hidden = !current();
    }
  }

  document.addEventListener('session-expired', () => {
    if (!root.isConnected) return;
    rows.clear();
    list.replaceChildren();
    search.value = '';
    search.disabled = true;
    count.textContent = 'Entre novamente como administrador para ver os cadastros.';
  }, { once: true });
  retry.addEventListener('click', loadStudents);
  search.addEventListener('input', filterStudents);
  await loadStudents();
}
