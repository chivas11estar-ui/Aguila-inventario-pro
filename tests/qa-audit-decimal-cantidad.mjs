/**
 * ÁGUILA INVENTARIO PRO — PRUEBA QA
 * Archivo: tests/qa-audit-decimal-cantidad.mjs
 *
 * Cobertura:
 * AG-AUDIT-DECIMAL. Cantidad contada en auditoría con decimales:
 *  - parseAuditBoxes('1.5') = 1.5 (media caja)
 *  - parseAuditBoxes('1,5') = 1.5 (coma decimal del teclado en español)
 *  - El campo #audit-boxes acepta decimales (step="any" en index.html)
 *  - El stepper de auditoría avanza de 0.5 en 0.5 (ui.js)
 *
 * La función bajo prueba se extrae tal cual de audit.js y se evalúa
 * aislada en vm, sin DOM, porque es pura.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

let total = 0;
let passed = 0;

function check(name, fn) {
  total++;
  try {
    fn();
    passed++;
    console.log(`  ▶ ${name}... ✅ [PASS]`);
  } catch (error) {
    console.log(`  ▶ ${name}... ❌ [FAIL]\n      Motivo: ${error.message || String(error)}`);
  }
}

console.log('🧪 Iniciando Suite: Cantidad decimal en auditoría (AG-AUDIT-DECIMAL)...\n');

const auditSrc = fs.readFileSync(path.join(rootDir, 'audit.js'), 'utf8');
const fnMatch = auditSrc.match(/function parseAuditBoxes\(raw\) \{[\s\S]*?\n\}/);
assert.ok(fnMatch, 'parseAuditBoxes debe existir en audit.js');
const parseAuditBoxes = vm.runInNewContext(`${fnMatch[0]}; parseAuditBoxes;`, {});

check("1.5 con punto se acepta como 1.5", () => {
  assert.strictEqual(parseAuditBoxes('1.5'), 1.5);
});

check("1,5 con coma (teclado en español) se acepta como 1.5", () => {
  assert.strictEqual(parseAuditBoxes('1,5'), 1.5);
});

check("enteros siguen funcionando (1, 2, 0)", () => {
  assert.strictEqual(parseAuditBoxes('1'), 1);
  assert.strictEqual(parseAuditBoxes('2'), 2);
  assert.strictEqual(parseAuditBoxes('0'), 0);
});

check("medias y cuartos de caja (0.5, 2.5)", () => {
  assert.strictEqual(parseAuditBoxes('0.5'), 0.5);
  assert.strictEqual(parseAuditBoxes('2.5'), 2.5);
});

check("espacios alrededor se ignoran (' 1,5 ')", () => {
  assert.strictEqual(parseAuditBoxes(' 1,5 '), 1.5);
});

check("vacío o texto no es válido (null)", () => {
  assert.strictEqual(parseAuditBoxes(''), null);
  assert.strictEqual(parseAuditBoxes('   '), null);
  assert.strictEqual(parseAuditBoxes('abc'), null);
  assert.strictEqual(parseAuditBoxes(null), null);
  assert.strictEqual(parseAuditBoxes(undefined), null);
});

check("negativos no son válidos (null)", () => {
  assert.strictEqual(parseAuditBoxes('-1'), null);
  assert.strictEqual(parseAuditBoxes('-0.5'), null);
});

check("más de 2 decimales se redondea a 2 (1.555 -> 1.56)", () => {
  assert.strictEqual(parseAuditBoxes('1.555'), 1.56);
});

check("index.html: #audit-boxes tiene step=\"any\" e inputmode=\"decimal\"", () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.match(html, /id="audit-boxes"[^>]*step="any"/);
  assert.match(html, /id="audit-boxes"[^>]*inputmode="decimal"/);
});

check("ui.js: el stepper de auditoría avanza de 0.5 en 0.5", () => {
  const ui = fs.readFileSync(path.join(rootDir, 'ui.js'), 'utf8');
  assert.ok(ui.includes("id === 'audit-boxes' ? 0.5 : 1"), 'falta el paso 0.5 para audit-boxes');
});

console.log(`\n📊 Resultado: ${passed}/${total} pasaron`);
if (passed !== total) {
  console.log('❌ Suite con fallos');
  process.exit(1);
}
console.log('✅ qa-audit-decimal-cantidad: todos los casos pasaron');
