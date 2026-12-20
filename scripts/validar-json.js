const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { TextDecoder } = require('node:util');

const root = path.resolve(__dirname, '..');
// Este relatório antigo contém apenas "undefined" e não é carregado pelo site.
const historicalInvalid = new Set([
  'alteracoes/2026-08-21-cardapio-acai-link/resultado-teste-reversao-sabores-diretos.json',
]);
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.json'], { cwd: root })
  .toString('utf8').split('\0').filter(Boolean);
const decoder = new TextDecoder('utf-8', { fatal: true });
let errors = 0;
let historicalWarnings = 0;

for (const file of files) {
  try {
    const contents = decoder.decode(fs.readFileSync(path.join(root, file)));
    if (historicalInvalid.has(file) && contents === 'undefined\n') {
      historicalWarnings += 1;
      console.warn(`Artefato histórico inválido (não utilizado pelo site): ${file}: token undefined`);
      continue;
    }
    JSON.parse(contents);
  } catch (error) {
    errors += 1;
    console.error(`Falha ao ler ou validar JSON e UTF-8: ${file} (${error.name})`);
  }
}

console.log(`JSON verificados: ${files.length}; erros: ${errors}; avisos históricos: ${historicalWarnings}`);
process.exitCode = errors ? 1 : 0;
