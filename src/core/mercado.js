'use strict';
// =====================================================================
// REGLAS DEL MERCADO de BitácoraAgro (parte del core)
//   1. El productor publica un lote con su precio por kg (oferta).
//   2. Lote COSECHADO y certificado  -> el comprador COMPRA.
//      Lote aún sembrado (ACTIVO)    -> el comprador RESERVA pagando un ADELANTO.
//   3. Compra: PENDIENTE -> (el productor confirma) COMPLETADA = venta exitosa.
//   4. Reserva: RESERVADA -> (cuando hay cosecha, el productor la cumple) CUMPLIDA,
//      y se convierte en una venta COMPLETADA.
//   5. Ranking de productores = ventas exitosas + calificaciones + reservas.
// El pago es SIMULADO: el sistema registra montos y estados, no mueve dinero.
// =====================================================================
const {
  obtenerLote, estadoCosecha, kgComprometidosLote, verificarCertificado, reputacionProductor, nombreCorto,
} = require('./reglas');

const ADELANTO_DEFECTO = 30; // % del total que se paga al reservar

/** Peso de cada factor en el ranking (deben sumar 1). Cámbialos aquí si el profe pide otra proporción. */
const PESOS_RANKING = { ventas: 0.4, calificaciones: 0.4, reservas: 0.2 };

const r2 = (n) => Math.round(n * 100) / 100;
const NUM_2_DEC = /^\d+(\.\d{1,2})?$/;
const limpiar = (v) => String(v ?? '').trim().replace(',', '.');

// ---------------------------------------------------------------------
// Consultas base
// ---------------------------------------------------------------------
/** Oferta con todo lo necesario para mostrarla: lote, cultivo, productor, cosecha, certificado y kg disponibles. */
function obtenerOferta(db, ofertaId) {
  const o = db.prepare(`
    SELECT o.*, l.codigo AS lote_codigo, l.estado AS lote_estado, l.fecha_siembra,
           cu.nombre AS cultivo, p.nombre AS parcela, p.ubicacion, p.usuario_id AS productor_id,
           u.nombre AS productor_nombre, ce.id AS certificado_id, ce.codigo_publico AS certificado,
           co.cantidad_kg AS kg_cosechados, co.calidad, co.fecha AS fecha_cosecha
    FROM ofertas o
    JOIN lotes l ON l.id = o.lote_id
    JOIN cultivos cu ON cu.id = l.cultivo_id
    JOIN parcelas p ON p.id = l.parcela_id
    JOIN usuarios u ON u.id = p.usuario_id
    LEFT JOIN certificados ce ON ce.lote_id = l.id
    LEFT JOIN cosechas co ON co.lote_id = l.id
    WHERE o.id = ?`).get(ofertaId);
  return o ? completarOferta(db, o) : undefined;
}

function completarOferta(db, o) {
  const comprometido = kgComprometidosLote(db, o.lote_id);
  const reputacion = reputacionProductor(db, o.productor_id);
  return {
    ...o,
    productor: nombreCorto(o.productor_nombre),
    reputacion,
    modalidad: o.lote_estado === 'COSECHADO' ? 'COMPRA' : 'RESERVA',
    comprometido,
    disponible: Math.max(0, r2(o.kg_total - comprometido)),
  };
}

const SQL_OFERTA = `
  SELECT o.*, l.codigo AS lote_codigo, l.estado AS lote_estado, l.fecha_siembra,
         cu.nombre AS cultivo, p.nombre AS parcela, p.ubicacion, p.usuario_id AS productor_id,
         u.nombre AS productor_nombre, ce.id AS certificado_id, ce.codigo_publico AS certificado,
         co.cantidad_kg AS kg_cosechados, co.calidad, co.fecha AS fecha_cosecha
  FROM ofertas o
  JOIN lotes l ON l.id = o.lote_id
  JOIN cultivos cu ON cu.id = l.cultivo_id
  JOIN parcelas p ON p.id = l.parcela_id
  JOIN usuarios u ON u.id = p.usuario_id
  LEFT JOIN certificados ce ON ce.lote_id = l.id
  LEFT JOIN cosechas co ON co.lote_id = l.id`;

/** Ofertas visibles en el mercado: activas, y si el lote está cosechado, con certificado. */
function ofertasAbiertas(db, { cultivoId = null } = {}) {
  return db.prepare(`${SQL_OFERTA}
    WHERE o.activa = 1 AND u.activo = 1 AND (l.estado = 'ACTIVO' OR ce.id IS NOT NULL)
      AND (? IS NULL OR l.cultivo_id = ?)
    ORDER BY o.id DESC`).all(cultivoId, cultivoId).map((o) => completarOferta(db, o));
}

