import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../scripts/retirada.js', import.meta.url), 'utf8');

function extractBetween(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(start, -1, `início não encontrado: ${startMarker}`);
  assert.notEqual(end, -1, `fim não encontrado: ${endMarker}`);
  return source.slice(start, end);
}

const snippet = extractBetween('const RETIRADA_SKUS_PRECO_FIXO = new Set([', 'function setOrderStage(stage) {');

function loadHelpers() {
  const context = {
    document: {
      createElement: () => ({ id: '', className: '', textContent: '', hidden: false }),
      body: { insertBefore: () => {} }
    },
    $: () => null,
    console
  };
  vm.runInNewContext(`${snippet}\nthis.helpers={extractTargetMasterSkuPrices,refreshCartTargetSkuPrices,validateCartTargetSkuPrices,buildCartTargetPriceValidationError,cartPriceSyncNoticeMessage};`, context);
  return context.helpers;
}

test('atualiza somente os 22 SKUs-alvo e preserva demais campos do carrinho', () => {
  const h = loadHelpers();
  const cart = [
    { sku: 'SVM-COPO-02', price: 10, quantity: 2, boxAddOns: [{ sku: 'ACR-1', quantity: 1, price: 3 }], notes: 'sem alteração' },
    { sku: 'MLK-TRD-001', price: 18, quantity: 1, boxAddOns: [] }
  ];
  const data = {
    cadastro_skus: {
      por_chave: {
        a: { sku: 'SVM-COPO-02', preco: 12, ativo: true, disponivel: true },
        b: { sku: 'MLK-TRD-001', preco: 18, ativo: true, disponivel: true }
      }
    }
  };
  const result = h.refreshCartTargetSkuPrices(cart, data);
  assert.equal(result.changed.length, 1);
  assert.equal(result.changed[0].sku, 'SVM-COPO-02');
  assert.equal(result.cart[0].price, 12);
  assert.equal(result.cart[0].quantity, 2);
  assert.deepEqual(result.cart[0].boxAddOns, [{ sku: 'ACR-1', quantity: 1, price: 3 }]);
  assert.equal(result.cart[0].notes, 'sem alteração');
  assert.equal(result.cart[1].price, 18);
});

test('não sobrescreve preço quando cadastro falha, SKU não existe ou está indisponível', () => {
  const h = loadHelpers();
  const cart = [{ sku: 'SVM-CASK-01', price: 9, quantity: 1 }];
  const missingCatalog = h.refreshCartTargetSkuPrices(cart, {});
  assert.equal(missingCatalog.changed.length, 0);
  assert.equal(missingCatalog.cart[0].price, 9);

  const unavailableCatalog = h.refreshCartTargetSkuPrices(cart, {
    cadastro_skus: { por_chave: { only: { sku: 'SVM-CASK-01', preco: 99, ativo: false, disponivel: true } } }
  });
  assert.equal(unavailableCatalog.changed.length, 0);
  assert.equal(unavailableCatalog.cart[0].price, 9);
});

test('validação bloqueia envio quando preço-alvo estiver desatualizado ou ausente', () => {
  const h = loadHelpers();
  const cart = [{ sku: 'TAC-TRD-001', price: 20, quantity: 1 }];
  const data = {
    cadastro_skus: { por_chave: { t1: { sku: 'TAC-TRD-001', preco: 22, ativo: true, disponivel: true } } }
  };
  const bad = h.validateCartTargetSkuPrices(cart, data);
  assert.equal(bad.ok, false);
  assert.equal(JSON.stringify(bad.mismatched), JSON.stringify(['TAC-TRD-001']));
  const message = h.buildCartTargetPriceValidationError(bad);
  assert.match(message, /preço desatualizado/i);

  const good = h.validateCartTargetSkuPrices([{ sku: 'TAC-TRD-001', price: 22, quantity: 1 }], data);
  assert.equal(good.ok, true);
});

test('aviso visível lista SKUs atualizados para o cliente', () => {
  const h = loadHelpers();
  const message = h.cartPriceSyncNoticeMessage([
    { sku: 'SVM-CASK-01', from: 8, to: 9 },
    { sku: 'SVM-COPO-02', from: 10, to: 12 }
  ]);
  assert.match(message, /SVM-CASK-01/);
  assert.match(message, /SVM-COPO-02/);
});

test('submit bloqueia WhatsApp sem validação de preços dos SKUs-alvo', () => {
  assert.match(source, /const validationNow = validateCartTargetSkuPrices\(state\.cart, state\.data\);/);
  assert.match(source, /if \(!validationNow\.ok\) \{/);
  assert.match(source, /ensureCartTargetPricesValidated\(\)\.then\(\(validation\) => \{/);
  assert.match(source, /if \(validation\.ok\) \{[\s\S]*toque em enviar novamente/i);
  assert.match(source, /🧾 \*TOTAL A PAGAR: \$\{money\(total\(\)\)\}\*/);
});
