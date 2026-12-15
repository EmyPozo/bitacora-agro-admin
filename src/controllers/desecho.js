'use strict';
// Reporte de desecho por parcela.
// kg de desecho = kg cosechados x porcentaje de desecho / 100

// productorId = null trae todas las parcelas (administrador)
function parcelasConDesecho(db, productorId) {
  return db.prepare(`
    SELECT p.nombre, p.ubicacion, p.porcentaje_desecho, u.nombre AS productor,
           COALESCE(SUM(c.cantidad_kg), 0) AS kg_cosechados,
           ROUND(COALESCE(SUM(c.cantidad_kg), 0) * p.porcentaje_desecho / 100, 2) AS kg_desecho
    FROM parcelas p
    JOIN usuarios u ON u.id = p.usuario_id
    LEFT JOIN lotes l ON l.parcela_id = p.id
    LEFT JOIN cosechas c ON c.lote_id = l.id
    WHERE (? IS NULL OR p.usuario_id = ?)
    GROUP BY p.id
    ORDER BY p.porcentaje_desecho DESC`).all(productorId, productorId);
}

function registrarDesechoProductor(app) {
  app.get('/productor/desecho', (req, reply) => {
    const parcelas = parcelasConDesecho(app.db, req.session.user.id);
    return reply.page('desecho', { titulo: 'Desecho por parcela', parcelas, esAdmin: false });
  });
}

function registrarDesechoAdmin(app) {
  app.get('/admin/desecho', (req, reply) => {
    const parcelas = parcelasConDesecho(app.db, null);
    return reply.page('desecho', { titulo: 'Desecho por parcela', parcelas, esAdmin: true });
  });
}

module.exports = { parcelasConDesecho, registrarDesechoProductor, registrarDesechoAdmin };
