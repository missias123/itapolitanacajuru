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

    {
      const page = await browser.newPage();
      let fetchCount = 0;
      await page.setRequestInterception(true);
      page.on('request', async (request) => {
        const url = request.url();
        if (/\/dados\/produtos\.json\?v=/.test(url)) {
          fetchCount += 1;
          const body = fetchCount === 1 ? firstCatalogWithoutTarget : catalogRaw;
          await request.respond({
            status: 200,
            contentType: 'application/json',
            body,
          });
          return;
        }
        await request.continue();
      });

      await page.evaluateOnNewDocument((cart) => {
        localStorage.setItem('itap_retirada_v1', JSON.stringify(cart));
        const RealDate = Date;
        const fixedTime = new RealDate('2026-12-21T12:00:00-03:00').valueOf();
        class FixedDate extends RealDate {
          constructor(...args) {
            super(...(args.length ? args : [fixedTime]));
          }
          static now() {
            return fixedTime;
          }
        }
        Object.defineProperty(window, 'Date', { value: FixedDate, configurable: true });
      }, asyncValidationCart);

      await page.goto(`${base}/retirada.html?audit-submit-flow=1`, { waitUntil: 'networkidle0', timeout: 30000 });
      await page.waitForSelector('#summary-bar', { timeout: 10000 });
      await page.click('#summary-bar');
      await page.waitForSelector('#cart-dialog[open]', { timeout: 10000 });
      await page.waitForSelector('#pickup-form', { timeout: 10000 });
      await page.evaluate(() => {
        window.__openCalls = [];
        window.open = (url) => { window.__openCalls.push(url); return null; };
        if (window.ItapHorarioPedidos) {
          window.ItapHorarioPedidos.estaAberto = () => true;
        }
      });

      await page.type('#client-name', 'Cliente Teste');
      await page.type('#client-phone', '999999999');
      const minDate = await page.$eval('#pickup-date', (el) => el.min);
      await page.$eval('#pickup-date', (el, value) => {
        el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, minDate);
      await page.$eval('#pickup-time', (el) => {
        el.value = '14:00';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await page.$eval('#confirm-payment', (button) => button.click());
      await page.$eval('#continue-notes', (button) => button.click());
      await page.$eval('#accept-rules', (checkbox) => {
        checkbox.checked = true;
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
      });

      await page.$eval('#pickup-form', (form) => {
        form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
      });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      console.log('DEBUG_SUBMIT', await page.evaluate(() => ({
        submitEvents: window.__submitEvents,
        openCalls: window.__openCalls?.length,
        error: document.getElementById('form-error')?.textContent,
        ready: document.getElementById('final-submit')?.disabled
      })));
      const openAfterFirst = await page.evaluate(() => window.__openCalls.length);
      assert.equal(openAfterFirst, 0);
      const interimMessage = await page.$eval('#form-error', (el) => el.textContent.trim());
      assert.match(interimMessage, /enviar novamente/i);

      await page.waitForFunction(() => /Preços atualizados e confirmados/.test(document.getElementById('form-error')?.textContent || ''), { timeout: 15000 });

      await page.$eval('#final-submit', (btn) => { btn.click(); btn.click(); });
      await new Promise((resolve) => setTimeout(resolve, 150));
      const openAfterSecond = await page.evaluate(() => window.__openCalls.length);
      assert.equal(openAfterSecond, 1);
      await page.close();
    }
  });

  test.after(async () => {
    await browser.close();
    server.kill('SIGTERM');
  });
}
