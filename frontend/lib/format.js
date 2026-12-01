//! Formatação e conversão de valores exibidos na interface.

export const money = (cents) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);

export function parsePriceInput(value) {
  const raw = String(value ?? '').trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!/^(?:\d+(?:[,.]\d{1,2})?|\d{1,3}(?:\.\d{3})+,\d{1,2})$/.test(raw)) return null;
  const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
  const cents = Math.round(Number(normalized) * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function itemCountLabel(count) {
  const total = Number(count) || 0;
  return `${total} ${total === 1 ? 'item' : 'itens'}`;
}
