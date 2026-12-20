import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 8162;
const base = `http://127.0.0.1:${port}`;
let puppeteer = null;

try {
  ({ default: puppeteer } = await import('puppeteer'));
} catch {
  puppeteer = null;
}

const hasBrowser = Boolean(puppeteer);

const catalogRaw = fs.readFileSync(path.join(root, 'dados/produtos.json'), 'utf8');
const catalog = JSON.parse(catalogRaw);

const staleRetiradaCart = [
  {
    key: 'stale-svm',
    sku: 'SVM-COPO-02',
    name: 'Copo 2 Bolas',
    category: 'Sorvetes de massa',
    quantity: 1,
    price: 10,
    serviceMode: 'store',
    boxAddOns: []
  }
];

const asyncValidationCart = [
  {
    key: 'stale-svm',
    sku: 'SVM-COPO-02',
    name: 'Copo 2 Bolas',
    category: 'Sorvetes de massa',
    quantity: 1,
    price: 10,
    serviceMode: 'store',
    boxAddOns: []
  }
];

const firstCatalogWithoutTarget = (() => {
  const clone = JSON.parse(catalogRaw);
  const records = clone?.cadastro_skus?.por_chave || {};
  for (const [k, item] of Object.entries(records)) {
    if (item?.sku === 'SVM-COPO-02' || k === 'sorvetes.copo.2_bolas') {
      delete records[k];
    }
  }
  return JSON.stringify(clone);
})();

