'use strict';
// Pruebas del MERCADO: ofertas, compras, reservas con adelanto y ranking de productores.
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearApp, crearCliente } = require('./helpers');
const { hoyISO, sumarDias } = require('../src/lib/validators');
const R = require('../src/core/reglas');
const M = require('../src/core/mercado');

const hoy = () => hoyISO();
const hace = (d) => sumarDias(hoyISO(), -d);
const lote = (app, codigo) => app.db.prepare('SELECT id FROM lotes WHERE codigo = ?').get(codigo).id;
const oferta = (app, codigo) => app.db.prepare('SELECT id FROM ofertas WHERE lote_id = ?').get(lote(app, codigo)).id;
const usuario = (app, correo) => app.db.prepare('SELECT id FROM usuarios WHERE correo = ?').get(correo).id;
const MARIA = 'productor@bitacoraagro.com'; const LUIS = 'productor2@bitacoraagro.com';
const HACIENDA = 'comprador@bitacoraagro.com'; const MERCADO = 'comprador2@bitacoraagro.com';

async function entrar(app, correo, pass) {
  const c = crearCliente(app);
  const r = await c.login(correo, pass);
  assert.equal(r.statusCode, 302, `login ${correo}`);
  await c.get(r.headers.location);
  return c;
}

test('datos de prueba: ofertas abiertas y kg disponibles (total - compras - reservas vigentes)', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const abiertas = M.ofertasAbiertas(app.db);
  assert.equal(abiertas.length, 5);
  const por = Object.fromEntries(abiertas.map((o) => [o.lote_codigo, o]));
  assert.equal(por['L-0002'].modalidad, 'COMPRA');
  assert.equal(por['L-0002'].disponible, 400);   // 1200 - 300 - 400 - 100 pendiente
  assert.equal(por['L-0001'].modalidad, 'RESERVA');
  assert.equal(por['L-0001'].disponible, 1500);  // 2000 - 500 reservados
  assert.equal(por['L-0004'].disponible, 200);   // 450 - 150 - 100 (reserva cumplida ya es venta)
});

test('publicar oferta: solo lotes propios, certificados si están cosechados, datos válidos', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const maria = usuario(app, MARIA); const luis = usuario(app, LUIS);
  const ok = { precio_kg: '1.20', kg_total: '100', adelanto_pct: '30' };
  // lote nuevo de María, sin oferta
  const parcela = app.db.prepare('SELECT id FROM parcelas WHERE usuario_id = ? LIMIT 1').get(maria).id;
  const cultivo = app.db.prepare('SELECT id FROM cultivos LIMIT 1').get().id;
  const nuevo = app.db.prepare('INSERT INTO lotes (codigo, fecha_siembra, parcela_id, cultivo_id) VALUES (?, ?, ?, ?)').run('L-0099', hace(10), parcela, cultivo).lastInsertRowid;

  assert.deepEqual(M.validarOferta(app.db, maria, nuevo, ok), {});
  assert.ok(M.validarOferta(app.db, luis, nuevo, ok)._general, 'no es su lote');
  assert.ok(M.validarOferta(app.db, maria, lote(app, 'L-0001'), ok)._general, 'ya tiene oferta');
  assert.ok(M.validarOferta(app.db, maria, nuevo, { ...ok, precio_kg: '0' }).precio_kg);
  assert.ok(M.validarOferta(app.db, maria, nuevo, { ...ok, precio_kg: 'abc' }).precio_kg);
  assert.ok(M.validarOferta(app.db, maria, nuevo, { ...ok, precio_kg: '1.234' }).precio_kg);
  assert.ok(M.validarOferta(app.db, maria, nuevo, { ...ok, kg_total: '-5' }).kg_total);
  assert.ok(M.validarOferta(app.db, maria, nuevo, { ...ok, adelanto_pct: '5' }).adelanto_pct);
  assert.ok(M.validarOferta(app.db, maria, nuevo, { ...ok, adelanto_pct: '101' }).adelanto_pct);

  // lote cosechado SIN certificado -> no se puede vender
  R.registrarCosecha(app.db, nuevo, { fecha: hoy(), cantidad_kg: '80', calidad: 'Primera' });
  assert.match(M.validarOferta(app.db, maria, nuevo, ok)._general, /certificado/);
  R.generarCertificado(app.db, nuevo);
  assert.ok(M.validarOferta(app.db, maria, nuevo, ok).kg_total, 'no puede ofrecer más de lo cosechado (80 kg)');
  assert.deepEqual(M.validarOferta(app.db, maria, nuevo, { ...ok, kg_total: '80' }), {});
});

