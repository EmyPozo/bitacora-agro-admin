'use strict';
// Controlador (C): lo que hace el COMPRADOR con sesión iniciada.
// (Consultar un certificado y calificarlo se hace en la página pública /t/:codigo.)
const { nombreCorto } = require('../core/reglas');
const M = require('../core/mercado');

function registrarComprador(app) {
  const db = app.db;

  const misCalificaciones = (compradorId) => db.prepare(`
    SELECT c.puntaje, c.comentario, c.fecha, l.codigo AS lote, cu.nombre AS cultivo,
           ce.codigo_publico AS certificado, u.nombre AS productor
    FROM calificaciones c
    JOIN lotes l ON l.id = c.lote_id
    JOIN cultivos cu ON cu.id = l.cultivo_id
    JOIN parcelas p ON p.id = l.parcela_id
    JOIN usuarios u ON u.id = p.usuario_id
    JOIN certificados ce ON ce.lote_id = l.id
    WHERE c.comprador_id = ? ORDER BY c.id DESC`).all(compradorId)
    .map((c) => ({ ...c, productor: nombreCorto(c.productor) }));

  app.get('/comprador', (req, reply) => {
    const lista = misCalificaciones(req.session.user.id);
    const yo = req.session.user.id;
    const cuenta = (sql) => db.prepare(sql).get(yo).n;
    const mercado = {
      compras: cuenta('SELECT COUNT(*) AS n FROM ventas WHERE comprador_id = ?'),
      reservas: cuenta("SELECT COUNT(*) AS n FROM reservas WHERE comprador_id = ? AND estado = 'RESERVADA'"),
    };
    return reply.page('comprador/inicio', { titulo: 'Inicio', total: lista.length, ultimas: lista.slice(0, 3), mercado });
  });

  app.get('/comprador/calificaciones', (req, reply) =>
    reply.page('comprador/calificaciones', { titulo: 'Mis calificaciones', lista: misCalificaciones(req.session.user.id) }));

  // ---------- Compras y reservas del comprador ----------
  const SQL_BASE = `
    FROM %T% x JOIN ofertas o ON o.id = x.oferta_id JOIN lotes l ON l.id = o.lote_id
    JOIN cultivos cu ON cu.id = l.cultivo_id JOIN parcelas p ON p.id = l.parcela_id JOIN usuarios u ON u.id = p.usuario_id
    LEFT JOIN certificados ce ON ce.lote_id = l.id
    WHERE x.comprador_id = ? ORDER BY x.id DESC`;
  const listar = (tabla, compradorId) => db.prepare(`
    SELECT x.*, l.codigo AS lote, l.estado AS lote_estado, cu.nombre AS cultivo, u.nombre AS productor,
           ce.codigo_publico AS certificado, o.id AS oferta_id ${SQL_BASE.replace('%T%', tabla)}`).all(compradorId)
    .map((f) => ({ ...f, productor: nombreCorto(f.productor) }));

  app.get('/comprador/compras', (req, reply) =>
    reply.page('comprador/compras', { titulo: 'Mis compras', lista: listar('ventas', req.session.user.id) }));
  app.get('/comprador/reservas', (req, reply) =>
    reply.page('comprador/reservas', { titulo: 'Mis reservas', lista: listar('reservas', req.session.user.id) }));

  const actor = (req) => ({ usuarioId: req.session.user.id, rol: 'COMPRADOR' });
  const soloNumero = (v) => (/^\d+$/.test(v) ? Number(v) : 0);
  function resultado(req, reply, r, exito, volver) {
    req.session.flash = { tipo: r.error ? 'danger' : 'success', msg: r.error || exito };
    return reply.redirect(volver);
  }
  app.post('/comprador/compras/:id/cancelar', (req, reply) =>
    resultado(req, reply, M.cancelarVenta(db, actor(req), soloNumero(req.params.id)), 'Compra cancelada.', '/comprador/compras'));
  app.post('/comprador/reservas/:id/cancelar', (req, reply) =>
    resultado(req, reply, M.cancelarReserva(db, actor(req), soloNumero(req.params.id)),
      'Reserva cancelada. Como la cancelaste tú, el adelanto no se devuelve.', '/comprador/reservas'));
}

module.exports = { registrarComprador };
