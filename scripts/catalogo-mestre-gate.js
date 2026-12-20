#!/usr/bin/env node
/**
 * Gate de integridade do Cardápio Oficial Mestre.
 *
 * Este gate é somente leitura. Ele confirma que:
 * - as variantes de sorvetes de massa têm preço e SKU correspondente no mestre;
 * - os seis SKUs de Casquinha/Copo e os três de Copo recheado permanecem intactos;
 * - nenhuma superfície pública activa reintroduz identificadores legados combinados.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const failures = [];
const checks = [];

function check(name, passed, detail = '') {
  checks.push({ name, passed, detail });
  if (!passed) failures.push({ name, detail });
}

function readJson(relativePath) {
  const file = path.join(ROOT, relativePath);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    failures.push({ name: `${relativePath}: JSON válido`, detail: error.message });
    return null;
  }
}

function readScript(relativePath) {
  const file = path.join(ROOT, relativePath);
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    failures.push({ name: `${relativePath}: leitura`, detail: error.message });
    return '';
  }
}

function normalizedKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function numeric(value) {
  return Number(value);
}

function trackedFiles() {
  try {
    return cp.execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
      .split('\0')
      .filter(Boolean);
  } catch (error) {
    failures.push({ name: 'git ls-files disponível', detail: error.message });
    return [];
  }
}

function isPublishedSource(relativePath) {
  if (!/\.(html|js|json|css)$/i.test(relativePath)) return false;
  if (/^(tests|docs|\.github)\//i.test(relativePath)) return false;
  if (/(^|\/)(\.changes|\.alteracoes-overlays|\.backups|alteracoes|backups|historico|historico-)/i.test(relativePath)) return false;
  if (/\.(before|backup)(\.|$)/i.test(relativePath)) return false;
  if (/^scripts\/(auditoria|audit-|dependency-audit|quality-audit|auto-corrigir|admin-espelho-gate|catalogo-mestre-gate)/i.test(relativePath)) return false;
  return true;
}

const catalog = readJson('dados/produtos.json');
const catalogAdapterSource = readScript('scripts/catalogo-mestre.js');
check('dados/produtos.json: leitura', Boolean(catalog));
check('scripts/catalogo-mestre.js: leitura', Boolean(catalogAdapterSource));

if (catalog && catalogAdapterSource) {
  const master = catalog.cadastro_skus?.por_chave || {};
  const prices = catalog.sorvetes?.preços || catalog.sorvetes?.precos || {};
  check('cadastro_skus.por_chave existe', Object.keys(master).length > 0, Object.keys(master).length);
  const massFlavors = Array.isArray(catalog.sabores_sorvete) ? catalog.sabores_sorvete : [];
  const flavorCodes = massFlavors.map((item) => item?.codigo).filter(Boolean);
  const duplicateFlavorCodes = flavorCodes.filter((code, index) => flavorCodes.indexOf(code) !== index);
  const acaiNatureonFlavor = massFlavors.find((item) => item?.codigo === 'MAS-039');
  const acaiNatureonRecord = master['massas.MAS-039'];
  check('sabores_sorvete contém exactamente 39 sabores', massFlavors.length === 39, { count: massFlavors.length });
  check('sabores_sorvete não duplica código', duplicateFlavorCodes.length === 0, duplicateFlavorCodes);
  check('MAS-039 é Açaí Natureon com preço herdado e estado booleano', Boolean(acaiNatureonFlavor) && acaiNatureonFlavor.nome === 'Açaí Natureon' && Boolean(acaiNatureonRecord) && acaiNatureonRecord.sku === 'MAS-039' && acaiNatureonRecord.nome === 'Açaí Natureon' && acaiNatureonRecord.preco === null && typeof acaiNatureonRecord.ativo === 'boolean', { flavor: acaiNatureonFlavor, record: acaiNatureonRecord });
  check('MAS-039 não aparece nas estruturas de Açaí por copo ou picolé', !Object.values(master).some((record) => record?.sku === 'MAS-039' && (/^Açaí/i.test(record.categoria || '') || record.categoria === 'Picolés')), Object.values(master).filter((record) => record?.sku === 'MAS-039'));
  check('sorvetes.preços não tem chave combinada legada', !Object.keys(prices).some((key) => /casquinha[_/]?copo|copo[_/]?casquinha/i.test(key)), Object.keys(prices));

  const expected = {
    'sorvetes.casquinha.1_bola': { sku: 'SVM-CASK-01', nome: 'Casquinha', tamanho: '1 Bola', preco: 9 },
    'sorvetes.casquinha.2_bolas': { sku: 'SVM-CASK-02', nome: 'Casquinha', tamanho: '2 Bolas', preco: 12 },
    'sorvetes.casquinha.3_bolas': { sku: 'SVM-CASK-03', nome: 'Casquinha', tamanho: '3 Bolas', preco: 14 },
    'sorvetes.copo.1_bola': { sku: 'SVM-COPO-01', nome: 'Copo', tamanho: '1 Bola', preco: 9 },
    'sorvetes.copo.2_bolas': { sku: 'SVM-COPO-02', nome: 'Copo', tamanho: '2 Bolas', preco: 12 },
    'sorvetes.copo.3_bolas': { sku: 'SVM-COPO-03', nome: 'Copo', tamanho: '3 Bolas', preco: 14 },
    'sorvetes.copo_recheado.1_bola': { sku: 'SVM-CR-01', nome: 'Copo recheado', tamanho: '1 Bola', preco: 12 },
    'sorvetes.copo_recheado.2_bolas': { sku: 'SVM-CR-02', nome: 'Copo recheado', tamanho: '2 Bolas', preco: 14 },
    'sorvetes.copo_recheado.3_bolas': { sku: 'SVM-CR-03', nome: 'Copo recheado', tamanho: '3 Bolas', preco: 16 },
    'sorvetes.cascão.1_bola': { sku: 'SVM-CS-01', nome: 'Cascão', tamanho: '1 Bola', preco: 12 },
    'sorvetes.cascão.2_bolas': { sku: 'SVM-CS-02', nome: 'Cascão', tamanho: '2 Bolas', preco: 18 },
    'sorvetes.cestinha.1_bola': { sku: 'SVM-CT-01', nome: 'Cestinha', tamanho: '1 Bola', preco: 14 },
    'sorvetes.cestinha.2_bolas': { sku: 'SVM-CT-02', nome: 'Cestinha', tamanho: '2 Bolas', preco: 20 },
    'sorvetes.cestinha.3_bolas': { sku: 'SVM-CT-03', nome: 'Cestinha', tamanho: '3 Bolas', preco: 24 },
    'tacas.tradicionais.1': { sku: 'TAC-TRD-001', nome: 'Taça Colegial', tamanho: '', preco: 22 },
    'tacas.tradicionais.2': { sku: 'TAC-TRD-002', nome: 'Taça Sundae', tamanho: '', preco: 25 },
    'tacas.tradicionais.3': { sku: 'TAC-TRD-003', nome: 'Taça Banana Split', tamanho: '', preco: 28 },
    'tacas.tradicionais.4': { sku: 'TAC-TRD-004', nome: 'Taça Universitário', tamanho: '', preco: 25 },
    'tacas.tradicionais.5': { sku: 'TAC-TRD-005', nome: 'Taça Morango Split', tamanho: '', preco: 30 },
    'tacas.tradicionais.6': { sku: 'TAC-TRD-006', nome: 'Taça Vaca Preta', tamanho: '', preco: 25 },
    'tacas.tradicionais.7': { sku: 'TAC-TRD-007', nome: 'Taça Sundae com Nutela', tamanho: '', preco: 30 },
    'tacas.tradicionais.8': { sku: 'TAC-TRD-008', nome: 'Taça Ula-Ula', tamanho: '', preco: 50 }
  };

  for (const [key, expectedRecord] of Object.entries(expected)) {
    const actual = master[key];
    check(`${key}: SKU, nome, tamanho e preço oficiais`, Boolean(actual) && actual.sku === expectedRecord.sku && actual.nome === expectedRecord.nome && actual.tamanho === expectedRecord.tamanho && numeric(actual.preco) === expectedRecord.preco && actual.ativo === true, actual || null);
  }

  const massPriceKeys = Object.keys(prices);
  check('tabela de massa contém apenas os cinco formatos oficiais', JSON.stringify(massPriceKeys) === JSON.stringify(['casquinha', 'copo', 'copo_recheado', 'cascão', 'cestinha']), massPriceKeys);
  for (const [format, table] of Object.entries(prices)) {
    for (const [size, price] of Object.entries(table || {})) {
      const key = `sorvetes.${format}.${normalizedKey(size)}`;
      const record = master[key];
      check(`${key}: preço da tabela corresponde ao SKU mestre`, Boolean(record) && numeric(record.preco) === numeric(price) && record.ativo === true, { tablePrice: price, record });
    }
  }

  const massMasterKeys = Object.keys(master).filter((key) => key.startsWith('sorvetes.'));
  const missingPriceRows = massMasterKeys.filter((key) => {
    const match = key.match(/^sorvetes\.([^\.]+)\.(.+)$/);
    if (!match) return false;
    const table = prices[match[1]];
    if (!table) return true;
    const size = Object.keys(table).find((candidate) => normalizedKey(candidate) === match[2]);
    return !size;
  });
  check('cada SKU de sorvete de massa tem linha de preço oficial', missingPriceRows.length === 0, missingPriceRows);

  const skuValues = Object.values(master).map((record) => record?.sku).filter(Boolean);
  const duplicateSkus = skuValues.filter((sku, index) => skuValues.indexOf(sku) !== index);
  check('cadastro mestre não duplica SKU', duplicateSkus.length === 0, duplicateSkus);

  const sandbox = { window: {} };
  vm.runInNewContext(catalogAdapterSource, sandbox, { filename: 'scripts/catalogo-mestre.js' });
  const adapter = sandbox.window.ITAP_CATALOGO_MESTRE;
  check('adaptador do catálogo mestre expõe dependeBaseAcai', typeof adapter?.dependeBaseAcai === 'function');
  if (adapter?.aplicar && adapter?.dependeBaseAcai) {
    const simulated = JSON.parse(JSON.stringify(catalog));
    if (simulated.cadastro_skus?.por_chave?.['massas.MAS-039']) simulated.cadastro_skus.por_chave['massas.MAS-039'].ativo = false;
    const applied = adapter.aplicar(simulated);
    const dependentKeys = Object.keys(simulated.cadastro_skus?.por_chave || {}).filter((key) => adapter.dependeBaseAcai(simulated, key));
    const dependentSkusAreAcaPrefixed = dependentKeys.every((key) => simulated.cadastro_skus.por_chave[key]?.sku && simulated.cadastro_skus.por_chave[key].sku.startsWith('ACA-'));
    check('dependeBaseAcai cobre apenas SKUs ACA- dependentes da base', dependentSkusAreAcaPrefixed, dependentKeys.map((key) => simulated.cadastro_skus.por_chave[key]?.sku));
    check('picolé de açaí permanece produto independente da base', adapter.dependeBaseAcai(simulated, 'picoles.leite_com_recheio.PIC-REC-001') === false, simulated.cadastro_skus?.por_chave?.['picoles.leite_com_recheio.PIC-REC-001']);
    check('MAS-039 inativo esgota copos e taças de açaí no catálogo aplicado', (applied.açaí?.categorias || []).filter((cat) => cat.id !== 'informacoes').every((cat) => (cat.produtos || []).every((produto) => produto.esgotado === true)), applied.açaí?.categorias);
    check('MAS-039 inativo não esgota o picolé de açaí separado', applied.picolés?.leite_com_recheio?.sabores?.find((item) => item?.codigo === 'PIC-REC-001')?.esgotado !== true, applied.picolés?.leite_com_recheio?.sabores?.find((item) => item?.codigo === 'PIC-REC-001'));
  }
}

const forbiddenFragments = [
  ['casquinha', '_', 'copo'],
  ['copo', '_', 'casquinha'],
  ['casquinha', '/', 'copo'],
  ['copo', '/', 'casquinha'],
  ['casquinha', ' ou ', 'copo'],
  ['copo', ' ou ', 'casquinha']
];
const forbiddenPattern = new RegExp(forbiddenFragments.map((parts) => parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*')).join('|'), 'i');
const activeMatches = [];
for (const relativePath of trackedFiles().filter(isPublishedSource)) {
  const source = fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
  if (forbiddenPattern.test(source)) activeMatches.push(relativePath);
}
check('superfícies publicadas sem nomenclatura legada combinada', activeMatches.length === 0, activeMatches);

const summary = {
  generatedAt: new Date().toISOString(),
  root: ROOT,
  checks: checks.length,
  passed: checks.filter((item) => item.passed).length,
  failed: failures.length,
  failures
};
console.log(JSON.stringify(summary, null, 2));
if (failures.length) process.exit(1);