test('editar oferta: no se puede ofrecer menos de lo ya comprometido', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const maria = usuario(app, MARIA); const l1 = lote(app, 'L-0001'); const of = oferta(app, 'L-0001');
  assert.ok(M.validarOferta(app.db, maria, l1, { precio_kg: '0.55', kg_total: '400', adelanto_pct: '30' }, of).kg_total, '500 kg reservados');
  assert.deepEqual(M.validarOferta(app.db, maria, l1, { precio_kg: '0.60', kg_total: '500', adelanto_pct: '30' }, of), {});
});

test('comprar: solo comprador, lote cosechado, certificado íntegro y kg disponibles', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const hac = usuario(app, HACIENDA); const maria = usuario(app, MARIA);
  const o2 = oferta(app, 'L-0002');
  const datos = { ofertaId: o2, compradorId: hac, kg: '50' };
  assert.deepEqual(M.validarCompra(app.db, datos), {});
  assert.ok(M.validarCompra(app.db, { ...datos, compradorId: maria })._general, 'un productor no compra');
  assert.ok(M.validarCompra(app.db, { ...datos, kg: '0' }).kg);
  assert.ok(M.validarCompra(app.db, { ...datos, kg: 'x' }).kg);
  assert.match(M.validarCompra(app.db, { ...datos, kg: '401' }).kg, /Solo hay 400/);
  assert.match(M.validarCompra(app.db, { ...datos, ofertaId: oferta(app, 'L-0001') })._general, /reservarlo/, 'lote sembrado: se reserva');
  app.db.prepare('UPDATE ofertas SET activa = 0 WHERE id = ?').run(o2);
  assert.ok(M.validarCompra(app.db, datos)._general, 'oferta pausada');
  app.db.prepare('UPDATE ofertas SET activa = 1 WHERE id = ?').run(o2);
  // certificado alterado -> no se vende
  const la = app.db.prepare('SELECT id, descripcion FROM labores WHERE lote_id = ? LIMIT 1').get(lote(app, 'L-0002'));
  app.db.prepare("UPDATE labores SET descripcion = 'manipulado' WHERE id = ?").run(la.id);
  assert.match(M.validarCompra(app.db, datos)._general, /verificación de integridad/);
});

test('compra: queda pendiente (aparta kg), el productor confirma o cancela; solo el dueño', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const hac = usuario(app, HACIENDA); const mer = usuario(app, MERCADO);
  const maria = usuario(app, MARIA); const luis = usuario(app, LUIS);
  const o2 = oferta(app, 'L-0002');
  const v = M.crearCompra(app.db, { ofertaId: o2, compradorId: hac, kg: '100' });
  const fila = app.db.prepare('SELECT * FROM ventas WHERE id = ?').get(v);
  assert.equal(fila.estado, 'PENDIENTE'); assert.equal(fila.total, 45); assert.equal(fila.precio_kg, 0.45);
  assert.equal(M.obtenerOferta(app.db, o2).disponible, 300, 'los kg quedan apartados');

  assert.ok(M.confirmarVenta(app.db, luis, v).error, 'otro productor no confirma');
  assert.ok(M.cancelarVenta(app.db, { usuarioId: mer, rol: 'COMPRADOR' }, v).error, 'otro comprador no cancela');
  assert.ok(M.cancelarVenta(app.db, { usuarioId: luis, rol: 'PRODUCTOR' }, v).error);
  assert.ok(M.confirmarVenta(app.db, maria, v).ok);
  assert.equal(app.db.prepare('SELECT estado FROM ventas WHERE id = ?').get(v).estado, 'COMPLETADA');
  assert.ok(M.confirmarVenta(app.db, maria, v).error, 'no se confirma dos veces');
  assert.ok(M.cancelarVenta(app.db, { usuarioId: hac, rol: 'COMPRADOR' }, v).error, 'una completada no se cancela');

  const v2 = M.crearCompra(app.db, { ofertaId: o2, compradorId: hac, kg: '100' });
  assert.equal(M.obtenerOferta(app.db, o2).disponible, 200);
  assert.ok(M.cancelarVenta(app.db, { usuarioId: hac, rol: 'COMPRADOR' }, v2).ok);
  assert.equal(M.obtenerOferta(app.db, o2).disponible, 300, 'al cancelar, los kg vuelven');
  assert.equal(app.db.prepare('SELECT cancelada_por FROM ventas WHERE id = ?').get(v2).cancelada_por, 'COMPRADOR');
});