function ofertasDelProductor(db, productorId) {
  return db.prepare(`${SQL_OFERTA} WHERE p.usuario_id = ? ORDER BY o.id DESC`).all(productorId).map((o) => completarOferta(db, o));
}

/** Ofertas que el productor aún puede crear: lotes suyos sin oferta (cosechados solo si tienen certificado). */
function lotesPublicables(db, productorId) {
  return db.prepare(`
    SELECT l.id, l.codigo, l.estado, cu.nombre AS cultivo, p.nombre AS parcela
    FROM lotes l JOIN parcelas p ON p.id = l.parcela_id JOIN cultivos cu ON cu.id = l.cultivo_id
    LEFT JOIN certificados ce ON ce.lote_id = l.id
    WHERE p.usuario_id = ? AND NOT EXISTS (SELECT 1 FROM ofertas o WHERE o.lote_id = l.id)
      AND (l.estado = 'ACTIVO' OR ce.id IS NOT NULL)
    ORDER BY l.id DESC`).all(productorId);
}

// ---------------------------------------------------------------------
// 1. Publicar / editar la oferta (productor)
// ---------------------------------------------------------------------
/** Devuelve { campo: mensaje }. Vacío = válido. Si se edita, pasa el id de la oferta existente. */
function validarOferta(db, productorId, loteId, { precio_kg, kg_total, adelanto_pct }, ofertaId = null) {
  const errores = {};
  const lote = /^\d+$/.test(String(loteId)) ? obtenerLote(db, Number(loteId)) : undefined;
  if (!lote || lote.productor_id !== productorId) return { _general: 'El lote no existe.' };

  if (ofertaId === null && db.prepare('SELECT 1 FROM ofertas WHERE lote_id = ?').get(lote.id)) {
    return { _general: 'Este lote ya tiene una oferta publicada.' };
  }
  const cosecha = db.prepare('SELECT cantidad_kg FROM cosechas WHERE lote_id = ?').get(lote.id);
  if (lote.estado === 'COSECHADO' && !db.prepare('SELECT 1 FROM certificados WHERE lote_id = ?').get(lote.id)) {
    return { _general: 'Primero genera el certificado del lote: solo se venden lotes certificados.' };
  }

  const precio = limpiar(precio_kg);
  if (!NUM_2_DEC.test(precio) || Number(precio) <= 0) errores.precio_kg = 'Ingresa un precio mayor a 0 (máximo 2 decimales).';
  else if (Number(precio) > 10000) errores.precio_kg = 'El precio es demasiado alto.';

  const kg = limpiar(kg_total);
  if (!NUM_2_DEC.test(kg) || Number(kg) <= 0) errores.kg_total = 'Ingresa una cantidad mayor a 0 (en kg).';
  else if (Number(kg) > 10000000) errores.kg_total = 'La cantidad es demasiado grande.';
  else if (cosecha && Number(kg) > cosecha.cantidad_kg) errores.kg_total = `No puedes ofrecer más de lo cosechado (${cosecha.cantidad_kg} kg).`;
  else if (ofertaId !== null && Number(kg) < kgComprometidosLote(db, lote.id)) {
    errores.kg_total = `Ya hay ${kgComprometidosLote(db, lote.id)} kg comprometidos: no puedes ofrecer menos.`;
  }

  const pct = String(adelanto_pct ?? '').trim();
  if (!/^\d+$/.test(pct) || Number(pct) < 10 || Number(pct) > 100) errores.adelanto_pct = 'El adelanto debe ser un entero entre 10 y 100 (%).';
  return errores;
}

function publicarOferta(db, loteId, { precio_kg, kg_total, adelanto_pct }) {
  return db.prepare('INSERT INTO ofertas (lote_id, precio_kg, kg_total, adelanto_pct) VALUES (?, ?, ?, ?)')
    .run(loteId, Number(limpiar(precio_kg)), Number(limpiar(kg_total)), Number(adelanto_pct)).lastInsertRowid;
}

function actualizarOferta(db, ofertaId, { precio_kg, kg_total, adelanto_pct }) {
  db.prepare('UPDATE ofertas SET precio_kg = ?, kg_total = ?, adelanto_pct = ? WHERE id = ?')
    .run(Number(limpiar(precio_kg)), Number(limpiar(kg_total)), Number(adelanto_pct), ofertaId);
}

