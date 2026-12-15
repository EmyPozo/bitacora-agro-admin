'use strict';
// Pruebas del reporte de desecho por parcela
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearApp, crearCliente } = require('./helpers');
const { parcelasConDesecho } = require('../src/controllers/desecho');

async function entrar(app, correo, clave) {
  const c = crearCliente(app);
  const r = await c.login(correo, clave);
  await c.get(r.headers.location);
  return c;
}

test('cada parcela del seed tiene su porcentaje de desecho', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const parcelas = app.db.prepare('SELECT porcentaje_desecho AS p FROM parcelas').all();
  assert.equal(parcelas.length, 3);
  for (const x of parcelas) assert.ok(x.p > 0 && x.p <= 100);
});

test('kg de desecho = kg cosechados x porcentaje / 100', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  app.db.prepare("UPDATE parcelas SET porcentaje_desecho = 10 WHERE nombre = 'La Esperanza'").run();
  app.db.prepare("UPDATE parcelas SET porcentaje_desecho = 4.5 WHERE nombre = 'San Juan'").run();
  const parcelas = parcelasConDesecho(app.db, null);
  const esperanza = parcelas.find((p) => p.nombre === 'La Esperanza');
  const sanJuan = parcelas.find((p) => p.nombre === 'San Juan');
  const mirador = parcelas.find((p) => p.nombre === 'El Mirador');
  assert.equal(esperanza.kg_cosechados, 1200);   // lote L-0002
  assert.equal(esperanza.kg_desecho, 120);
  assert.equal(sanJuan.kg_cosechados, 1250);     // lotes L-0003 y L-0004
  assert.equal(sanJuan.kg_desecho, 56.25);
  assert.equal(mirador.kg_cosechados, 0);        // todavía no ha cosechado
  assert.equal(mirador.kg_desecho, 0);
});

test('el productor ve solo sus parcelas y el administrador ve todas', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const maria = await entrar(app, 'productor@bitacoraagro.com', 'Productor123*');
  let r = await maria.get('/productor/desecho');
  assert.equal(r.statusCode, 200);
  assert.match(r.body, /El Mirador/);
  assert.doesNotMatch(r.body, /San Juan/);

  const admin = await entrar(app, 'admin@bitacoraagro.com', 'Admin123*');
  r = await admin.get('/admin/desecho');
  assert.equal(r.statusCode, 200);
  assert.match(r.body, /San Juan/);
  assert.match(r.body, /El Mirador/);
});

test('permisos: sin sesión va al login y cada rol solo entra a lo suyo', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  assert.equal((await crearCliente(app).get('/productor/desecho')).statusCode, 302);
  const maria = await entrar(app, 'productor@bitacoraagro.com', 'Productor123*');
  assert.equal((await maria.get('/admin/desecho')).statusCode, 403);
  const comprador = await entrar(app, 'comprador@bitacoraagro.com', 'Comprador123*');
  assert.equal((await comprador.get('/productor/desecho')).statusCode, 403);
});
