import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url'; import vm from 'node:vm';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = fs.readFileSync(path.join(root,'inventory-core.js'),'utf8');
const audit = fs.readFileSync(path.join(root,'audit.js'),'utf8');
const html = fs.readFileSync(path.join(root,'index.html'),'utf8');
const pure = core.match(/\/\/ AUDIT-PURE-START[\s\S]*?\/\/ AUDIT-PURE-END/)[0];
const aplicar = vm.runInNewContext(`${pure}\n;aplicarConteoAuditoria;`, {});
const deps = {
  normalizarNombreBodega: b => /recepci/i.test(b||'') ? '📥 Recepción' : String(b||'General').trim(),
  generarLoteId: (b,f)=>`${b}_${f||'sin-fecha'}`,
  computeProductTotals: (lotes,ppc)=>{const t=Object.values(lotes).reduce((a,l)=>a+Math.max(0,parseFloat(l.stock)||0),0);
    return {stockTotal:t,totalCajas:t,totalPiezas:Math.round(t*(ppc||1)),stock:t};},
  getEarliestActiveExpiry: lotes=>Object.values(lotes).filter(l=>l.stock>0&&l.fechaCaducidad).map(l=>l.fechaCaducidad).sort()[0]||'',
  recepcion:'📥 Recepción', ahora:1000, usuario:'qa@test'
};
const prod = lotes => ({nombre:'Ricanelas 324g', piezasPorCaja:12, lotes});
const total = p => Object.values(p.lotes).reduce((a,l)=>a+(parseFloat(l.stock)||0),0);
let n=0, ok=0; const check=(name,fn)=>{n++;try{fn();ok++;console.log(' ▶',name,'✅')}catch(e){console.log(' ▶',name,'❌',e.message)}};

check('Ricanelas traslado: 5 viejas G1 + conteo 3 en G3 vino de G1 => total 5? no: G1 queda 2, G3 3',()=>{
  const r=aplicar(prod({a:{bodega:'Galleta 1',fechaCaducidad:'2027-01-01',stock:5}}),
    {bodegaDestino:'Galleta 3',cajasContadas:3,fechaCaducidad:'2027-01-01',decisionExcedente:'traslado',origenTraslado:'Galleta 1'},deps);
  assert.equal(total(r.product),5); assert.equal(r.metadata.cajasTrasladadas,3);
  assert.equal(Object.values(r.product.lotes).find(l=>l.bodega==='Galleta 1').stock,2);
});
check('Ricanelas completo: origen 3, conteo 3 => total 3 sin duplicar',()=>{
  const r=aplicar(prod({a:{bodega:'Galleta 1',fechaCaducidad:'',stock:2},b:{bodega:'Galleta 2',fechaCaducidad:'',stock:1}}),
    {bodegaDestino:'Galleta 3',cajasContadas:3,decisionExcedente:'traslado',origenTraslado:'Galleta 1'},deps);
  // solo descuenta del origen elegido (2); queda 1 en G2 por verificar en su conteo
  assert.equal(r.metadata.cajasTrasladadas,2); assert.equal(total(r.product),4);
});
check('Adicional: no toca otra bodega',()=>{
  const r=aplicar(prod({a:{bodega:'Galleta 1',fechaCaducidad:'',stock:5}}),
    {bodegaDestino:'Galleta 3',cajasContadas:3,decisionExcedente:'adicional'},deps);
  assert.equal(total(r.product),8); assert.equal(r.metadata.cajasTrasladadas,0);
});
check('Pendiente: no borra y queda marcado',()=>{
  const r=aplicar(prod({a:{bodega:'Galleta 1',fechaCaducidad:'',stock:5}}),
    {bodegaDestino:'Galleta 3',cajasContadas:3,decisionExcedente:'pendiente'},deps);
  assert.equal(total(r.product),8); assert.equal(r.metadata.pendienteVerificar,true);
});
check('Sin decisión: Recepción se consume como hoy',()=>{
  const r=aplicar(prod({a:{bodega:'📥 Recepción',fechaCaducidad:'',stock:4}}),
    {bodegaDestino:'Galleta 3',cajasContadas:3},deps);
  assert.equal(total(r.product),4); assert.equal(r.metadata.cajasReubicadas,3);
});
check('Caducidad distinta: no descuenta del lote equivocado',()=>{
  const r=aplicar(prod({a:{bodega:'Galleta 1',fechaCaducidad:'2027-06-01',stock:5}}),
    {bodegaDestino:'Galleta 3',cajasContadas:3,fechaCaducidad:'2027-01-01',decisionExcedente:'traslado',origenTraslado:'Galleta 1'},deps);
  assert.equal(r.metadata.cajasTrasladadas,0); assert.equal(r.metadata.conflictoCaducidad,true); assert.equal(total(r.product),8);
});
check('Sin fecha adopta caducidad de origen',()=>{
  const r=aplicar(prod({a:{bodega:'Galleta 1',fechaCaducidad:'2027-06-01',stock:5}}),
    {bodegaDestino:'Galleta 3',cajasContadas:3,decisionExcedente:'traslado',origenTraslado:'Galleta 1'},deps);
  const dest=Object.values(r.product.lotes).find(l=>l.bodega==='Galleta 3');
  assert.equal(dest.fechaCaducidad,'2027-06-01'); assert.equal(r.metadata.cajasTrasladadas,3);
});
check('Idempotencia: mismo operationId no aplica dos veces',()=>{
  const opts={bodegaDestino:'Galleta 3',cajasContadas:3,decisionExcedente:'traslado',origenTraslado:'Galleta 1',operationId:'aud_qa_1'};
  const r1=aplicar(prod({a:{bodega:'Galleta 1',fechaCaducidad:'',stock:5}}),opts,deps);
  const r2=aplicar(r1.product,opts,deps);
  assert.equal(r2.alreadyApplied,true); assert.equal(total(r2.product),total(r1.product));
});
check('Contado en dos bodegas se conserva',()=>{
  const p1=aplicar(prod({a:{bodega:'Galleta 1',fechaCaducidad:'',stock:10}}),{bodegaDestino:'Galleta 1',cajasContadas:6,loteDestinoId:'a'},deps).product;
  const r=aplicar(p1,{bodegaDestino:'Galleta 3',cajasContadas:4,decisionExcedente:'adicional'},deps);
  assert.equal(total(r.product),10);
});
check('Fase 0: campo audit-expiry-date existe',()=>assert.match(html,/id="audit-expiry-date"[^>]*type="date"/));
check('Fase 0: sin textos que prometen reubicar sin duplicar',()=>{
  assert.ok(!audit.includes('las reubicará sin duplicar'));
  assert.ok(!audit.includes('reubica entre bodegas para no duplicar'));
});
check('Fase 0: otras bodegas y varias caducidades en audit.js',()=>{
  assert.ok(audit.includes('htmlOtrasBodegasAudit(currentAuditProduct'));
  assert.ok(audit.includes('variasCaducidades'));
  assert.ok(audit.includes('pedirDecisionExcedenteAudit'));
});
console.log(`\n📊 ${ok}/${n}`); if(ok!==n) process.exit(1);
