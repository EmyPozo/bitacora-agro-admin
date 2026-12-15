'use strict';
// Controlador (C): el administrador supervisa el mercado (solo lectura).
// Ve las ofertas, las ventas y las reservas de todos los productores y los totales.
const { resumenMercado } = require('../core/mercado');
const { hoyISO } = require('../lib/validators');

const TABS = ['ofertas', 'ventas', 'reservas'];

function registrarAdminMercado(app) {
  const db = app.db;

  app.get('/admin/mercado', (req, reply) => {
    const tab = TABS.includes(req.query.tab) ? req.query.tab : 'ofertas';
    const resumen = resumenMercado(db, '2000-01-01', hoyISO());
    const ofertas = db.prepare(`
      SELECT o.*, l.codigo AS lote, l.estado AS lote_estado, cu.nombre AS cultivo, pr.nombre AS productor
      FROM ofertas o JOIN lotes l ON l.id = o.lote_id JOIN parcelas pa ON pa.id = l.parcela_id
      JOIN usuarios pr ON pr.id = pa.usuario_id JOIN cultivos cu ON cu.id = l.cultivo_id ORDER BY o.id DESC`).all();
    const ventas = db.prepare(`
      SELECT v.*, l.codigo AS lote, cu.nombre AS cultivo, pr.nombre AS productor, co.nombre AS comprador
      FROM ventas v JOIN ofertas o ON o.id = v.oferta_id JOIN lotes l ON l.id = o.lote_id JOIN parcelas pa ON pa.id = l.parcela_id
      JOIN usuarios pr ON pr.id = pa.usuario_id JOIN cultivos cu ON cu.id = l.cultivo_id JOIN usuarios co ON co.id = v.comprador_id
      ORDER BY v.id DESC`).all();
    const reservas = db.prepare(`
      SELECT r.*, l.codigo AS lote, cu.nombre AS cultivo, pr.nombre AS productor, co.nombre AS comprador
      FROM reservas r JOIN ofertas o ON o.id = r.oferta_id JOIN lotes l ON l.id = o.lote_id JOIN parcelas pa ON pa.id = l.parcela_id
      JOIN usuarios pr ON pr.id = pa.usuario_id JOIN cultivos cu ON cu.id = l.cultivo_id JOIN usuarios co ON co.id = r.comprador_id
      ORDER BY r.id DESC`).all();
    return reply.page('admin-mercado', { titulo: 'Mercado', tab, resumen, ofertas, ventas, reservas });
  });
}

module.exports = { registrarAdminMercado };