test('reservar con adelanto: solo lotes sembrados; adelanto = kg × precio × %', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const hac = usuario(app, HACIENDA); const maria = usuario(app, MARIA);
  const o1 = oferta(app, 'L-0001');
  assert.deepEqual(M.validarReserva(app.db, { ofertaId: o1, compradorId: hac, kg: '200' }), {});
  assert.match(M.validarReserva(app.db, { ofertaId: oferta(app, 'L-0002'), compradorId: hac, kg: '10' })._general, /comprarlo/);
  assert.ok(M.validarReserva(app.db, { ofertaId: o1, compradorId: maria, kg: '10' })._general);
  assert.match(M.validarReserva(app.db, { ofertaId: o1, compradorId: hac, kg: '1501' }).kg, /Solo hay 1500/);

  assert.equal(M.calcularAdelanto(200, 0.55, 30), 33);
  const r = M.crearReserva(app.db, { ofertaId: o1, compradorId: hac, kg: '200' });
  const fila = app.db.prepare('SELECT * FROM reservas WHERE id = ?').get(r);
  assert.equal(fila.estado, 'RESERVADA'); assert.equal(fila.adelanto, 33); assert.equal(fila.precio_kg, 0.55);
  assert.equal(M.obtenerOferta(app.db, o1).disponible, 1300);
});

test('cancelar reserva: la cancela el comprador (sin devolución) o el productor (con devolución)', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const hac = usuario(app, HACIENDA); const mer = usuario(app, MERCADO); const maria = usuario(app, MARIA); const luis = usuario(app, LUIS);
  const o1 = oferta(app, 'L-0001');
  const r1 = M.crearReserva(app.db, { ofertaId: o1, compradorId: hac, kg: '100' });
  const r2 = M.crearReserva(app.db, { ofertaId: o1, compradorId: hac, kg: '100' });
  assert.ok(M.cancelarReserva(app.db, { usuarioId: mer, rol: 'COMPRADOR' }, r1).error);
  assert.ok(M.cancelarReserva(app.db, { usuarioId: luis, rol: 'PRODUCTOR' }, r1).error);
  assert.ok(M.cancelarReserva(app.db, { usuarioId: hac, rol: 'COMPRADOR' }, r1).ok);
  assert.ok(M.cancelarReserva(app.db, { usuarioId: maria, rol: 'PRODUCTOR' }, r2).ok);
  assert.equal(app.db.prepare('SELECT cancelada_por FROM reservas WHERE id = ?').get(r1).cancelada_por, 'COMPRADOR');
  assert.equal(app.db.prepare('SELECT cancelada_por FROM reservas WHERE id = ?').get(r2).cancelada_por, 'PRODUCTOR');
  assert.ok(M.cancelarReserva(app.db, { usuarioId: hac, rol: 'COMPRADOR' }, r1).error, 'ya está cancelada');
  assert.equal(M.obtenerOferta(app.db, o1).disponible, 1500, 'los kg vuelven a estar disponibles');
});

