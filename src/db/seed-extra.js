'use strict';
// Datos de demostración EXTRA: más productores, compradores, cultivos, insumos, lotes,
// ofertas, ventas, reservas y calificaciones. Se cargan junto al seed base (seed.js),
// solo la primera vez que la base está vacía.
// Las pruebas automáticas usan solo el seed base, para que sus números no cambien.
//
// Todas las fechas son relativas a HOY y respetan las reglas del core:
//   - ninguna labor antes de la siembra ni en el futuro
//   - cada cosecha se hace DESPUÉS de la fecha de liberación (días de carencia)
//   - cada certificado lleva el hash SHA-256 real del historial del lote
const bcrypt = require('bcryptjs');
const { hoyISO, sumarDias } = require('../lib/validators');
const { generarCertificado, fechaLiberacion } = require('../core/reglas');

// [nombre, ciclo en días]
const CULTIVOS = [['Zanahoria', 90], ['Lechuga', 60], ['Brócoli', 100], ['Quinua', 150], ['Cebada', 160], ['Arveja', 100]];

// [nombre, tipo, es agroquímico, días de carencia]  (valores de demostración)
const INSUMOS = [
  ['Humus de lombriz', 'FERTILIZANTE', 0, 0],
  ['Abono foliar', 'FERTILIZANTE', 0, 0],
  ['Semilla de maíz híbrido', 'SEMILLA', 0, 0],
  ['Azufre', 'FUNGICIDA', 1, 3],
  ['Clorotalonil', 'FUNGICIDA', 1, 10],
  ['Lambda-cihalotrina', 'PESTICIDA', 1, 14],
  ['Imidacloprid', 'PESTICIDA', 1, 21],
];

// [nombre, correo, rol]
const PRODUCTORES = [
  ['Carlos Mena', 'productor3@bitacoraagro.com'],
  ['Ana Guamán', 'productor4@bitacoraagro.com'],
  ['Pedro Chicaiza', 'productor5@bitacoraagro.com'],
  ['Rosa Tigse', 'productor6@bitacoraagro.com'],
];
const COMPRADORES = [
  ['Supermercado El Granero', 'comprador3@bitacoraagro.com'],
  ['Hotel Casa Andina', 'comprador4@bitacoraagro.com'],
  ['Restaurante Sabores del Valle', 'comprador5@bitacoraagro.com'],
  ['Juan Torres', 'comprador6@bitacoraagro.com'],
];

// [productor, nombre, ubicación, hectáreas, % de desecho]
const PARCELAS = [
  ['carlos', 'La Primavera', 'Ambato, Tungurahua', 4, 6],
  ['carlos', 'Los Pinos', 'Pelileo, Tungurahua', 1.8, 9.5],
  ['ana', 'Santa Rosa', 'Riobamba, Chimborazo', 5, 4],
  ['ana', 'El Cóndor', 'Guano, Chimborazo', 2, 7.5],
  ['pedro', 'Cayambe Alto', 'Cayambe, Pichincha', 3.5, 5],
  ['rosa', 'Pujilí Verde', 'Pujilí, Cotopaxi', 1.5, 14],
  ['luis', 'El Retiro', 'Otavalo, Imbabura', 2, 10],
  ['maria', 'Valle Hermoso', 'Saquisilí, Cotopaxi', 1.2, 6.5],
];

