import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const indexSource = fs.readFileSync(new URL('index.html', root), 'utf8');
const engineSource = fs.readFileSync(new URL('scripts/ita-bot-engine.js', root), 'utf8');

function extractRange(source, start, end) {
  const i = source.indexOf(start);
  const j = source.indexOf(end, i);
  assert.notEqual(i, -1, `início não encontrado: ${start}`);
  assert.notEqual(j, -1, `fim não encontrado: ${end}`);
  return source.slice(i, j);
}

test('index calcula mínimo por SKU ativo independentemente da ordem', () => {
  const snippet = extractRange(indexSource, 'function listarRegistrosSku(prefixo){', 'function obterSkuProduto(chave){');
  const context = {
    produtos: {
      cadastro_skus: {
        por_chave: {
          'sorvetes.casquinha.3_bolas': { preco: 14, ativo: true, disponivel: true, tamanho: '3 Bolas' },
          'sorvetes.casquinha.1_bola': { preco: 9, ativo: true, disponivel: true, tamanho: '1 Bola' },
          'sorvetes.casquinha.2_bolas': { preco: 12, ativo: true, disponivel: true, tamanho: '2 Bolas' }
        }
      }
    }
  };
  vm.runInNewContext(`${snippet}\nthis.pick=menorPrecoSkuAtivo;`, context);
  assert.equal(context.pick('sorvetes.casquinha.').preco, 9);
  context.produtos.cadastro_skus.por_chave['sorvetes.casquinha.1_bola'].ativo = false;
  assert.equal(context.pick('sorvetes.casquinha.').preco, 12);
  context.produtos.cadastro_skus.por_chave['sorvetes.casquinha.2_bolas'].disponivel = false;
  assert.equal(context.pick('sorvetes.casquinha.').preco, 14);
});

test('ita bot responde preço com mínimo de SKU ativo e evita fallback desatualizável', () => {
  const window = {};
  vm.runInNewContext(engineSource, { window, console }, { filename: 'scripts/ita-bot-engine.js' });
  const engine = window.ItaBotEngine.createEngine();
  const mock = {
    cadastro_skus: {
      por_chave: {
        'sorvetes.casquinha.2_bolas': { preco: 12, ativo: true, disponivel: true },
        'sorvetes.casquinha.1_bola': { preco: 9, ativo: true, disponivel: true },
        'milkshake.tradicional.300ml': { preco: 18, ativo: true, disponivel: true }
      }
    },
    picoles: {
      frutas_agua: { preco_varejo: 4 }
    },
    acai: {
      categorias: [
        { produtos: [{ preco: 17 }, { preco: 15 }] }
      ]
    }
  };
  engine.loadData(mock, null);
  let answer = engine.getResponse('preço').answer;
  assert.match(answer, /Sorvetes a partir de R\$ 9,00/);
  assert.match(answer, /Açaí a partir de R\$ 15,00/);
  mock.cadastro_skus.por_chave['sorvetes.casquinha.1_bola'].ativo = false;
  engine.loadData(mock, null);
  answer = engine.getResponse('preço').answer;
  assert.match(answer, /Sorvetes a partir de R\$ 12,00/);

  const emptyEngine = window.ItaBotEngine.createEngine();
  emptyEngine.loadData({}, null);
  const fallback = emptyEngine.getResponse('preço').answer;
  assert.match(fallback, /Consulte o cardápio completo/i);
});

test('resumo com catálogo real inclui açaí e picolé usando estrutura oficial', () => {
  const window = {};
  vm.runInNewContext(engineSource, { window, console }, { filename: 'scripts/ita-bot-engine.js' });
  const engine = window.ItaBotEngine.createEngine();
  const produtos = JSON.parse(fs.readFileSync(new URL('../dados/produtos.json', import.meta.url), 'utf8'));
  engine.loadData(produtos, null);
  const answer = engine.getResponse('quanto').answer;
  assert.match(answer, /Açaí a partir de R\$ \d+,\d{2}/);
  assert.match(answer, /Picolés a partir de R\$ \d+,\d{2}/);
});

test('sorvetes usa texto "a partir de" sem rotular quantidade incorreta', () => {
  const window = {};
  vm.runInNewContext(engineSource, { window, console }, { filename: 'scripts/ita-bot-engine.js' });
  const engine = window.ItaBotEngine.createEngine();
  const produtos = JSON.parse(fs.readFileSync(new URL('../dados/produtos.json', import.meta.url), 'utf8'));
  engine.loadData(produtos, null);
  engine.getResponse('cardápio');
  const answer = engine.getResponse('sorvetes de massa').answer;
  assert.match(answer, /A partir de:/);
  assert.doesNotMatch(answer, /1 bola:/i);
});

test('sundae/taça usam preço dinâmico do cadastro mestre e não são sobrescritos por FAQ', () => {
  const window = {};
  vm.runInNewContext(engineSource, { window, console }, { filename: 'scripts/ita-bot-engine.js' });
  const engine = window.ItaBotEngine.createEngine();
  const mock = {
    tacas: { tradicionais: { Colegial: 22, Sundae: 25, 'Banana Split': 28, 'Universitário': 25, 'Morango Split': 30, 'Vaca Preta': 25, 'Sundae com Nutela': 30, 'Ula-Ula': 50 } },
    cadastro_skus: {
      por_chave: {
        a: { sku: 'TAC-TRD-002', preco: 27, ativo: true, disponivel: true },
        b: { sku: 'TAC-TRD-007', preco: 33, ativo: true, disponivel: true },
        c: { sku: 'TAC-TRD-001', preco: 24, ativo: true, disponivel: true },
        d: { sku: 'TAC-TRD-003', preco: 31, ativo: true, disponivel: true },
        e: { sku: 'TAC-TRD-008', preco: 55, ativo: true, disponivel: true },
        'tacas.tradicionais.1': { preco: 24, ativo: true, disponivel: true },
        'tacas.tradicionais.2': { preco: 27, ativo: true, disponivel: true },
        'tacas.tradicionais.3': { preco: 31, ativo: true, disponivel: true },
        'tacas.tradicionais.4': { preco: 26, ativo: true, disponivel: true },
        'tacas.tradicionais.5': { preco: 34, ativo: true, disponivel: true },
        'tacas.tradicionais.6': { preco: 27, ativo: true, disponivel: true },
        'tacas.tradicionais.7': { preco: 33, ativo: true, disponivel: true },
        'tacas.tradicionais.8': { preco: 55, ativo: true, disponivel: true }
      }
    }
  };
  engine.loadData(mock, null);
  engine.mergeRespostas('sundae', 'Sundae R$ 1,00');
  engine.mergeRespostas('taça', 'Taças R$ 1,00');
  const sundae = engine.getResponse('sundae').answer;
  const taca = engine.getResponse('taça').answer;
  assert.match(sundae, /Sundae R\$ 27,00/);
  assert.match(sundae, /Sundae com Nutela R\$ 33,00/);
  assert.match(taca, /Colegial R\$ 24/);
  assert.match(taca, /Sundae R\$ 27/);
  assert.match(taca, /Banana Split R\$ 31/);
  assert.match(taca, /Ula-Ula R\$ 55/);
  assert.doesNotMatch(sundae, /R\$ 1,00/);
});