test('cumplir reserva: necesita cosecha; se convierte en venta completada sin cambiar el stock', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const maria = usuario(app, MARIA); const luis = usuario(app, LUIS);
  const l1 = lote(app, 'L-0001'); const o1 = oferta(app, 'L-0001');
  const reserva = app.db.prepare("SELECT id FROM reservas WHERE oferta_id = ? AND estado = 'RESERVADA'").get(o1).id; // 500 kg de La Hacienda
  assert.match(M.cumplirReserva(app.db, maria, reserva).error, /cosecha/, 'el lote sigue sembrado');

  // La cosecha no puede ser menor a lo reservado
  assert.match(R.validarCosecha(app.db, l1, { fecha: hoy(), cantidad_kg: '400', calidad: 'Primera' }).cantidad_kg, /500 kg reservados/);
  assert.deepEqual(R.validarCosecha(app.db, l1, { fecha: hoy(), cantidad_kg: '900', calidad: 'Primera' }), {});
  R.registrarCosecha(app.db, l1, { fecha: hoy(), cantidad_kg: '900', calidad: 'Primera' });
  assert.equal(app.db.prepare('SELECT kg_total FROM ofertas WHERE id = ?').get(o1).kg_total, 900, 'la oferta nunca supera lo cosechado');

  const antes = M.obtenerOferta(app.db, o1).disponible;
  assert.ok(M.cumplirReserva(app.db, luis, reserva).error, 'solo su dueño');
  assert.ok(M.cumplirReserva(app.db, maria, reserva).ok);
  const v = app.db.prepare('SELECT * FROM ventas WHERE reserva_id = ?').get(reserva);
  assert.equal(v.estado, 'COMPLETADA'); assert.equal(v.kg, 500); assert.equal(v.total, 275); assert.equal(v.adelanto, 82.5);
  assert.equal(app.db.prepare('SELECT estado FROM reservas WHERE id = ?').get(reserva).estado, 'CUMPLIDA');
  assert.equal(M.obtenerOferta(app.db, o1).disponible, antes, 'el stock no cambia al cumplir');
  assert.ok(M.cumplirReserva(app.db, maria, reserva).error, 'no se cumple dos veces');
});

test('ranking = 40% ventas exitosas + 40% calificaciones + 20% reservas (fórmula verificada a mano)', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const rank = M.rankingProductores(app.db);
  const luis = rank.find((f) => f.nombre === 'Luis A.'); const maria = rank.find((f) => f.nombre === 'María P.');
  // Luis: 3 ventas (máx), reservas 1 de 2, promedio 4.5/5  -> 100 × (0.4×1 + 0.4×0.9 + 0.2×0.5) = 86
  assert.deepEqual([luis.ventas, luis.reservas, luis.promedio, luis.puntaje], [3, 1, 4.5, 86]);
  // María: ventas 2 de 3, reservas 2 (máx), promedio 4.5 -> 100 × (0.4×2/3 + 0.4×0.9 + 0.2×1) = 82.7
  assert.deepEqual([maria.ventas, maria.reservas, maria.puntaje], [2, 2, 82.7]);
  assert.deepEqual(rank.map((f) => f.posicion), [1, 2]);

  // Una venta nueva completada de María (3 vs 3) cambia el ranking: 100×(0.4 + 0.36 + 0.2) = 96
  const v = M.crearCompra(app.db, { ofertaId: oferta(app, 'L-0002'), compradorId: usuario(app, MERCADO), kg: '10' });
  assert.equal(M.rankingProductores(app.db).find((f) => f.nombre === 'María P.').puntaje, 82.7, 'pendiente NO cuenta');
  M.confirmarVenta(app.db, usuario(app, MARIA), v);
  const despues = M.rankingProductores(app.db);
  assert.equal(despues[0].nombre, 'María P.');
  assert.equal(despues[0].puntaje, 96);
  assert.equal(despues[0].ventas, 3);
});

test('ranking: una reserva cancelada no cuenta, y sin calificaciones el aporte es 0', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const ana = app.db.prepare("INSERT INTO usuarios (nombre, correo, password_hash, rol) VALUES ('Ana Torres', 'a@x.com', 'x', 'PRODUCTOR')").run().lastInsertRowid;
  const fila = M.rankingProductores(app.db).find((f) => f.id === ana);
  assert.deepEqual([fila.ventas, fila.reservas, fila.promedio, fila.puntaje], [0, 0, null, 0]);
  const maria = usuario(app, MARIA); const hac = usuario(app, HACIENDA);
  const antes = M.rankingProductores(app.db).find((f) => f.id === maria).reservas;
  const r = M.crearReserva(app.db, { ofertaId: oferta(app, 'L-0001'), compradorId: hac, kg: '10' });
  assert.equal(M.rankingProductores(app.db).find((f) => f.id === maria).reservas, antes + 1);
  M.cancelarReserva(app.db, { usuarioId: hac, rol: 'COMPRADOR' }, r);
  assert.equal(M.rankingProductores(app.db).find((f) => f.id === maria).reservas, antes);
});