// Lotes: [código, cultivo, parcela, días desde la siembra, estado, labores, cosecha, calificaciones]
//   labor    = [tipo, díasAtrás, descripción, cantidad, insumo|null]
//   cosecha  = [díasAtrás, kg, calidad]            (solo si está COSECHADO)
//   califica = [puntaje, comentario, comprador]    (solo si está COSECHADO)
const LOTES = [
  ['L-0006', 'Brócoli', 'La Primavera', 130, 'COSECHADO',
    [['ABONADO', 110, 'Abonado con humus', 30, 'Humus de lombriz'], ['FUMIGACION', 70, 'Control de hongos', 1.5, 'Clorotalonil'], ['RIEGO', 60, 'Riego por aspersión', 4, null]],
    [30, 900, 'Primera'],
    [[5, 'Brócoli fresco, llegó a tiempo.', 'gra'], [4, 'Buena calidad.', 'cas'], [5, 'Excelente.', 'sab']]],
  ['L-0007', 'Zanahoria', 'Los Pinos', 120, 'COSECHADO',
    [['ABONADO', 100, 'Abonado de fondo', 20, 'Urea'], ['DESHIERBE', 70, 'Deshierbe manual', null, null], ['FUMIGACION', 50, 'Control de plagas', 1, 'Lambda-cihalotrina']],
    [25, 700, 'Primera'],
    [[4, 'Zanahorias parejas.', 'gra'], [5, 'Muy dulces.', 'jua']]],
  ['L-0008', 'Lechuga', 'Los Pinos', 35, 'ACTIVO',
    [['RIEGO', 20, 'Riego por goteo', 2, null], ['ABONADO', 15, 'Abono foliar', 3, 'Abono foliar']]],
  ['L-0009', 'Papa', 'La Primavera', 70, 'ACTIVO',
    [['ABONADO', 50, 'Abonado de cobertura', 25, 'Urea'], ['FUMIGACION', 5, 'Control de tizón', 2, 'Mancozeb']]],   // aún en carencia
  ['L-0010', 'Quinua', 'Santa Rosa', 190, 'COSECHADO',
    [['ABONADO', 160, 'Abonado orgánico', 50, 'Compost orgánico'], ['DESHIERBE', 100, 'Deshierbe manual', null, null]],
    [40, 1500, 'Primera'],
    [[5, 'La mejor quinua que hemos probado.', 'cas'], [5, 'Muy buen proveedor.', 'gra'], [4, 'Buen producto.', 'hac']]],
  ['L-0011', 'Cebada', 'El Cóndor', 200, 'COSECHADO',
    [['ABONADO', 170, 'Abonado de fondo', 60, 'Urea'], ['FUMIGACION', 120, 'Control de roya', 2, 'Azufre']],
    [45, 2200, 'Segunda'],
    [[4, 'Cumplió con el volumen.', 'gra'], [3, 'Algo de humedad, pero aceptable.', 'mer']]],
  ['L-0012', 'Arveja', 'Santa Rosa', 110, 'COSECHADO',
    [['RIEGO', 80, 'Riego por surcos', 3, null], ['FUMIGACION', 60, 'Control de pulgón', 1.2, 'Imidacloprid']],
    [15, 600, 'Primera'],
    [[5, 'Arveja tierna.', 'sab'], [4, 'Buena.', 'jua']]],
  ['L-0013', 'Quinua', 'Santa Rosa', 45, 'ACTIVO',
    [['ABONADO', 30, 'Abonado con humus', 40, 'Humus de lombriz']]],
  ['L-0014', 'Maíz', 'El Cóndor', 80, 'ACTIVO',
    [['ABONADO', 55, 'Abonado de fondo', 35, 'Urea'], ['FUMIGACION', 25, 'Control de gusano cogollero', 1.5, 'Lambda-cihalotrina']]],
  ['L-0015', 'Fresa', 'Cayambe Alto', 100, 'COSECHADO',
    [['ABONADO', 80, 'Abonado con compost', 15, 'Compost orgánico'], ['FUMIGACION', 40, 'Control de oídio', 0.8, 'Azufre']],
    [8, 350, 'Primera'],
    [[5, 'Fresas dulces y firmes.', 'cas']]],
  ['L-0016', 'Tomate riñón', 'Cayambe Alto', 140, 'COSECHADO',
    [['RIEGO', 110, 'Riego por goteo', 5, null], ['ABONADO', 90, 'Abono foliar', 4, 'Abono foliar'], ['FUMIGACION', 70, 'Control de hongos', 2, 'Clorotalonil']],
    [18, 1000, 'Primera'],
    [[4, 'Buen tomate.', 'hac'], [5, 'Excelente calibre.', 'mer'], [4, 'Todo bien.', 'gra'], [5, 'Perfectos.', 'sab']]],
  ['L-0017', 'Fresa', 'Cayambe Alto', 40, 'ACTIVO',
    [['ABONADO', 25, 'Abonado con humus', 10, 'Humus de lombriz']]],
  ['L-0018', 'Fréjol', 'Pujilí Verde', 30, 'ACTIVO',
    [['ABONADO', 20, 'Abonado con compost', 12, 'Compost orgánico']]],
  ['L-0019', 'Lechuga', 'Pujilí Verde', 90, 'COSECHADO',
    [['RIEGO', 70, 'Riego por aspersión', 2, null]],
    [28, 400, 'Tercera'], []],
  ['L-0020', 'Papa', 'El Retiro', 55, 'ACTIVO',
    [['ABONADO', 40, 'Abonado de cobertura', 20, 'Urea'], ['RIEGO', 20, 'Riego por surcos', 3, null]]],
  ['L-0021', 'Fresa', 'Valle Hermoso', 95, 'COSECHADO',
    [['ABONADO', 75, 'Abonado con humus', 10, 'Humus de lombriz'], ['FUMIGACION', 50, 'Control de oídio', 0.6, 'Azufre']],
    [6, 300, 'Primera'],
    [[4, 'Buena fresa.', 'jua']]],
];