// ---------------------------------------------------------------------
// 2. Comprar (lote cosechado)
// ---------------------------------------------------------------------
function validarComprador(db, compradorId) {
  const c = db.prepare('SELECT rol, activo FROM usuarios WHERE id = ?').get(compradorId);
  return c && c.rol === 'COMPRADOR' && c.activo === 1;
}

function validarKg(kg, disponible) {
  const v = limpiar(kg);
  if (!NUM_2_DEC.test(v) || Number(v) <= 0) return 'Ingresa una cantidad mayor a 0 (en kg).';
  if (Number(v) > disponible) return disponible > 0 ? `Solo hay ${disponible} kg disponibles.` : 'Ya no hay kg disponibles.';
  return null;
}

function validarCompra(db, { ofertaId, compradorId, kg }) {
  if (!validarComprador(db, compradorId)) return { _general: 'Solo un comprador registrado puede comprar.' };
  const o = /^\d+$/.test(String(ofertaId)) ? obtenerOferta(db, Number(ofertaId)) : undefined;
  if (!o || !o.activa) return { _general: 'Esta oferta no está disponible.' };
  if (o.lote_estado !== 'COSECHADO') return { _general: 'Este lote aún no se cosecha: puedes reservarlo con un adelanto.' };
  if (!o.certificado) return { _general: 'Este lote no tiene certificado.' };
  const cert = db.prepare('SELECT * FROM certificados WHERE id = ?').get(o.certificado_id);
  if (!verificarCertificado(db, cert)) return { _general: 'No se puede comprar: el certificado de este lote no pasó la verificación de integridad.' };
  const e = validarKg(kg, o.disponible);
  return e ? { kg: e } : {};
}

/** Crea la compra en estado PENDIENTE (los kg quedan apartados). Devuelve el id de la venta. */
function crearCompra(db, { ofertaId, compradorId, kg }) {
  const o = obtenerOferta(db, ofertaId);
  const cant = Number(limpiar(kg));
  return db.prepare('INSERT INTO ventas (oferta_id, comprador_id, kg, precio_kg, total) VALUES (?, ?, ?, ?, ?)')
    .run(ofertaId, compradorId, cant, o.precio_kg, r2(cant * o.precio_kg)).lastInsertRowid;
}

const ventaConDuenos = (db, ventaId) => db.prepare(`
  SELECT v.*, p.usuario_id AS productor_id FROM ventas v
  JOIN ofertas o ON o.id = v.oferta_id JOIN lotes l ON l.id = o.lote_id JOIN parcelas p ON p.id = l.parcela_id
  WHERE v.id = ?`).get(ventaId);

/** El productor confirma la entrega: la compra pasa a COMPLETADA (venta exitosa). */
function confirmarVenta(db, productorId, ventaId) {
  const v = ventaConDuenos(db, ventaId);
  if (!v || v.productor_id !== productorId) return { error: 'La compra no existe.' };
  if (v.estado !== 'PENDIENTE') return { error: 'Solo se puede confirmar una compra pendiente.' };
  db.prepare("UPDATE ventas SET estado = 'COMPLETADA', cerrada_en = datetime('now') WHERE id = ?").run(v.id);
  return { ok: true };
}

/** Cancela una compra pendiente. Puede hacerlo el comprador o el productor dueño del lote. */
function cancelarVenta(db, { usuarioId, rol }, ventaId) {
  const v = ventaConDuenos(db, ventaId);
  const esComprador = v && rol === 'COMPRADOR' && v.comprador_id === usuarioId;
  const esProductor = v && rol === 'PRODUCTOR' && v.productor_id === usuarioId;
  if (!esComprador && !esProductor) return { error: 'La compra no existe.' };
  if (v.estado !== 'PENDIENTE') return { error: 'Solo se puede cancelar una compra pendiente.' };
  db.prepare("UPDATE ventas SET estado = 'CANCELADA', cancelada_por = ?, cerrada_en = datetime('now') WHERE id = ?")
    .run(esComprador ? 'COMPRADOR' : 'PRODUCTOR', v.id);
  return { ok: true };
}

// ---------------------------------------------------------------------
// 3. Reservar con adelanto (lote aún sembrado)
// ---------------------------------------------------------------------
function validarReserva(db, { ofertaId, compradorId, kg }) {
  if (!validarComprador(db, compradorId)) return { _general: 'Solo un comprador registrado puede reservar.' };
  const o = /^\d+$/.test(String(ofertaId)) ? obtenerOferta(db, Number(ofertaId)) : undefined;
  if (!o || !o.activa) return { _general: 'Esta oferta no está disponible.' };
  if (o.lote_estado !== 'ACTIVO') return { _general: 'Este lote ya fue cosechado: puedes comprarlo directamente.' };
  const e = validarKg(kg, o.disponible);
  return e ? { kg: e } : {};
}