// ----------------------------------------------------------------------
// A través de la web
// ----------------------------------------------------------------------
test('páginas públicas: mercado, oferta y ranking sin iniciar sesión (y sin cookie)', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const v = crearCliente(app);
  let r = await v.get('/mercado'); assert.equal(r.statusCode, 200); assert.match(r.body, /Maíz/); assert.equal(r.headers['set-cookie'], undefined);
  assert.match(r.body, /Reserva/); assert.match(r.body, /Compra/);
  r = await v.get('/mercado?cultivo=' + app.db.prepare("SELECT id FROM cultivos WHERE nombre = 'Papa'").get().id);
  assert.match(r.body, /L-0001/); assert.doesNotMatch(r.body, /L-0002/);
  r = await v.get('/mercado/' + oferta(app, 'L-0002'));
  assert.equal(r.statusCode, 200); assert.match(r.body, /Iniciar sesión/); assert.match(r.body, /BA-/);
  r = await v.get('/mercado/' + oferta(app, 'L-0001'));
  assert.match(r.body, /Reserva con adelanto/); assert.match(r.body, /30%/);
  assert.ok(!r.body.includes('@'), 'sin datos personales');
  assert.equal((await v.get('/mercado/9999')).statusCode, 404);
  assert.equal((await v.get('/mercado/abc')).statusCode, 404);
  r = await v.get('/ranking'); assert.equal(r.statusCode, 200);
  assert.match(r.body, /Luis A\./); assert.match(r.body, /86\.0/); assert.match(r.body, /82\.7/);
  assert.match(r.body, /40% ventas exitosas/);
});

test('FLUJO WEB: compra (pendiente -> confirmada) y reserva con adelanto (-> cumplida), con control de permisos', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const hac = await entrar(app, HACIENDA, 'Comprador123*');
  const maria = await entrar(app, MARIA, 'Productor123*');
  const luis = await entrar(app, LUIS, 'Productor123*');
  const o2 = oferta(app, 'L-0002'); const o1 = oferta(app, 'L-0001');

  // --- Compra ---
  await hac.get('/mercado/' + o2);
  let r = await hac.post(`/mercado/${o2}/comprar`, { kg: '9999' });
  assert.equal(r.statusCode, 302);
  assert.match((await hac.get('/mercado/' + o2)).body, /Solo hay 400/);
  r = await hac.post(`/mercado/${o2}/comprar`, { kg: '50' });
  assert.equal(r.headers.location, '/comprador/compras');
  r = await hac.get('/comprador/compras');
  assert.match(r.body, /Compra registrada/); assert.match(r.body, /Pendiente/);
  const compra = app.db.prepare("SELECT id FROM ventas WHERE kg = 50 AND estado = 'PENDIENTE'").get().id;

  // un productor ajeno NO puede confirmar; un productor NO puede comprar
  await luis.post(`/productor/compras/${compra}/confirmar`);
  assert.equal(app.db.prepare('SELECT estado FROM ventas WHERE id = ?').get(compra).estado, 'PENDIENTE');
  await maria.get('/mercado/' + o2);
  await maria.post(`/mercado/${o2}/comprar`, { kg: '5' });
  assert.equal(app.db.prepare('SELECT COUNT(*) n FROM ventas WHERE comprador_id = ?').get(usuario(app, MARIA)).n, 0);

  // María ve la compra pendiente y la confirma
  r = await maria.get('/productor/ventas?tab=compras');
  assert.match(r.body, /Confirmar entrega/);
  await maria.post(`/productor/compras/${compra}/confirmar`);
  assert.equal(app.db.prepare('SELECT estado FROM ventas WHERE id = ?').get(compra).estado, 'COMPLETADA');
  r = await hac.get('/comprador/compras');
  assert.match(r.body, /Completada/); assert.match(r.body, /Calificar/);

  // --- Reserva con adelanto ---
  await hac.get('/mercado/' + o1);
  r = await hac.post(`/mercado/${o1}/comprar`, { kg: '10' });   // lote sembrado: no se compra
  assert.match((await hac.get('/mercado/' + o1)).body, /reservarlo/);
  r = await hac.post(`/mercado/${o1}/reservar`, { kg: '100' });
  assert.equal(r.headers.location, '/comprador/reservas');
  r = await hac.get('/comprador/reservas');
  assert.match(r.body, /Reserva registrada/); assert.match(r.body, /adelanto \$16\.50/);
  const reserva = app.db.prepare("SELECT id FROM reservas WHERE kg = 100 AND estado = 'RESERVADA' AND oferta_id = ? AND comprador_id = ?").get(o1, usuario(app, HACIENDA)).id;

  // mientras el lote no se cosecha, no se puede cumplir
  r = await maria.post(`/productor/reservas/${reserva}/cumplir`);
  assert.match((await maria.get('/productor/ventas?tab=reservas')).body, /primero registra la cosecha/i);
  // cosecha y cumple
  await maria.get('/productor/lotes/' + lote(app, 'L-0001'));
  r = await maria.post(`/productor/lotes/${lote(app, 'L-0001')}/cosecha`, { fecha: hoy(), cantidad_kg: '800', calidad: 'Primera' });
  assert.equal(r.statusCode, 302);
  await maria.post(`/productor/reservas/${reserva}/cumplir`);
  assert.equal(app.db.prepare('SELECT estado FROM reservas WHERE id = ?').get(reserva).estado, 'CUMPLIDA');
  assert.equal(app.db.prepare('SELECT COUNT(*) n FROM ventas WHERE reserva_id = ? AND estado = ?').get(reserva, 'COMPLETADA').n, 1);

  // roles
  assert.equal((await hac.get('/productor/ventas')).statusCode, 403);
  assert.equal((await maria.get('/comprador/compras')).statusCode, 403);
});