// Ofertas: [lote, precio por kg, kg ofrecidos, % de adelanto]
// (L-0019 y L-0020 quedan SIN oferta para poder demostrar "Publicar oferta")
const OFERTAS = [
  ['L-0006', 0.8, 900, 30], ['L-0007', 0.4, 700, 30], ['L-0010', 2.2, 1500, 30], ['L-0011', 0.35, 2200, 30],
  ['L-0012', 1.1, 600, 30], ['L-0015', 1.6, 350, 30], ['L-0016', 0.85, 1000, 30], ['L-0021', 1.7, 300, 30],
  ['L-0008', 0.45, 500, 20], ['L-0009', 0.5, 1800, 30], ['L-0013', 2.3, 1200, 25],
  ['L-0014', 0.5, 1500, 30], ['L-0017', 1.65, 400, 30], ['L-0018', 1.7, 450, 40],
];

// Ventas: [lote, comprador, kg, díasAtrás, estado, cancelada_por]
const VENTAS = [
  ['L-0006', 'gra', 300, 20, 'COMPLETADA'], ['L-0006', 'cas', 200, 12, 'COMPLETADA'], ['L-0006', 'sab', 150, 5, 'COMPLETADA'], ['L-0006', 'hac', 100, 1, 'PENDIENTE'],
  ['L-0007', 'gra', 250, 18, 'COMPLETADA'], ['L-0007', 'jua', 50, 10, 'COMPLETADA'], ['L-0007', 'mer', 100, 8, 'CANCELADA', 'COMPRADOR'],
  ['L-0010', 'cas', 400, 30, 'COMPLETADA'], ['L-0010', 'hac', 300, 9, 'COMPLETADA'], ['L-0010', 'sab', 200, 2, 'PENDIENTE'],
  ['L-0011', 'gra', 1000, 35, 'COMPLETADA'], ['L-0011', 'mer', 600, 28, 'COMPLETADA'],
  ['L-0012', 'sab', 200, 8, 'COMPLETADA'], ['L-0012', 'jua', 30, 6, 'COMPLETADA'], ['L-0012', 'cas', 150, 1, 'PENDIENTE'],
  ['L-0015', 'cas', 100, 4, 'COMPLETADA'], ['L-0015', 'jua', 20, 3, 'CANCELADA', 'PRODUCTOR'],
  ['L-0016', 'hac', 250, 12, 'COMPLETADA'], ['L-0016', 'mer', 300, 10, 'COMPLETADA'], ['L-0016', 'gra', 200, 7, 'COMPLETADA'],
  ['L-0021', 'jua', 40, 3, 'COMPLETADA'],
];