/** Monto del adelanto = kg × precio × % de adelanto de la oferta. */
function calcularAdelanto(kg, precio, pct) {
  return r2(Number(kg) * Number(precio) * Number(pct) / 100);
}

function crearReserva(db, { ofertaId, compradorId, kg }) {
  const o = obtenerOferta(db, ofertaId);
  const cant = Number(limpiar(kg));
  return db.prepare('INSERT INTO reservas (oferta_id, comprador_id, kg, precio_kg, adelanto) VALUES (?, ?, ?, ?, ?)')
    .run(ofertaId, compradorId, cant, o.precio_kg, calcularAdelanto(cant, o.precio_kg, o.adelanto_pct)).lastInsertRowid;
}

const reservaConDuenos = (db, reservaId) => db.prepare(`
  SELECT r.*, p.usuario_id AS productor_id, l.estado AS lote_estado, l.id AS lote_id FROM reservas r
  JOIN ofertas o ON o.id = r.oferta_id JOIN lotes l ON l.id = o.lote_id JOIN parcelas p ON p.id = l.parcela_id
  WHERE r.id = ?`).get(reservaId);

/**
 * Cancelar una reserva vigente.
 *   - Si cancela el comprador: NO recupera el adelanto.   - Si cancela el productor: se le devuelve.
 */
function cancelarReserva(db, { usuarioId, rol }, reservaId) {
  const r = reservaConDuenos(db, reservaId);
  const esComprador = r && rol === 'COMPRADOR' && r.comprador_id === usuarioId;
  const esProductor = r && rol === 'PRODUCTOR' && r.productor_id === usuarioId;
  if (!esComprador && !esProductor) return { error: 'La reserva no existe.' };
  if (r.estado !== 'RESERVADA') return { error: 'Solo se puede cancelar una reserva vigente.' };
  db.prepare("UPDATE reservas SET estado = 'CANCELADA', cancelada_por = ?, cerrada_en = datetime('now') WHERE id = ?")
    .run(esComprador ? 'COMPRADOR' : 'PRODUCTOR', r.id);
  return { ok: true };
}

/** Con el lote ya cosechado, el productor cumple la reserva: pasa a CUMPLIDA y se registra una venta COMPLETADA. */
function cumplirReserva(db, productorId, reservaId) {
  const r = reservaConDuenos(db, reservaId);
  if (!r || r.productor_id !== productorId) return { error: 'La reserva no existe.' };
  if (r.estado !== 'RESERVADA') return { error: 'Solo se puede cumplir una reserva vigente.' };
  if (r.lote_estado !== 'COSECHADO') return { error: 'Todavía no puedes cumplirla: primero registra la cosecha del lote.' };
  db.transaction(() => {
    db.prepare("UPDATE reservas SET estado = 'CUMPLIDA', cerrada_en = datetime('now') WHERE id = ?").run(r.id);
    db.prepare(`INSERT INTO ventas (oferta_id, comprador_id, reserva_id, kg, precio_kg, total, adelanto, estado, cerrada_en)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'COMPLETADA', datetime('now'))`)
      .run(r.oferta_id, r.comprador_id, r.id, r.kg, r.precio_kg, r2(r.kg * r.precio_kg), r.adelanto);
  })();
  return { ok: true };
}

// ---------------------------------------------------------------------
// 4. Ranking de productores
// ---------------------------------------------------------------------
/**
 * puntaje (0 a 100) = 100 × ( 0.4 × ventas/máx_ventas + 0.4 × promedio/5 + 0.2 × reservas/máx_reservas )
 *   - ventas      = compras COMPLETADAS (incluye reservas cumplidas)
 *   - promedio    = calificación promedio que dan los compradores (sin calificaciones cuenta 0)
 *   - reservas    = reservas recibidas no canceladas (vigentes + cumplidas)
 * Las ventas y las reservas se comparan contra el mejor productor del sistema.
 */