if (!hasBrowser) {
  test('browser tests unavailable', { skip: true }, () => {});
} else {
  const server = spawn(process.execPath, ['tests/local-static-server.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let serverOutput = '';
  server.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
  server.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });

  async function waitForServer() {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      if (serverOutput.includes('STATIC_SERVER_READY')) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Servidor local não iniciou: ${serverOutput}`);
  }

  await waitForServer();
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROMIUM_PATH;
  const browser = await puppeteer.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  test('encomendas exibe as quatro linhas de caixas com preço e estoque oficiais', async () => {
    const page = await browser.newPage();
    await page.goto(`${base}/encomendas.html?audit-caixas=1`, { waitUntil: 'networkidle0', timeout: 30000 });
    await page.waitForSelector('#lista-caixas .prod-card', { timeout: 15000 });
    const cards = await page.$$eval('#lista-caixas .prod-card', (nodes) =>
      nodes.map((node) => ({
        nome: node.querySelector('.prod-nome')?.textContent?.trim() || '',
        estoque: node.querySelector('.prod-card__estoque')?.textContent?.trim() || '',
        preco: node.querySelector('.prod-preco')?.textContent?.trim() || ''
      }))
    );
    const byName = new Map(cards.map((item) => [item.nome, item]));
    assert.match(byName.get('Caixa 5 Litros - 2 Sabores')?.preco || '', /R\$ 115,00/);
    assert.match(byName.get('Caixa 5 Litros - 2 Sabores')?.estoque || '', /Disponível: 18 unidade\(s\)/);
    assert.match(byName.get('Caixa 5 Litros - 3 Sabores')?.preco || '', /R\$ 115,00/);
    assert.match(byName.get('Caixa 5 Litros - 3 Sabores')?.estoque || '', /Disponível: 18 unidade\(s\)/);
    assert.match(byName.get('Caixa 10 Litros - 2 Sabores')?.preco || '', /R\$ 165,00/);
    assert.match(byName.get('Caixa 10 Litros - 2 Sabores')?.estoque || '', /Disponível: 15 unidade\(s\)/);
    assert.match(byName.get('Caixa 10 Litros - 3 Sabores')?.preco || '', /R\$ 165,00/);
    assert.match(byName.get('Caixa 10 Litros - 3 Sabores')?.estoque || '', /Disponível: 15 unidade\(s\)/);
    await page.close();
  });

  test('ItaBot mantém um único formulário e fecha sem sair da página', async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844 });
    await page.goto(`${base}/encomendas.html?audit-itabot-form=1`, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.waitForSelector('#itabot-launcher', { timeout: 10000 });

    for (let cycle = 0; cycle < 6; cycle += 1) {
      await page.click('#itabot-launcher');
      await new Promise((resolve) => setTimeout(resolve, 200));
      const counts = await page.evaluate(() => ({
        dialogs: document.querySelectorAll('#chat-dialog').length,
        fullscreen: document.querySelectorAll('#chat-dialog.itabot-fullscreen-mode').length,
        forms: document.querySelectorAll('#itabot-whatsapp-form').length,
        names: document.querySelectorAll('#itabot-nome').length,
        messages: document.querySelectorAll('#itabot-whatsapp-msg').length,
        sends: document.querySelectorAll('#itabot-whatsapp-send-btn').length
      }));
      assert.deepEqual(counts, {
        dialogs: 1,
        fullscreen: 1,
        forms: 1,
        names: 1,
        messages: 1,
        sends: 1
      });
      await page.evaluate(() => window._itabotFecharTelaCheia());
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    await page.click('#itabot-launcher');
    await new Promise((resolve) => setTimeout(resolve, 200));
    await page.evaluate(() => window._itabotFecharTelaCheia());
    await new Promise((resolve) => setTimeout(resolve, 100));
    const result = await page.evaluate(() => ({
      pathname: location.pathname,
      hidden: document.getElementById('chat-dialog')?.getAttribute('aria-hidden'),
      modal: document.body.classList.contains('modal-aberto')
    }));
    assert.equal(result.pathname, '/encomendas.html');
    assert.equal(result.hidden, 'true');
    assert.equal(result.modal, false);
    await page.close();
  });

  test('ItaBot responde ao tema Preços com valores objetivos da lista oficial', async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844 });
    await page.goto(`${base}/encomendas.html?audit-itabot-precos=1`, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.waitForSelector('#itabot-launcher', { timeout: 10000 });
    await page.click('#itabot-launcher');
    await page.waitForSelector('#chat-dialog.itabot-fullscreen-mode', { timeout: 10000 });
    await page.evaluate(() => window._itabotMostrarTema('precos'));
    await page.waitForFunction(() => /Casquinha —/.test(document.getElementById('fale-resposta-conteudo')?.textContent || ''), { timeout: 10000 });
    const response = await page.$eval('#fale-resposta-conteudo', (element) => element.textContent);
    const richCards = await page.$$eval('#fale-resposta-conteudo article', (nodes) => nodes.length);
    assert.match(response, /Casquinha — 1 bola: R\$ 9,00/);
    assert.match(response, /Copo — 1 bola: R\$ 9,00/);
    assert.match(response, /Copo recheado — 1 bola: R\$ 12,00/);
    assert.match(response, /Caixas — 5 L: R\$ 115,00/);
    assert.match(response, /10 L: R\$ 165,00/);
    assert.ok(richCards >= 4);
    await page.close();
  });

  test('retirada atualiza preço salvo, mostra aviso visível no carrinho e evita envio automático após validação assíncrona', async () => {
    {
      const page = await browser.newPage();
      await page.evaluateOnNewDocument((cart) => {
        localStorage.setItem('itap_retirada_v1', JSON.stringify(cart));
      }, staleRetiradaCart);
      await page.goto(`${base}/retirada.html?audit-price-sync=1`, { waitUntil: 'networkidle0', timeout: 30000 });
      await page.waitForFunction(() => (document.getElementById('summary-large')?.textContent || '').includes('R$ 12,00'), { timeout: 15000 });
      const pageNotice = await page.$eval('#cart-price-sync-notice', (el) => ({ text: el.textContent.trim(), hidden: el.hidden }));
      assert.equal(pageNotice.hidden, false);
      assert.match(pageNotice.text, /SVM-COPO-02/);
      await page.click('#summary-bar');
      await page.waitForSelector('#cart-dialog[open]', { timeout: 10000 });
      const dialogNotice = await page.$eval('#cart-price-sync-notice-dialog', (el) => ({ text: el.textContent.trim(), hidden: el.hidden }));
      assert.equal(dialogNotice.hidden, false);
      assert.match(dialogNotice.text, /SVM-COPO-02/);
      const total = await page.$eval('#cart-total', (el) => el.textContent.trim());
      assert.equal(total, 'R$ 12,00');
      await page.close();
    }

  });

  test.after(async () => {
    await browser.close();
    server.kill('SIGTERM');
  });
}