test('FLUJO WEB: el productor publica, edita y pausa su oferta (y solo ve las suyas)', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const ana = crearCliente(app);
  await ana.get('/registro');
  await ana.post('/registro', { nombre: 'Ana Torres', correo: 'ana@x.com', password: 'Clave12345', password2: 'Clave12345', rol: 'PRODUCTOR' });
  const r0 = await ana.login('ana@x.com', 'Clave12345'); await ana.get(r0.headers.location);
  const parcela = app.db.prepare('INSERT INTO parcelas (nombre, ubicacion, hectareas, usuario_id) VALUES (?, ?, ?, ?)').run('Loma', 'Cayambe', 1, usuario(app, 'ana@x.com')).lastInsertRowid;
  const l = app.db.prepare('INSERT INTO lotes (codigo, fecha_siembra, parcela_id, cultivo_id) VALUES (?, ?, ?, ?)').run('L-0077', hace(20), parcela, 1).lastInsertRowid;

  assert.match((await ana.get('/productor/ofertas/nueva')).body, /L-0077/);
  let r = await ana.post('/productor/ofertas', { lote_id: String(l), precio_kg: '0', kg_total: '100', adelanto_pct: '30' });
  assert.equal(r.statusCode, 422);
  r = await ana.post('/productor/ofertas', { lote_id: String(lote(app, 'L-0001')), precio_kg: '1', kg_total: '100', adelanto_pct: '30' });
  assert.equal(r.statusCode, 422, 'no puede publicar el lote de otro productor');
  r = await ana.post('/productor/ofertas', { lote_id: String(l), precio_kg: '1.5', kg_total: '100', adelanto_pct: '25' });
  assert.equal(r.statusCode, 302);
  const o = app.db.prepare('SELECT * FROM ofertas WHERE lote_id = ?').get(l);
  assert.equal(o.adelanto_pct, 25);
  assert.match((await crearCliente(app).get('/mercado')).body, /L-0077/);

  // no se borra un lote con oferta
  await ana.post(`/productor/lotes/${l}/eliminar`);
  assert.equal(app.db.prepare('SELECT COUNT(*) n FROM lotes WHERE id = ?').get(l).n, 1);

  r = await ana.post(`/productor/ofertas/${o.id}`, { precio_kg: '2', kg_total: '150', adelanto_pct: '40' });
  assert.equal(r.statusCode, 302);
  assert.equal(app.db.prepare('SELECT precio_kg FROM ofertas WHERE id = ?').get(o.id).precio_kg, 2);
  await ana.post(`/productor/ofertas/${o.id}/estado`);
  assert.doesNotMatch((await crearCliente(app).get('/mercado')).body, /L-0077/, 'pausada: no aparece');

  // oferta de otro productor: 404
  const ajena = oferta(app, 'L-0001');
  assert.equal((await ana.get(`/productor/ofertas/${ajena}/editar`)).statusCode, 404);
  assert.equal((await ana.post(`/productor/ofertas/${ajena}`, { precio_kg: '9', kg_total: '9', adelanto_pct: '30' })).statusCode, 404);
  assert.equal((await ana.post(`/productor/ofertas/${ajena}/estado`)).statusCode, 404);
});

