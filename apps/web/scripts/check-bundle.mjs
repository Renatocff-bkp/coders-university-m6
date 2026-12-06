// Verifica o bundle inicial depois do `vite build` (spec 003, CA20 e CA28):
// soma o gzip do chunk de entrada e de todos os imports estáticos (o que o
// navegador baixa antes da primeira tela) e falha se passar de 250 KB ou se
// `luxon`/`cronstrue` estiverem nele.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const LIMIT_BYTES = 250 * 1024;
const FORBIDDEN = [
  { name: 'luxon', pattern: /Invalid DateTime/ },
  {
    name: 'cronstrue',
    pattern: /error occurred when generating the expression description/,
  },
];

const dist = join(import.meta.dirname, '..', 'dist');
const manifest = JSON.parse(
  readFileSync(join(dist, '.vite', 'manifest.json'), 'utf8'),
);

const entryKey = Object.keys(manifest).find((key) => manifest[key].isEntry);
if (!entryKey) throw new Error('Entrada não encontrada no manifesto do Vite.');

const files = new Set();
const visit = (key) => {
  const chunk = manifest[key];
  if (!chunk || files.has(chunk.file)) return;
  files.add(chunk.file);
  for (const css of chunk.css ?? []) files.add(css);
  for (const imported of chunk.imports ?? []) visit(imported);
};
visit(entryKey);

let total = 0;
const problems = [];
const rows = [];
for (const file of files) {
  const content = readFileSync(join(dist, file));
  const gzip = gzipSync(content).length;
  total += gzip;
  rows.push(`  ${file.padEnd(48)} ${(gzip / 1024).toFixed(1).padStart(7)} KB`);
  if (file.endsWith('.js')) {
    const text = content.toString('utf8');
    for (const { name, pattern } of FORBIDDEN) {
      if (pattern.test(text))
        problems.push(`${name} está no bundle inicial (${file})`);
    }
  }
}

console.log('Bundle inicial (gzip):');
console.log(rows.join('\n'));
console.log(
  `  ${'total'.padEnd(48)} ${(total / 1024).toFixed(1).padStart(7)} KB (limite ${LIMIT_BYTES / 1024} KB)`,
);

if (total > LIMIT_BYTES) problems.push('bundle inicial acima de 250 KB gzip');
if (problems.length > 0) {
  for (const problem of problems) console.error(`✗ ${problem}`);
  process.exit(1);
}
console.log('✓ bundle inicial dentro do limite, sem luxon/cronstrue');
