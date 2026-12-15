'use strict';
// Menú de navegación según el rol del usuario. Cada grupo: { titulo, items: [{ href, titulo, icono }] }
function menuAdmin(catalogos) {
  const item = (slug) => {
    const c = catalogos.find((x) => x.slug === slug);
    return { href: `/admin/${slug}`, titulo: c.titulo, icono: c.icono };
  };
  return [
    { titulo: null, items: [{ href: '/admin', titulo: 'Panel', icono: 'bi-speedometer2', exacto: true }] },
    { titulo: 'Personas', items: [item('usuarios')] },
    { titulo: 'Catálogos', items: [item('cultivos'), item('insumos')] },
    { titulo: 'Producción (alimenta al core)', items: [item('parcelas'), item('lotes'), item('labores')] },
    { titulo: 'Mercado', items: [{ href: '/admin/mercado', titulo: 'Ofertas, ventas y reservas', icono: 'bi-shop' }] },
    { titulo: 'Reportes', items: [{ href: '/admin/estadisticas', titulo: 'Estadísticas', icono: 'bi-bar-chart-line' }, { href: '/admin/desecho', titulo: 'Desecho por parcela', icono: 'bi-trash3' }, { href: '/ranking', titulo: 'Ranking de productores', icono: 'bi-trophy' }] },
  ];
}

const menuProductor = [
  { titulo: null, items: [
    { href: '/productor', titulo: 'Inicio', icono: 'bi-house', exacto: true },
    { href: '/productor/parcelas', titulo: 'Parcelas', icono: 'bi-map' },
    { href: '/productor/lotes', titulo: 'Lotes', icono: 'bi-box-seam' },
    { href: '/productor/ventas', titulo: 'Ventas', icono: 'bi-cash-coin' },
    { href: '/productor/reporte', titulo: 'Mi reporte', icono: 'bi-pie-chart' },
    { href: '/productor/desecho', titulo: 'Desecho', icono: 'bi-trash3' },
    { href: '/productor/calificaciones', titulo: 'Calificaciones', icono: 'bi-star' },
    { href: '/ranking', titulo: 'Ranking', icono: 'bi-trophy' },
  ] },
];

const menuComprador = [
  { titulo: null, items: [
    { href: '/comprador', titulo: 'Inicio', icono: 'bi-house', exacto: true },
    { href: '/mercado', titulo: 'Mercado', icono: 'bi-shop' },
    { href: '/comprador/compras', titulo: 'Mis compras', icono: 'bi-bag-check' },
    { href: '/comprador/reservas', titulo: 'Mis reservas', icono: 'bi-calendar-check' },
    { href: '/comprador/calificaciones', titulo: 'Calificaciones', icono: 'bi-star' },
    { href: '/ranking', titulo: 'Ranking', icono: 'bi-trophy' },
  ] },
];

const ROLES = { ADMINISTRADOR: 'Administrador', PRODUCTOR: 'Productor', COMPRADOR: 'Comprador' };
const HOME = { ADMINISTRADOR: '/admin', PRODUCTOR: '/productor', COMPRADOR: '/comprador' };

module.exports = { menuAdmin, menuProductor, menuComprador, ROLES, HOME };
