'use strict';
// Verifica que los datos de demostración extra respeten TODAS las reglas del core y del mercado.
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/app');
const { sembrar } = require('../src/db/seed');
const { crearCliente } = require('./helpers');
const R = require('../src/core/reglas');
const M = require('../src/core/mercado');

async function appCompleta() {
  const app = buildApp({ dbPath: ':memory:', sessionSecret: 'x'.repeat(40) });
  assert.equal(sembrar(app.db), true);
  await app.ready();
  return app;
}
const n = (app, sql) => app.db.prepare(sql).get().n;

test('seed completo: cantidades de datos de demostración', async (t) => {
  const app = await appCompleta(); t.after(() => app.close());
  assert.equal(n(app, "SELECT COUNT(*) n FROM usuarios WHERE rol = 'PRODUCTOR'"), 6);
  assert.equal(n(app, "SELECT COUNT(*) n FROM usuarios WHERE rol = 'COMPRADOR'"), 6);
  assert.equal(n(app, 'SELECT COUNT(*) n FROM lotes'), 21);
  assert.equal(n(app, 'SELECT COUNT(*) n FROM parcelas'), 11);
  assert.equal(n(app, 'SELECT COUNT(*) n FROM cultivos'), 12);
  assert.equal(n(app, 'SELECT COUNT(*) n FROM insumos'), 13);
  assert.equal(n(app, 'SELECT COUNT(*) n FROM ofertas'), 19);
  assert.ok(n(app, 'SELECT COUNT(*) n FROM ventas') > 25);
  assert.ok(n(app, 'SELECT COUNT(*) n FROM reservas') > 15);
});

test('seed completo: es idempotente (no duplica si ya hay datos)', async (t) => {
  const app = await appCompleta(); t.after(() => app.close());
  const antes = n(app, 'SELECT COUNT(*) n FROM lotes');
  assert.equal(sembrar(app.db), false);
  assert.equal(n(app, 'SELECT COUNT(*) n FROM lotes'), antes);
});

test('seed completo: cada lote cosechado se cosechó después de su carencia y su certificado verifica', async (t) => {
  const app = await appCompleta(); t.after(() => app.close());
  const cosechados = app.db.prepare("SELECT l.id, l.codigo, l.fecha_siembra, c.fecha AS cosecha FROM lotes l JOIN cosechas c ON c.lote_id = l.id").all();
  assert.equal(cosechados.length, app.db.prepare("SELECT COUNT(*) n FROM lotes WHERE estado = 'COSECHADO'").get().n);
  for (const l of cosechados) {
    assert.ok(l.cosecha >= R.fechaLiberacion(app.db, l.id).fecha, `${l.codigo} cosechado dentro de la carencia`);
    assert.ok(l.cosecha > l.fecha_siembra, `${l.codigo} cosechado antes de sembrar`);
    const cert = app.db.prepare('SELECT * FROM certificados WHERE lote_id = ?').get(l.id);
    assert.ok(cert, `${l.codigo} sin certificado`);
    assert.equal(R.verificarCertificado(app.db, cert), true, `${l.codigo} no verifica`);
  }
});

test('seed completo: las labores respetan la siembra y no están en el futuro', async (t) => {
  const app = await appCompleta(); t.after(() => app.close());
  const hoy = new Date().toISOString().slice(0, 10);
  const malas = app.db.prepare('SELECT la.id FROM labores la JOIN lotes l ON l.id = la.lote_id WHERE la.fecha < l.fecha_siembra').all();
  assert.equal(malas.length, 0);
  assert.equal(app.db.prepare('SELECT COUNT(*) n FROM labores WHERE fecha > date(?, ?)').get(hoy, '+1 day').n, 0);
});

test('seed completo: ninguna oferta compromete más kg de los que ofrece y nada supera lo cosechado', async (t) => {
  const app = await appCompleta(); t.after(() => app.close());
  for (const o of M.ofertasAbiertas(app.db)) assert.ok(o.disponible >= 0, `${o.lote_codigo} con stock negativo (${o.disponible})`);
  const pasadas = app.db.prepare(`SELECT l.codigo FROM ofertas o JOIN lotes l ON l.id = o.lote_id JOIN cosechas c ON c.lote_id = l.id WHERE o.kg_total > c.cantidad_kg`).all();
  assert.equal(pasadas.length, 0, 'oferta mayor a lo cosechado');
  // las ventas de un lote cosechado ocurren después de la cosecha
  const antes = app.db.prepare(`SELECT v.id FROM ventas v JOIN ofertas o ON o.id = v.oferta_id JOIN cosechas c ON c.lote_id = o.lote_id WHERE date(v.creada_en) < c.fecha AND v.reserva_id IS NULL`).all();
  assert.equal(antes.length, 0, 'venta anterior a la cosecha');
});

test('seed completo: ranking con 6 productores, ordenado y con puntajes entre 0 y 100', async (t) => {
  const app = await appCompleta(); t.after(() => app.close());
  const rank = M.rankingProductores(app.db);
  assert.equal(rank.length, 6);
  assert.deepEqual(rank.map((f) => f.posicion), [1, 2, 3, 4, 5, 6]);
  for (let i = 1; i < rank.length; i++) assert.ok(rank[i - 1].puntaje >= rank[i].puntaje);
  for (const f of rank) assert.ok(f.puntaje >= 0 && f.puntaje <= 100);
  assert.ok(rank.some((f) => f.ventas === 0), 'hay un productor sin ventas (Rosa)');
  assert.ok(rank[0].puntaje > rank[5].puntaje);
});

test('seed completo: las pantallas principales cargan con todos los datos', async (t) => {
  const app = await appCompleta(); t.after(() => app.close());
  const visitante = crearCliente(app);
  for (const u of ['/mercado', '/ranking', '/']) assert.equal((await visitante.get(u)).statusCode, 200, u);
  const entrar = async (correo, pass) => { const c = crearCliente(app); const r = await c.login(correo, pass); await c.get(r.headers.location); return c; };
  const carlos = await entrar('productor3@bitacoraagro.com', 'Productor123*');
  for (const u of ['/productor', '/productor/lotes', '/productor/ventas', '/productor/ventas?tab=compras', '/productor/ventas?tab=reservas', '/productor/reporte']) assert.equal((await carlos.get(u)).statusCode, 200, u);
  const gra = await entrar('comprador3@bitacoraagro.com', 'Comprador123*');
  for (const u of ['/comprador', '/comprador/compras', '/comprador/reservas']) assert.equal((await gra.get(u)).statusCode, 200, u);
  const admin = await entrar('admin@bitacoraagro.com', 'Admin123*');
  for (const u of ['/admin', '/admin/estadisticas', '/admin/mercado', '/admin/mercado?tab=ventas', '/admin/usuarios', '/admin/lotes']) assert.equal((await admin.get(u)).statusCode, 200, u);
});
