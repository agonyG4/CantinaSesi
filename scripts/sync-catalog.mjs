#!/usr/bin/env node
//! Snapshot offline do cardápio, gerado a partir da API.
//!
//! A fonte da verdade é o seed do backend. Este script só cria a cópia usada
//! quando a API está fora do ar; rode-o depois de mudar o catálogo no servidor:
//!
//!   cargo run -p cantina-api &          # API em http://127.0.0.1:8080
//!   node scripts/sync-catalog.mjs
//!
//! `CANTINA_API_URL` permite apontar para outra instância.

import { writeFile } from 'node:fs/promises';

const base = (process.env.CANTINA_API_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const response = await fetch(`${base}/api/v1/products?include_unavailable=true`);
if (!response.ok) {
  console.error(`A API respondeu ${response.status}. O backend está rodando?`);
  process.exit(1);
}

const payload = await response.json();
if (!Array.isArray(payload.items) || !payload.items.length) {
  console.error('A API não devolveu um catálogo válido.');
  process.exit(1);
}

const snapshot = {
  name: 'Sabor Digital school cafeteria catalog',
  locale: 'pt-BR',
  generatedFrom: '/api/v1/products?include_unavailable=true',
  generatedAt: new Date().toISOString(),
  items: payload.items,
};

const target = new URL('../frontend/data/catalog.json', import.meta.url);
await writeFile(target, `${JSON.stringify(snapshot, null, 2)}\n`);
console.log(`Catálogo sincronizado: ${payload.items.length} itens em frontend/data/catalog.json`);
