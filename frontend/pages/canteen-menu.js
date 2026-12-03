//! Cadastro e edição dos produtos da cantina.

import { isLocalSession } from '../api.js';
import { pageShell } from '../lib/app-shell.js';
import { productImageMarkup } from '../lib/cards.js';
import { createCatalogProduct, loadCategories, loadProducts, nameCategories, updateCatalogPhoto, updateCatalogProduct } from '../lib/catalog.js';
import { escapeHtml } from '../lib/dom.js';
import { money, parsePriceInput } from '../lib/format.js';
import { prepareProductPhoto } from '../lib/product-photo.js';

function productForm(product, categories) {
  const fields = product ?? {};
  const options = categories.map(({ id, name }) =>
    `<option value="${escapeHtml(id)}"${id === fields.categoryId ? ' selected' : ''}>${escapeHtml(name)}</option>`,
  ).join('');
  return `
    <form data-product-form class="canteen-product-form">
      <label>Nome<input name="name" value="${escapeHtml(fields.name || '')}" required /></label>
      <label>Descrição<input name="description" value="${escapeHtml(fields.description || '')}" /></label>
      <div class="canteen-form-row">
        <label>Preço (R$)<input name="price" inputmode="decimal" autocomplete="off"
          value="${product ? (fields.price / 100).toFixed(2).replace('.', ',') : ''}" placeholder="7,50" required /></label>
        <label>Categoria<select name="categoryId" required>${options}</select></label>
      </div>
      <label class="canteen-checkbox"><input name="available" type="checkbox"${fields.available !== false ? ' checked' : ''} /> Disponível para os alunos</label>
      <button class="primary-action" type="submit">${product ? 'Salvar alterações' : 'Adicionar produto'}</button>
      <p class="canteen-form-feedback" role="status"></p>
    </form>`;
}

function bindForm(form, product, categories, onSave) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const price = parsePriceInput(form.elements.price.value);
    const category = categories.find(({ id }) => id === form.elements.categoryId.value);
    const feedback = form.querySelector('[role="status"]');
    const submit = form.querySelector('[type="submit"]');
    if (price === null || !category) {
      feedback.textContent = 'Informe um preço válido e selecione a categoria.';
      feedback.dataset.state = 'error';
      return;
    }
    const values = {
      ...product,
      name: form.elements.name.value.trim(),
      description: form.elements.description.value.trim(),
      price,
      categoryId: category.id,
      categoryApiId: category.apiId,
      category: category.name,
      available: form.elements.available.checked,
    };

    submit.disabled = true;
    feedback.textContent = 'Salvando…';
    feedback.dataset.state = '';
    try {
      const saved = await (product ? updateCatalogProduct(values) : createCatalogProduct(values));
      onSave({ ...saved, category: category.name });
      if (!product) form.reset();
      feedback.textContent = `${saved.name} foi salvo no cardápio.`;
      feedback.dataset.state = 'success';
    } catch (error) {
      feedback.textContent = error.message || 'Não foi possível salvar este produto.';
      feedback.dataset.state = 'error';
    } finally {
      submit.disabled = false;
    }
  });
}

function photoForm() {
  return `
    <form class="canteen-product-form" data-photo-form>
      <label>Trocar foto<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" /></label>
      <p class="canteen-photo-hint">Ou copie uma imagem e cole aqui com Ctrl+V.</p>
      <div class="canteen-photo-preview" data-photo-preview hidden></div>
      <button class="primary-action" type="submit">Salvar foto</button>
      <p class="canteen-form-feedback" role="status"></p>
    </form>`;
}

function bindPhotoForm(form, product, onSave) {
  const input = form.elements.photo;
  const preview = form.querySelector('[data-photo-preview]');
  const feedback = form.querySelector('[role="status"]');
  const button = form.querySelector('button');
  let pastedFile = null;
  let previewUrl = '';

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = '';
    preview.hidden = true;
    preview.innerHTML = '';
  }

  function showPreview(file) {
    clearPreview();
    previewUrl = URL.createObjectURL(file);
    preview.innerHTML = `<img src="${previewUrl}" alt="Prévia da foto selecionada" />`;
    preview.hidden = false;
  }

  function chooseFile(file) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      feedback.textContent = 'Cole uma imagem JPG, PNG ou WebP.';
      feedback.dataset.state = 'error';
      return;
    }
    pastedFile = file;
    try {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
    } catch {
      // The pasted file is still kept in memory for the upload.
    }
    showPreview(file);
    feedback.textContent = 'Imagem colada. Clique em "Salvar foto" para enviar.';
    feedback.dataset.state = '';
  }

  input.addEventListener('change', () => {
    pastedFile = null;
    const file = input.files[0];
    if (file) showPreview(file);
    else clearPreview();
    feedback.textContent = '';
    feedback.dataset.state = '';
  });

  form.addEventListener('photo-pasted', (event) => chooseFile(event.detail?.file));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = pastedFile || input.files[0];
    if (!file) {
      feedback.textContent = 'Escolha ou cole uma foto antes de salvar.';
      feedback.dataset.state = 'error';
      return;
    }
    button.disabled = true;
    feedback.dataset.state = '';
    feedback.textContent = 'Salvando foto…';
    try {
      const saved = await updateCatalogPhoto(product.id, await prepareProductPhoto(file));
      form.reset();
      pastedFile = null;
      clearPreview();
      onSave(saved);
      feedback.textContent = 'Foto atualizada no cardápio.';
      feedback.dataset.state = 'success';
    } catch (error) {
      feedback.textContent = error.message || 'Não foi possível salvar a foto.';
      feedback.dataset.state = 'error';
    } finally {
      button.disabled = false;
    }
  });
}