function rankingProductores(db, pesos = PESOS_RANKING) {
  const filas = db.prepare(`
    SELECT u.id, u.nombre,
      (SELECT COUNT(*) FROM ventas v JOIN ofertas o ON o.id = v.oferta_id JOIN lotes l ON l.id = o.lote_id
         JOIN parcelas p ON p.id = l.parcela_id WHERE p.usuario_id = u.id AND v.estado = 'COMPLETADA') AS ventas,
      (SELECT COUNT(*) FROM reservas r JOIN ofertas o ON o.id = r.oferta_id JOIN lotes l ON l.id = o.lote_id
         JOIN parcelas p ON p.id = l.parcela_id WHERE p.usuario_id = u.id AND r.estado IN ('RESERVADA','CUMPLIDA')) AS reservas
    FROM usuarios u WHERE u.rol = 'PRODUCTOR' AND u.activo = 1`).all();

  const maxVentas = Math.max(0, ...filas.map((f) => f.ventas));
  const maxReservas = Math.max(0, ...filas.map((f) => f.reservas));

  const lista = filas.map((f) => {
    const rep = reputacionProductor(db, f.id);
    const aporteVentas = maxVentas ? f.ventas / maxVentas : 0;
    const aporteCalif = rep.promedio === null ? 0 : rep.promedio / 5;
    const aporteReservas = maxReservas ? f.reservas / maxReservas : 0;
    const puntaje = Math.round(100 * (pesos.ventas * aporteVentas + pesos.calificaciones * aporteCalif + pesos.reservas * aporteReservas) * 10) / 10;
    return {
      id: f.id, nombre: nombreCorto(f.nombre), ventas: f.ventas, reservas: f.reservas,
      promedio: rep.promedio, calificaciones: rep.total, puntaje,
    };
  });
  lista.sort((a, b) => b.puntaje - a.puntaje || b.ventas - a.ventas || a.nombre.localeCompare(b.nombre));
  lista.forEach((f, i) => { f.posicion = i + 1; });
  return lista;
}

/** Fecha desde la cual se podrá cosechar un lote sembrado (sirve para mostrar la preventa). */
function cosechaEstimada(db, loteId) {
  return estadoCosecha(db, loteId);
}

// ---------------------------------------------------------------------
// 5. Resumen del mercado (para reportes del administrador y del productor)
// ---------------------------------------------------------------------
/**
 * Totales del mercado entre dos fechas (YYYY-MM-DD). Las ventas se cuentan por la fecha
 * en que se completaron. Con productorId solo cuenta lo de ese productor.
 */
function resumenMercado(db, desde, hasta, productorId = null) {
  const filtro = '(? IS NULL OR p.usuario_id = ?)';
  const v = db.prepare(`
    SELECT COUNT(*) AS n, COALESCE(SUM(v.kg), 0) AS kg, COALESCE(SUM(v.total), 0) AS ingresos
    FROM ventas v JOIN ofertas o ON o.id = v.oferta_id JOIN lotes l ON l.id = o.lote_id JOIN parcelas p ON p.id = l.parcela_id
    WHERE v.estado = 'COMPLETADA' AND date(v.cerrada_en) >= ? AND date(v.cerrada_en) <= ? AND ${filtro}`)
    .get(desde, hasta, productorId, productorId);
  const pend = db.prepare(`
    SELECT COUNT(*) AS n FROM ventas v JOIN ofertas o ON o.id = v.oferta_id JOIN lotes l ON l.id = o.lote_id JOIN parcelas p ON p.id = l.parcela_id
    WHERE v.estado = 'PENDIENTE' AND ${filtro}`).get(productorId, productorId).n;
  const r = db.prepare(`
    SELECT COUNT(*) AS n, COALESCE(SUM(r.adelanto), 0) AS adelantos
    FROM reservas r JOIN ofertas o ON o.id = r.oferta_id JOIN lotes l ON l.id = o.lote_id JOIN parcelas p ON p.id = l.parcela_id
    WHERE r.estado = 'RESERVADA' AND ${filtro}`).get(productorId, productorId);
  const ofertas = db.prepare(`
    SELECT COUNT(*) AS n FROM ofertas o JOIN lotes l ON l.id = o.lote_id JOIN parcelas p ON p.id = l.parcela_id
    WHERE o.activa = 1 AND ${filtro}`).get(productorId, productorId).n;
  return {
    ventas: v.n, kgVendidos: r2(v.kg), ingresos: r2(v.ingresos), pendientes: pend,
    reservasVigentes: r.n, adelantos: r2(r.adelantos), ofertasActivas: ofertas,
  };
}

module.exports = {
  ADELANTO_DEFECTO, PESOS_RANKING,
  obtenerOferta, ofertasAbiertas, ofertasDelProductor, lotesPublicables,
  validarOferta, publicarOferta, actualizarOferta,
  validarCompra, crearCompra, confirmarVenta, cancelarVenta,
  validarReserva, calcularAdelanto, crearReserva, cancelarReserva, cumplirReserva,
  rankingProductores, cosechaEstimada, resumenMercado,
};
