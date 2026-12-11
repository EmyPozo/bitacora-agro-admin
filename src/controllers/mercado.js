'use strict';
// Controlador (C): mercado y ranking (páginas que puede ver cualquiera).
//   /mercado               lotes en oferta (para comprar o reservar)
//   /mercado/:id           detalle de una oferta + formulario de compra o reserva
//   /mercado/:id/comprar   crea una compra PENDIENTE        (solo comprador)
//   /mercado/:id/reservar  crea una reserva con adelanto    (solo comprador)
//   /ranking               ranking de productores
const M = require('../core/mercado');
const { estadoCosecha } = require('../core/reglas');

function registrarMercado(app) {
  const db = app.db;
  const primerError = (e) => e._general || e.kg || Object.values(e)[0];

  app.get('/mercado', (req, reply) => {
    const cultivos = db.prepare('SELECT id, nombre FROM cultivos ORDER BY nombre').all();
    const cultivoId = /^\d+$/.test(req.query.cultivo || '') ? Number(req.query.cultivo) : null;
    return reply.page('publico/mercado', {
      titulo: 'Mercado', publico: true, cultivos, cultivoId, ofertas: M.ofertasAbiertas(db, { cultivoId }),
    });
  });

  app.get('/mercado/:id', (req, reply) => {
    const o = /^\d+$/.test(req.params.id) ? M.obtenerOferta(db, Number(req.params.id)) : undefined;
    if (!o || !o.activa || (o.lote_estado === 'COSECHADO' && !o.certificado)) {
      return reply.page('error', { titulo: 'Oferta no encontrada', codigo: 404, mensaje: 'Esta oferta no existe o ya no está disponible.', volver: '/mercado' }, 404);
    }
    return reply.page('publico/oferta', {
      titulo: `${o.cultivo} · ${o.lote_codigo}`, publico: true, o,
      liberacion: o.modalidad === 'RESERVA' ? estadoCosecha(db, o.lote_id) : null,
    });
  });

  // Comprar y reservar necesitan sesión de comprador; el comprador sale SIEMPRE de la sesión, nunca del formulario
  function exigirSesion(req, reply, volver) {
    if (req.session.user) return true;
    req.session.flash = { tipo: 'warning', msg: 'Inicia sesión como comprador para continuar.' };
    reply.redirect('/login');
    return false;
  }

  app.post('/mercado/:id/comprar', (req, reply) => {
    const volver = `/mercado/${req.params.id}`;
    if (!exigirSesion(req, reply, volver)) return reply;
    const datos = { ofertaId: req.params.id, compradorId: req.session.user.id, kg: (req.body || {}).kg };
    const e = M.validarCompra(db, datos);
    if (Object.keys(e).length) { req.session.flash = { tipo: 'danger', msg: primerError(e) }; return reply.redirect(volver); }
    M.crearCompra(db, { ...datos, ofertaId: Number(datos.ofertaId) });
    req.session.flash = { tipo: 'success', msg: 'Compra registrada. Queda pendiente hasta que el productor confirme la entrega.' };
    return reply.redirect('/comprador/compras');
  });

  app.post('/mercado/:id/reservar', (req, reply) => {
    const volver = `/mercado/${req.params.id}`;
    if (!exigirSesion(req, reply, volver)) return reply;
    const datos = { ofertaId: req.params.id, compradorId: req.session.user.id, kg: (req.body || {}).kg };
    const e = M.validarReserva(db, datos);
    if (Object.keys(e).length) { req.session.flash = { tipo: 'danger', msg: primerError(e) }; return reply.redirect(volver); }
    M.crearReserva(db, { ...datos, ofertaId: Number(datos.ofertaId) });
    req.session.flash = { tipo: 'success', msg: 'Reserva registrada con tu adelanto. Te avisaremos cuando se coseche el lote.' };
    return reply.redirect('/comprador/reservas');
  });

  app.get('/ranking', (req, reply) => {
    const ranking = M.rankingProductores(db);
    const yo = req.session.user && req.session.user.rol === 'PRODUCTOR' ? req.session.user.id : null;
    return reply.page('publico/ranking', { titulo: 'Ranking de productores', publico: true, ranking, pesos: M.PESOS_RANKING, yo });
  });
}

module.exports = { registrarMercado };