let activePasteHandler = null;

export async function renderCanteenMenu() {
  pageShell('canteen-menu', `
    <section class="page-heading canteen-heading">
      <h1>Gerenciar cardápio</h1>
      <p>Cadastre produtos, ajuste preços e controle o que aparece para os alunos.</p>
    </section>
    <div class="canteen-editor" id="canteen-editor"><p class="loading-note">Carregando cardápio…</p></div>
  `, { role: 'canteen' });

  const editor = document.querySelector('#canteen-editor');
  const local = isLocalSession();
  try {
    const [items, categories] = await Promise.all([
      loadProducts({ includeUnavailable: true, strict: !local }),
      loadCategories({ strict: !local }),
    ]);
    if (!editor.isConnected) return;
    editor.innerHTML = `
      <section class="canteen-menu-card canteen-editor-new">
        <h2>Novo produto</h2>
        ${local ? '<p>Use uma conta da cantina no servidor para cadastrar produtos.</p>'
          : categories.length ? productForm(null, categories)
            : '<p>Cadastre uma categoria pela CLI antes de adicionar produtos.</p>'}
      </section>
      <section class="canteen-editor-list">
        <h2>Produtos do cardápio</h2>
        <div id="canteen-menu-list"></div>
      </section>`;
    const list = editor.querySelector('#canteen-menu-list');

    function addProduct(saved) {
      const card = document.createElement('details');
      card.className = 'canteen-menu-card canteen-edit-item';
      card.innerHTML = `<summary><div class="canteen-thumbnail"></div><span><strong></strong><small></small></span><span class="catalog-availability"></span></summary>
        <div class="canteen-editor-picture"></div>
        ${local ? '' : photoForm()}
        ${productForm(saved, categories)}`;
      const updateSummary = (product) => {
        card.querySelector('.canteen-thumbnail').innerHTML = productImageMarkup(product, 'canteen-thumb-frame');
        card.querySelector('.canteen-editor-picture').innerHTML = productImageMarkup(product, 'canteen-photo-frame');
        card.querySelector('strong').textContent = product.name;
        card.querySelector('small').textContent = `${product.category} · ${money(product.price)}`;
        const availability = card.querySelector('.catalog-availability');
        availability.textContent = product.available ? 'Disponível' : 'Indisponível';
        availability.classList.toggle('is-available', Boolean(product.available));
      };
      updateSummary(saved);
      bindForm(card.querySelector('[data-product-form]'), saved, categories, (product) => {
        const image = saved.has_photo && product.has_photo ? saved.image : product.image;
        Object.assign(saved, product, { image });
        updateSummary(saved);
      });
      if (!local) bindPhotoForm(card.querySelector('[data-photo-form]'), saved, (product) => {
        saved.has_photo = product.has_photo;
        saved.image = `${product.image}?v=${Date.now()}`;
        updateSummary(saved);
      });
      list.append(card);
    }

    const products = nameCategories(items, categories);
    if (!products.length) list.innerHTML = '<p class="empty-note">Nenhum produto cadastrado.</p>';
    products.forEach(addProduct);
    const createForm = editor.querySelector('.canteen-editor-new form');
    if (createForm) bindForm(createForm, null, categories, (saved) => {
      list.querySelector('.empty-note')?.remove();
      addProduct(saved);
    });

    // Ctrl+V anywhere in the page sends the image to the photo form the user
    // is working on: the focused one, the focused product card, or the single
    // expanded card. With several cards open, we do not guess.
    if (activePasteHandler) document.removeEventListener('paste', activePasteHandler);
    activePasteHandler = (event) => {
      if (!editor.isConnected) return;
      const item = [...(event.clipboardData?.items || [])]
        .find((entry) => entry.kind === 'file' && entry.type.startsWith('image/'));
      if (!item) return;
      const file = item.getAsFile();
      if (!file) return;
      const active = document.activeElement instanceof Element ? document.activeElement : null;
      let form = active?.closest('[data-photo-form]') || null;
      if (!form) form = active?.closest('details.canteen-edit-item')?.querySelector('[data-photo-form]') || null;
      if (!form) {
        const openCards = [...list.querySelectorAll('details[open]')];
        form = openCards.length === 1 ? openCards[0].querySelector('[data-photo-form]') : null;
      }
      if (!form) {
        const forms = [...list.querySelectorAll('[data-photo-form]')];
        form = forms.length === 1 ? forms[0] : null;
      }
      if (!form) return;
      event.preventDefault();
      form.dispatchEvent(new CustomEvent('photo-pasted', { detail: { file }, bubbles: true }));
    };
    document.addEventListener('paste', activePasteHandler);
  } catch (error) {
    editor.innerHTML = `<p class="empty-note">${escapeHtml(error.message || 'Não foi possível carregar o cardápio.')}</p>`;
  }
}