// Reservas: [lote, comprador, kg, díasAtrás, estado, cancelada_por]
const RESERVAS = [
  ['L-0008', 'sab', 100, 5, 'RESERVADA'], ['L-0008', 'gra', 150, 3, 'RESERVADA'],
  ['L-0009', 'cas', 600, 10, 'RESERVADA'], ['L-0009', 'hac', 300, 8, 'CANCELADA', 'COMPRADOR'],
  ['L-0013', 'mer', 200, 12, 'RESERVADA'], ['L-0013', 'cas', 300, 6, 'RESERVADA'],
  ['L-0014', 'gra', 400, 9, 'RESERVADA'], ['L-0014', 'jua', 50, 2, 'RESERVADA'],
  ['L-0017', 'hac', 80, 4, 'RESERVADA'], ['L-0017', 'sab', 60, 3, 'CANCELADA', 'PRODUCTOR'],
  ['L-0018', 'cas', 100, 7, 'RESERVADA'],
];

// Reservas ya CUMPLIDAS (se hicieron con el lote sembrado y se convirtieron en venta):
// [lote, comprador, kg, díasAtrás en que se reservó, díasAtrás en que se cumplió]
const CUMPLIDAS = [
  ['L-0010', 'gra', 300, 70, 38],
  ['L-0016', 'sab', 150, 60, 17],
];

