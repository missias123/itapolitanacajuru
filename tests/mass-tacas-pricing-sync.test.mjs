import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const catalog = JSON.parse(fs.readFileSync(new URL('dados/produtos.json', root), 'utf8'));
const faq = JSON.parse(fs.readFileSync(new URL('dados/faq_cardapio.json', root), 'utf8'));
const bot = fs.readFileSync(new URL('scripts/ita-bot-engine.js', root), 'utf8');
const index = fs.readFileSync(new URL('index.html', root), 'utf8');
const schema = JSON.parse(fs.readFileSync(new URL('schema-markup-expanded.json', root), 'utf8'));

const expected = {
  'sorvetes.casquinha.1_bola': 9,
  'sorvetes.casquinha.2_bolas': 12,
  'sorvetes.casquinha.3_bolas': 14,
  'sorvetes.copo.1_bola': 9,
  'sorvetes.copo.2_bolas': 12,
  'sorvetes.copo.3_bolas': 14,
  'sorvetes.copo_recheado.1_bola': 12,
  'sorvetes.copo_recheado.2_bolas': 14,
  'sorvetes.copo_recheado.3_bolas': 16,
  'sorvetes.cascão.1_bola': 12,
  'sorvetes.cascão.2_bolas': 18,
  'sorvetes.cestinha.1_bola': 14,
  'sorvetes.cestinha.2_bolas': 20,
  'sorvetes.cestinha.3_bolas': 24,
  'tacas.tradicionais.1': 22,
  'tacas.tradicionais.2': 25,
  'tacas.tradicionais.3': 28,
  'tacas.tradicionais.4': 25,
  'tacas.tradicionais.5': 30,
  'tacas.tradicionais.6': 25,
  'tacas.tradicionais.7': 30,
  'tacas.tradicionais.8': 50
};

test('cadastro_skus e tabelas públicas preservam os 22 preços oficiais', () => {
  const master = catalog.cadastro_skus?.por_chave || {};
  for (const [key, price] of Object.entries(expected)) {
    assert.equal(master[key]?.preco, price, key);
  }
  assert.deepEqual(catalog.sorvetes.preços.casquinha, { '1 Bola': 9, '2 Bolas': 12, '3 Bolas': 14 });
  assert.deepEqual(catalog.sorvetes.preços.copo, { '1 Bola': 9, '2 Bolas': 12, '3 Bolas': 14 });
  assert.deepEqual(catalog.sorvetes.preços.copo_recheado, { '1 Bola': 12, '2 Bolas': 14, '3 Bolas': 16 });
  assert.deepEqual(catalog.sorvetes.preços.cascão, { '1 Bola': 12, '2 Bolas': 18 });
  assert.deepEqual(catalog.sorvetes.preços.cestinha, { '1 Bola': 14, '2 Bolas': 20, '3 Bolas': 24 });
  assert.equal(catalog.sorvetes.preços.cascão['3 Bolas'], undefined, 'Cascão não pode ter 3 bolas');
  assert.deepEqual(catalog.tacas.tradicionais, {
    Colegial: 22,
    Sundae: 25,
    'Banana Split': 28,
    'Universitário': 25,
    'Morango Split': 30,
    'Vaca Preta': 25,
    'Sundae com Nutela': 30,
    'Ula-Ula': 50
  });
});

test('espelhos ativos textuais estão sincronizados com o catálogo mestre', () => {
  const sorvetesFaq = faq.perguntas.find((item) => item.tags.includes('casquinha'))?.resposta || '';
  const tacasFaq = faq.perguntas.find((item) => item.tags.includes('taça'))?.resposta || '';
  assert.match(sorvetesFaq, /Casquinha — 1 bola R\$9 .* 2 bolas R\$12 .* 3 bolas R\$14/i);
  assert.match(sorvetesFaq, /Copo Recheado — 1 bola R\$12 .* 2 bolas R\$14 .* 3 bolas R\$16/i);
  assert.match(sorvetesFaq, /Cascão — 1 bola R\$12 .* 2 bolas R\$18/i);
  assert.match(sorvetesFaq, /Cestinha — 1 bola R\$14 .* 2 bolas R\$20 .* 3 bolas R\$24/i);
  assert.match(tacasFaq, /Colegial R\$22, Sundae R\$25, Banana Split R\$28, Universitário R\$25, Morango Split R\$30, Vaca Preta R\$25, Sundae com Nutela R\$30, Ula-Ula R\$50/i);
  assert.ok(bot.includes('_resumoPrecosRapido('));
  const window = {};
  vm.runInNewContext(bot, { window, console }, { filename: 'scripts/ita-bot-engine.js' });
  const engine = window.ItaBotEngine.createEngine();
  engine.loadData(catalog, null);
  const sundae = engine.getResponse('sundae').answer;
  const taca = engine.getResponse('taça').answer;
  assert.match(sundae, /Sundae R\$ 25,00 e Sundae com Nutela R\$ 30,00\./);
  assert.match(taca, /Colegial R\$ 22/);
  assert.match(taca, /Sundae R\$ 25/);
  assert.match(taca, /Banana Split R\$ 28/);
  assert.match(taca, /Ula-Ula R\$ 50/);
  assert.ok(index.includes('Taças tradicionais e sujas! Destaques: Sundae com Nutela R$30'));
  assert.ok(!index.includes('Sundae (Sandei)'));
});

test('schema mantém menor preço do sorvete de massa em 9.00', () => {
  const massSchema = schema.schemas.find((item) => item.name === 'Sorvetes de Massa Itapolitana');
  const aggregate = schema.schemas.find((item) => item['@type'] === 'AggregateOffer');
  assert.equal(massSchema?.offers?.price, '9.00');
  const sorveteOffer = aggregate?.offers?.find((item) => item.name === 'Sorvete Sorvete Itapolitana');
  assert.equal(sorveteOffer?.price, '9.00');
});
