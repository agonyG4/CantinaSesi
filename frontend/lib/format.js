//! Formatação e conversão de valores exibidos na interface.

export const money = (cents) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);

export function parsePriceInput(value) {
  const raw = String(value ?? '').trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!raw) return null;
  const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) : null;
}

export function itemCountLabel(count) {
  const total = Number(count) || 0;
  return `${total} ${total === 1 ? 'item' : 'itens'}`;
}