function sembrarExtra(db) {
  if (db.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE correo = 'productor3@bitacoraagro.com'").get().n > 0) return false;

  const hoy = hoyISO();
  const hace = (dias) => sumarDias(hoy, -dias);
  const hora = (dias) => `${hace(dias)} 10:00:00`;
  const dinero = (n) => Math.round(n * 100) / 100;
  const hash = (p) => bcrypt.hashSync(p, 10);
  const id = (sql, ...p) => db.prepare(sql).get(...p).id;

  db.transaction(() => {
    const insCultivo = db.prepare('INSERT INTO cultivos (nombre, ciclo_dias) VALUES (?, ?)');
    for (const [n, d] of CULTIVOS) insCultivo.run(n, d);
    const insInsumo = db.prepare('INSERT INTO insumos (nombre, tipo, es_agroquimico, dias_carencia) VALUES (?, ?, ?, ?)');
    for (const [n, t, a, d] of INSUMOS) insInsumo.run(n, t, a, d);

    // Usuarios (claves de demostración: Productor123* y Comprador123*)
    const insUsuario = db.prepare('INSERT INTO usuarios (nombre, correo, password_hash, rol) VALUES (?, ?, ?, ?)');
    const usuario = {
      maria: id("SELECT id FROM usuarios WHERE correo = 'productor@bitacoraagro.com'"),
      luis: id("SELECT id FROM usuarios WHERE correo = 'productor2@bitacoraagro.com'"),
      hac: id("SELECT id FROM usuarios WHERE correo = 'comprador@bitacoraagro.com'"),
      mer: id("SELECT id FROM usuarios WHERE correo = 'comprador2@bitacoraagro.com'"),
    };
    const clavesP = ['carlos', 'ana', 'pedro', 'rosa'];
    PRODUCTORES.forEach(([n, c], i) => { usuario[clavesP[i]] = insUsuario.run(n, c, hash('Productor123*'), 'PRODUCTOR').lastInsertRowid; });
    const clavesC = ['gra', 'cas', 'sab', 'jua'];
    COMPRADORES.forEach(([n, c], i) => { usuario[clavesC[i]] = insUsuario.run(n, c, hash('Comprador123*'), 'COMPRADOR').lastInsertRowid; });

    const insParcela = db.prepare('INSERT INTO parcelas (nombre, ubicacion, hectareas, usuario_id, porcentaje_desecho) VALUES (?, ?, ?, ?, ?)');
    const parcela = {
      'El Mirador': id("SELECT id FROM parcelas WHERE nombre = 'El Mirador'"), 'La Esperanza': id("SELECT id FROM parcelas WHERE nombre = 'La Esperanza'"),
      'San Juan': id("SELECT id FROM parcelas WHERE nombre = 'San Juan'"),
    };
    for (const [dueno, n, u, ha, desecho] of PARCELAS) parcela[n] = insParcela.run(n, u, ha, usuario[dueno], desecho).lastInsertRowid;

    const insLote = db.prepare('INSERT INTO lotes (codigo, fecha_siembra, estado, parcela_id, cultivo_id) VALUES (?, ?, ?, ?, ?)');
    const insLabor = db.prepare('INSERT INTO labores (tipo, fecha, descripcion, cantidad, lote_id, insumo_id) VALUES (?, ?, ?, ?, ?, ?)');
    const insCosecha = db.prepare('INSERT INTO cosechas (fecha, cantidad_kg, calidad, lote_id) VALUES (?, ?, ?, ?)');
    const insCalif = db.prepare('INSERT INTO calificaciones (puntaje, comentario, lote_id, comprador_id) VALUES (?, ?, ?, ?)');
    const lote = {};
    for (const [codigo, cult, parc, siembra, estado, labores, cosecha, califs] of LOTES) {
      const cultivoId = id('SELECT id FROM cultivos WHERE nombre = ?', cult);
      // El lote se crea ACTIVO, se le cargan las labores y recién después se cierra con la cosecha
      lote[codigo] = insLote.run(codigo, hace(siembra), 'ACTIVO', parcela[parc], cultivoId).lastInsertRowid;
      for (const [tipo, dias, desc, cant, ins] of labores) {
        insLabor.run(tipo, hace(dias), desc, cant, lote[codigo], ins ? id('SELECT id FROM insumos WHERE nombre = ?', ins) : null);
      }
      if (estado === 'COSECHADO') {
        const fechaCosecha = hace(cosecha[0]);
        if (fechaCosecha < fechaLiberacion(db, lote[codigo]).fecha) throw new Error(`Seed extra: ${codigo} se cosecha antes de terminar la carencia.`);
        insCosecha.run(fechaCosecha, cosecha[1], cosecha[2], lote[codigo]);
        db.prepare("UPDATE lotes SET estado = 'COSECHADO' WHERE id = ?").run(lote[codigo]);
        generarCertificado(db, lote[codigo], hace(cosecha[0] - 1)); // hash SHA-256 real del historial
        for (const [puntaje, comentario, comprador] of califs) insCalif.run(puntaje, comentario, lote[codigo], usuario[comprador]);
      }
    }

    // ---------- Mercado ----------
    const insOferta = db.prepare('INSERT INTO ofertas (lote_id, precio_kg, kg_total, adelanto_pct) VALUES (?, ?, ?, ?)');
    const oferta = {};
    const pct = {};
    for (const [codigo, precio, kg, p] of OFERTAS) { oferta[codigo] = insOferta.run(lote[codigo], precio, kg, p).lastInsertRowid; pct[codigo] = p; }
    const precioDe = Object.fromEntries(OFERTAS.map((o) => [o[0], o[1]]));

    const insReserva = db.prepare('INSERT INTO reservas (oferta_id, comprador_id, kg, precio_kg, adelanto, estado, cancelada_por, creada_en, cerrada_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const insVenta = db.prepare(`INSERT INTO ventas (oferta_id, comprador_id, reserva_id, kg, precio_kg, total, adelanto, estado, cancelada_por, creada_en, cerrada_en)
                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const adelantoDe = (cod, kg) => dinero(kg * precioDe[cod] * pct[cod] / 100);

    for (const [cod, comp, kg, dias, estado, por] of VENTAS) {
      insVenta.run(oferta[cod], usuario[comp], null, kg, precioDe[cod], dinero(kg * precioDe[cod]), 0, estado, por || null, hora(dias), estado === 'PENDIENTE' ? null : hora(dias - 1));
    }
    for (const [cod, comp, kg, dias, estado, por] of RESERVAS) {
      insReserva.run(oferta[cod], usuario[comp], kg, precioDe[cod], adelantoDe(cod, kg), estado, por || null, hora(dias), estado === 'RESERVADA' ? null : hora(dias - 1));
    }
    for (const [cod, comp, kg, diasReserva, diasCumplida] of CUMPLIDAS) {
      const ad = adelantoDe(cod, kg);
      const r = insReserva.run(oferta[cod], usuario[comp], kg, precioDe[cod], ad, 'CUMPLIDA', null, hora(diasReserva), hora(diasCumplida)).lastInsertRowid;
      insVenta.run(oferta[cod], usuario[comp], r, kg, precioDe[cod], dinero(kg * precioDe[cod]), ad, 'COMPLETADA', null, hora(diasCumplida), hora(diasCumplida - 1));
    }
  })();
  return true;
}

module.exports = { sembrarExtra };