test('todas las pantallas nuevas cargan', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const maria = await entrar(app, MARIA, 'Productor123*');
  for (const u of ['/productor', '/productor/ventas', '/productor/ventas?tab=compras', '/productor/ventas?tab=reservas', '/productor/ofertas/nueva',
    `/productor/ofertas/${oferta(app, 'L-0001')}/editar`, `/productor/lotes/${lote(app, 'L-0001')}`, `/productor/lotes/${lote(app, 'L-0002')}?tab=certificado`, '/ranking']) {
    assert.equal((await maria.get(u)).statusCode, 200, u);
  }
  const hac = await entrar(app, HACIENDA, 'Comprador123*');
  for (const u of ['/comprador', '/comprador/compras', '/comprador/reservas', '/mercado', '/ranking']) assert.equal((await hac.get(u)).statusCode, 200, u);
  const cert = app.db.prepare('SELECT codigo_publico c FROM certificados WHERE lote_id = ?').get(lote(app, 'L-0002')).c;
  assert.match((await hac.get('/t/' + cert)).body, /Comprar este lote/);
});

// ----------------------------------------------------------------------
// Administración y reportes del mercado
// ----------------------------------------------------------------------
test('resumen del mercado: totales por rango y por productor', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const todo = M.resumenMercado(app.db, '2000-01-01', hoy());
  // ventas completadas del seed: 300+400+200+150 kg y la reserva cumplida de 100 kg
  assert.equal(todo.ventas, 5);
  assert.equal(todo.kgVendidos, 1150);
  assert.equal(todo.ingresos, 135 + 180 + 180 + 90 + 60);
  assert.equal(todo.pendientes, 1);
  assert.equal(todo.reservasVigentes, 2);
  assert.equal(todo.adelantos, 82.5 + 54);
  assert.equal(todo.ofertasActivas, 5);
  const maria = M.resumenMercado(app.db, '2000-01-01', hoy(), usuario(app, MARIA));
  const luis = M.resumenMercado(app.db, '2000-01-01', hoy(), usuario(app, LUIS));
  assert.equal(maria.ventas + luis.ventas, todo.ventas);
  assert.equal(maria.ingresos + luis.ingresos, todo.ingresos);
  assert.equal(M.resumenMercado(app.db, '2000-01-01', '2000-12-31').ventas, 0, 'fuera de rango no cuenta');
});

test('admin: panel, estadísticas y supervisión del mercado (solo lectura); otros roles no entran', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const admin = await entrar(app, 'admin@bitacoraagro.com', 'Admin123*');
  let r = await admin.get('/admin'); assert.equal(r.statusCode, 200); assert.match(r.body, /Ofertas activas/); assert.match(r.body, /Ingresos por ventas/);
  r = await admin.get('/admin/estadisticas'); assert.equal(r.statusCode, 200); assert.match(r.body, /Ventas completadas/);
  for (const tab of ['ofertas', 'ventas', 'reservas', 'rara']) {
    r = await admin.get('/admin/mercado?tab=' + tab); assert.equal(r.statusCode, 200, tab);
  }
  r = await admin.get('/admin/mercado?tab=ventas');
  assert.match(r.body, /Restaurante La Hacienda/); assert.match(r.body, /desde reserva/);
  assert.equal((await admin.post('/admin/mercado', {})).statusCode, 404, 'no hay escritura desde el admin');

  const maria = await entrar(app, MARIA, 'Productor123*');
  assert.equal((await maria.get('/admin/mercado')).statusCode, 403);
  assert.equal((await crearCliente(app).get('/admin/mercado')).statusCode, 302);
});

test('reporte del productor incluye sus ventas e ingresos del rango, sin las de otros', async (t) => {
  const app = await crearApp(); t.after(() => app.close());
  const maria = await entrar(app, MARIA, 'Productor123*');
  let r = await maria.get('/productor/reporte');
  assert.equal(r.statusCode, 200);
  assert.match(r.body, /Ventas completadas en el rango/); assert.match(r.body, /L-0002/); assert.doesNotMatch(r.body, /L-0003 ·/);
  assert.match(r.body, /\$315\.00/);
  r = await maria.get('/productor/reporte?desde=2000-01-01&hasta=2000-12-31');
  assert.match(r.body, /No hay ventas completadas/);
});
