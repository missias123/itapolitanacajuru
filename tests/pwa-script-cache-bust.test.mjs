import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const pages = [
  'index.html',
  'encomendas.html',
  'sobre.html',
  'dicas.html',
  'politica-privacidade.html',
  'offline.html'
];

const expectedBotRef = 'scripts/ita-bot-engine.js?v=20260920-price-sync2';
const expectedRetiradaRef = 'scripts/retirada.js?v=20260920-price-sync2';

test('páginas ativas usam query versionada atual para ita-bot-engine', () => {
  for (const page of pages) {
    const html = fs.readFileSync(new URL(page, root), 'utf8');
    assert.match(html, new RegExp(expectedBotRef.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      `${page} precisa referenciar ${expectedBotRef}`);
  }
});

test('retirada.html usa query versionada atual para retirada.js', () => {
  const html = fs.readFileSync(new URL('retirada.html', root), 'utf8');
  assert.match(html, new RegExp(expectedRetiradaRef.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('service worker incrementa nomes de cache para invalidar scripts antigos', () => {
  const sw = fs.readFileSync(new URL('sw.js', root), 'utf8');
  assert.match(sw, /const CACHE_NAME\s*=\s*'itapolitana-v13';/);
  assert.match(sw, /const ASSETS_CACHE\s*=\s*'assets-v13';/);
  assert.doesNotMatch(sw, /itapolitana-v12/);
  assert.doesNotMatch(sw, /assets-v12/);
});
