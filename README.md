# 🌱 BitácoraAgro

Sistema de **trazabilidad agrícola** para pequeños productores. El productor registra su producción (parcelas → lotes → labores → cosecha) y el sistema genera un **certificado con código SHA-256 y QR**. Cualquier persona escanea el QR, ve el historial completo y comprueba que **nadie lo modificó**. Los compradores registrados **califican** al productor y construyen su reputación.

Además tiene un **mercado**: el productor publica sus lotes, el comprador **compra** lotes ya cosechados o **reserva** la cosecha que viene pagando un **adelanto**, y un **ranking de productores** se calcula con las ventas exitosas, las calificaciones y las reservas.

Hecho con arquitectura **MVC**. Es responsive (computador, tablet y celular desde el navegador).

| Mercado | Ranking de productores |
|---|---|
| ![Mercado](docs/mercado.png) | ![Ranking](docs/ranking.png) |

| Inicio de sesión | Panel del productor |
|---|---|
| ![Login](docs/login.png) | ![Productor](docs/productor-inicio.png) |

🔗 **Sitio desplegado:** _(pega aquí la URL de Render)_
🎥 **Video explicativo:** _(pega aquí el enlace de Loom/YouTube)_

---

## 👥 Roles

| Rol | Qué puede hacer |
|---|---|
| **Administrador** | Gestiona usuarios, cultivos e insumos (con sus días de carencia), y también parcelas, lotes y labores. Ve las estadísticas generales y **supervisa el mercado** (ofertas, ventas y reservas de todos, solo lectura). |
| **Productor** | CRUD de sus parcelas · crea lotes en sus parcelas · registra, edita y borra labores mientras el lote esté activo · registra la cosecha · genera el certificado con QR · ve su reporte por rango de fechas · ve sus calificaciones y su reputación · **publica ofertas** de sus lotes (precio, kg y % de adelanto) · confirma o cancela compras · cumple o cancela reservas · ve su posición en el ranking · su reporte incluye **ventas e ingresos**. |
| **Comprador** | Consulta sin iniciar sesión (QR o código) · se registra e inicia sesión · **compra** lotes cosechados con certificado · **reserva** lotes sembrados pagando un adelanto · ve y cancela sus compras y reservas · califica un lote certificado **una sola vez** (1 a 5 estrellas + comentario opcional) · ve sus calificaciones. |
| **Visitante** (sin cuenta) | Ve el mercado y el ranking, abre la página pública `/t/CÓDIGO` y verifica el certificado. No ve datos personales. |

---

## 🔄 Cómo funciona el core (reglas del Documento de Análisis)

| # | Regla | Cómo se aplica | Dónde está |
|---|---|---|---|
| a | **Validar labores** | Solo si el lote está **activo**, la fecha no es anterior a la siembra ni posterior a hoy; abonado y fumigación exigen insumo | `validarLabor` |
| b | **Fecha de liberación** | = mayor `fecha de la labor + días de carencia` entre las labores con agroquímico (sin agroquímicos: la siembra) | `fechaLiberacion` |
| c | **Validar la cosecha** | Si la fecha es anterior a la liberación se **rechaza y dice cuántos días faltan**. Si es válida, se registra y el lote se **cierra** (sus labores quedan bloqueadas) | `validarCosecha`, `registrarCosecha` |
| d | **Certificado** | Hash **SHA-256** del historial (código, cultivo, parcela, siembra, labores ordenadas y cosecha) + **código público único** `BA-XXXX-XXXX` + **QR** | `generarCertificado` |
| e | **Verificación pública** | La página pública **recalcula el hash en ese momento**: «Verificado» si coincide o **alerta roja** si alguien cambió la base de datos | `verificarCertificado` |
| f | **Calificación y reputación** | Solo comprador registrado, solo lotes con certificado, una vez por lote. Reputación = suma de puntajes / total (sin calificaciones: «No disponible»). El productor **no puede editar ni borrar** calificaciones | `validarCalificacion`, `reputacionProductor` |
| g | **Reportes y estadísticas** | Por rango de fechas: del productor (lotes, kg, labores, promedio) y globales del administrador (lotes, kg, por cultivo, ranking, promedio) más ventas, ingresos, reservas y adelantos del mercado | `estadisticas.js`, `resumenMercado` |

Todas estas reglas viven en **un solo archivo**, `src/core/reglas.js`, y se ejecutan en el servidor.

**Reglas de acceso:** cada productor solo ve y modifica **sus** parcelas, lotes, labores y certificados (si pide el id de otro, responde 404) · un lote solo se crea en una parcela propia · el certificado solo existe para lotes cosechados · la página pública muestra solo el nombre corto del productor («María P.»), nunca correo ni datos personales.

| Cosecha bloqueada por carencia | Certificado con QR |
|---|---|
| ![Bloqueo](docs/cosecha-bloqueada.png) | ![QR](docs/certificado-qr.png) |

| Página pública (celular) | Si alguien altera los datos |
|---|---|
| ![Pública](docs/publica-movil.png) | ![Alerta](docs/publica-alerta.png) |

---

## 🛒 Mercado: compra, reserva con adelanto y ranking (core comercial)

Todo vive en `src/core/mercado.js` (reglas) y `src/controllers/mercado.js` (pantallas). Los pagos son **simulados**: el sistema registra montos y estados, no cobra de verdad.

| Regla | Cómo funciona |
|---|---|
| **Oferta** | El productor publica **una oferta por lote**: precio por kg, kg ofrecidos y % de adelanto (10 a 100, por defecto 30). Un lote cosechado solo se ofrece si tiene **certificado**, y no se pueden ofrecer más kg que los cosechados. Puede pausarla o editarla. |
| **Stock disponible** | `kg ofrecidos − compras pendientes y completadas − reservas vigentes`. Se recalcula en cada compra o reserva, así que no se vende dos veces lo mismo. |
| **Compra** | Solo un **comprador**, solo lotes **cosechados** con certificado cuya verificación SHA-256 siga correcta. Queda **Pendiente** (aparta los kg) hasta que el productor **confirma la entrega** → **Completada**. Cualquiera de los dos puede cancelarla mientras esté pendiente y los kg vuelven al stock. |
| **Reserva con adelanto** | Solo lotes **sembrados** (cosecha futura). `adelanto = kg × precio × % de adelanto`. Queda **Reservada** y aparta los kg. |
| **Cumplir una reserva** | Cuando el productor registra la cosecha, pulsa **Cumplir**: la reserva pasa a **Cumplida** y se crea una venta **Completada** (el stock no cambia). |
| **Cancelar una reserva** | Si cancela el **comprador**, el adelanto **no se devuelve**. Si cancela el **productor**, el adelanto **se devuelve**. Los kg vuelven al stock. |
| **Cosecha vs. compromisos** | La cosecha **no puede ser menor** que los kg ya reservados o vendidos, y la oferta se ajusta para no superar lo cosechado. |
| **Ranking** | `puntaje = 100 × (0.4 × ventas/máx + 0.4 × promedio/5 + 0.2 × reservas/máx)`. Ventas = compras **completadas** (incluye reservas cumplidas); promedio = calificaciones de compradores (sin calificaciones aporta 0); reservas = reservas no canceladas. Se compara contra el mejor productor. Empate → gana quien tiene más ventas. |

Los pesos 40 / 40 / 20 se cambian en un solo lugar: `PESOS_RANKING` en `src/core/mercado.js`.

### Desecho por parcela
Cada parcela tiene un **porcentaje de desecho** (columna `porcentaje_desecho` de la tabla `parcelas`, con los valores escritos en `src/db/seed.js` y `src/db/seed-extra.js`). El reporte (productor: menú **Desecho**; administrador: **Reportes → Desecho por parcela**) muestra por parcela los kg cosechados y los kg de desecho: `kg de desecho = kg cosechados × % / 100`. Está en `src/controllers/desecho.js` y `src/views/desecho.ejs`. Para cargar los porcentajes en una base ya creada, borra la carpeta `data/`.

![Desecho](docs/desecho.png)

**Seguridad del mercado:** el comprador siempre sale de la sesión (nunca del formulario) · un productor solo ve, edita y confirma lo suyo (si pide el id de otro, 404) · un productor no puede comprar ni reservar · todos los POST llevan token CSRF · la página pública muestra solo nombres cortos.

| Detalle de oferta | Ventas del productor |
|---|---|
| ![Oferta](docs/oferta.png) | ![Ventas](docs/productor-ventas.png) |

| Reservas del comprador | Mercado en el celular |
|---|---|
| ![Reservas](docs/comprador-reservas.png) | ![Móvil](docs/movil-mercado.png) |

---

## ✅ Requisitos del deber (administración MVC)

### 1. Validaciones en el Back-End de datos sensibles
El servidor valida **siempre antes de guardar**, no solo el JavaScript del navegador:

| Dato sensible | Reglas que aplica el servidor | Dónde está |
|---|---|---|
| **Días de carencia** del insumo (seguridad alimentaria) | Un agroquímico debe tener entre 1 y 365 días; pesticidas, fungicidas y herbicidas deben marcarse como agroquímico; solo enteros | `src/catalogos/insumos.js` |
| **Fecha de la labor** (integridad del historial) | Fecha real; no anterior a la siembra; no posterior a hoy; lote activo; abonado y fumigación exigen insumo | `src/core/reglas.js` |
| **Credenciales** (correo y contraseña) | Correo válido y único; contraseña de 8+ caracteres con mayúsculas, minúsculas y números; se guarda con bcrypt | `src/lib/validators.js` |

Si algo no cumple, el servidor responde **422** y no guarda nada, aunque alguien salte el formulario (por ejemplo con `fetch` desde la consola).

| Días de carencia | Fecha de la labor |
|---|---|
| ![Carencia](docs/validacion-carencia.png) | ![Fecha](docs/validacion-fecha-labor.png) |

### 2. Dropdowns para referencias a otras tablas, y en cascada
Ningún campo que apunta a otra tabla es un input libre: todos son `<select>` cargados desde la base de datos.

- **Cascada Productor → Parcela** al crear un lote como administrador: al elegir el productor, el dropdown de parcelas carga **solo las de ese productor** (`GET /admin/api/productores/:id/parcelas`).
- **El servidor no confía en el dropdown:** comprueba que cada id exista y que la parcela pertenezca al productor elegido; si no, responde 422.

![Cascada](docs/cascada-productor-parcela.png)

### 3. Git + README + Deploy
Código versionado en Git, este README y despliegue en Render (secciones al final).

---

## 🧱 Arquitectura MVC

| Capa | Dónde está | Qué hace |
|---|---|---|
| **Modelo** | `src/db/` (esquema, conexión, datos de prueba), `src/core/reglas.js` (reglas del core), `src/core/mercado.js` (ofertas, compras, reservas y ranking) y `src/catalogos/` (reglas de cada módulo del administrador) | Datos y reglas de negocio |
| **Vista** | `src/views/` (EJS) + `public/` (CSS/JS) | Páginas HTML con Bootstrap 5, responsivas |
| **Controlador** | `src/controllers/` | `auth` (login y registro), `productor`, `comprador`, `publico` (QR y calificar), `mercado` (mercado y ranking), `adminMercado` (supervisión del admin), `dashboard` y `crud` (administración), `estadisticas` |

```
bitacora-agro/
├── src/
│   ├── app.js               # Fastify: sesión, CSRF, permisos por rol
│   ├── server.js            # Arranque
│   ├── menus.js             # Menú de cada rol
│   ├── core/reglas.js       # ⭐ Reglas del core (labores, carencia, cosecha, hash, calificaciones)
│   ├── core/mercado.js      # ⭐ Mercado: ofertas, compras, reservas con adelanto y ranking
│   ├── controllers/         # auth, productor, comprador, publico, mercado, adminMercado, desecho (reporte de desecho por parcela), dashboard, crud, estadisticas
│   ├── catalogos/           # Módulos del administrador (usuarios, cultivos, insumos, parcelas, lotes, labores)
│   ├── db/                  # schema.sql, index.js, seed.js y seed-extra.js (datos de prueba)
│   ├── lib/                 # validators.js, vistas.js (ayudas de plantillas)
│   └── views/               # layouts, productor/, comprador/, publico/, crud/
├── public/                  # css/app.css y js/app.js
├── scripts/alterar-lote.js  # Demostración: simular que alguien altera la base de datos
├── test/                    # 86 pruebas automáticas
├── docs/                    # Capturas
├── render.yaml              # Configuración de despliegue
└── package.json
```

## 🛠️ Tecnologías

Node.js 22+ · Fastify 5 · SQLite (better-sqlite3) · EJS · Bootstrap 5 · bcryptjs · qrcode · `node:test`

## 🔐 Seguridad incluida

- Contraseñas con **bcrypt**; sesión con cookie `HttpOnly` y `SameSite`; la sesión se regenera al iniciar sesión.
- **Token CSRF** en todos los formularios.
- **Permisos por rol:** cada zona (`/admin`, `/productor`, `/comprador`) solo admite su rol, y el rol se vuelve a comprobar en la base de datos en cada petición (si desactivan al usuario, pierde el acceso al instante).
- **Cada productor solo accede a lo suyo** (si pide el id de otro, 404).
- Límite de intentos de login (5 fallos → bloqueo de 15 minutos). El administrador **no** se puede auto-registrar.
- Consultas SQL parametrizadas (sin inyección SQL) y salida HTML escapada (sin XSS).
- **Integridad referencial:** no se puede borrar lo que otros registros usan (mensaje amigable).
- **Integridad del certificado:** hash SHA-256 verificado en cada visita a la página pública.

![Integridad referencial](docs/integridad-referencial.png)

## 📊 Estadísticas y reportes

El administrador ve la producción general por rango de fechas (lotes cosechados, kg, producción por cultivo, ranking de productores y calificación promedio) y el movimiento del mercado (ventas completadas, ingresos, reservas vigentes y adelantos). Cada productor ve **su propio reporte** con el mismo filtro, con sus ventas e ingresos, y puede imprimirlo. El administrador además tiene la pantalla **Mercado** para revisar todas las ofertas, ventas y reservas.

![Estadísticas](docs/estadisticas.png)

| Supervisión del mercado (admin) | Reporte del productor |
|---|---|
| ![Admin mercado](docs/admin-mercado.png) | ![Reporte](docs/productor-reporte.png) |

## ▶️ Ejecutar en tu computador

Requisitos: **Node.js 22 o superior** (`node -v` para comprobarlo).

```bash
npm install
npm start
```

Abre <http://localhost:3000>. La primera vez se crea la base de datos (`data/bitacora.db`) con **datos de prueba**.

| Rol | Correo | Contraseña |
|---|---|---|
| Administrador | `admin@bitacoraagro.com` | `Admin123*` |
| Productor 1 (María Pérez) | `productor@bitacoraagro.com` | `Productor123*` |
| Productor 2 (Luis Andrade) | `productor2@bitacoraagro.com` | `Productor123*` |
| Comprador 1 | `comprador@bitacoraagro.com` | `Comprador123*` |
| Comprador 2 | `comprador2@bitacoraagro.com` | `Comprador123*` |
| Productores 3 a 6 (Carlos Mena, Ana Guamán, Pedro Chicaiza, Rosa Tigse) | `productor3@…` a `productor6@bitacoraagro.com` | `Productor123*` |
| Compradores 3 a 6 (Supermercado El Granero, Hotel Casa Andina, Sabores del Valle, Juan Torres) | `comprador3@…` a `comprador6@bitacoraagro.com` | `Comprador123*` |

**Datos de prueba incluidos:** 6 productores, 6 compradores, 12 cultivos, 13 insumos, 11 parcelas, 21 lotes (cosechados con certificado, sembrados listos para cosechar y sembrados todavía en carencia), 19 ofertas, ventas completadas, pendientes y canceladas, reservas vigentes, canceladas y cumplidas, y calificaciones. Rosa Tigse no tiene ventas ni ofertas a propósito, para poder demostrar «Publicar oferta». Los datos están en `src/db/seed.js` (base) y `src/db/seed-extra.js` (extra); los días de carencia de los insumos son valores de demostración.

Para empezar de cero, borra la carpeta `data/` y vuelve a ejecutar `npm start`. Modo desarrollo (reinicia solo al guardar): `npm run dev`.

### 🎬 Guía rápida para probarlo (y para el video)

1. **Productor:** entra como `productor@…`. En **Lotes** abre **L-0005 (Fréjol)**: aplicó Glifosato hace 2 días (21 de carencia) → el cuadro dice *«Faltan 19 días»*. Intenta registrar la cosecha: el servidor la **rechaza** y explica por qué.
2. Abre **L-0001 (Papa)**: está **listo para cosechar**. Registra la cosecha → el lote se cierra y sus labores quedan bloqueadas.
3. En la pestaña **Certificado** pulsa **Generar certificado**: aparece el código `BA-XXXX-XXXX`, el SHA-256 y el **QR**.
4. Abre **Abrir página pública** (o escanea el QR con el celular): sale **«Verificado»**.
5. **Manipulación:** en la terminal ejecuta `npm run demo:alterar -- L-0002`, recarga la página pública de ese lote → **alerta roja**. Con `npm run demo:restaurar -- L-0002` vuelve a «Verificado».
6. **Comprador:** entra como `comprador@…` (o regístrate), abre el certificado de otro lote y **califica**. Intenta calificar de nuevo: no deja. Vuelve como productor: la **reputación** se actualizó.
7. **Comprar:** como `comprador@…` abre **Mercado** → **Maíz L-0002** → compra 50 kg. Queda *Pendiente*. Entra como `productor@…` → **Ventas → Compras** → **Confirmar entrega**.
8. **Reservar con adelanto:** como `comprador@…` abre **Papa L-0001** (cosecha futura), reserva 100 kg y mira el adelanto (30 % del total). Como productor registra la cosecha de ese lote y en **Ventas → Reservas** pulsa **Cumplir**.
9. **Ranking:** abre **Ranking** (sin iniciar sesión). Con los datos de prueba lidera Ana G. (94.3), seguida de Carlos M. (77.4) y Pedro C. (73.4); Rosa T. queda última (sin ventas). Confirma otra venta y mira cómo cambia.
10. **Administrador:** entra como `admin@…`: el **Panel** muestra ofertas, ventas e ingresos; **Mercado** lista todo (solo lectura).
11. **Reportes:** *Mi reporte* (productor) y *Estadísticas* (administrador), filtrando por fechas.

## 🧪 Pruebas

```bash
npm test
```

Hay **86 pruebas automáticas**. Cubren, entre otras: labor con fecha futura/anterior a la siembra/lote cosechado, fecha de liberación y días que faltan, cosecha rechazada por carencia, lote cerrado tras la cosecha, hash SHA-256 que **detecta cualquier alteración**, calificación única por lote, reputación, el **flujo completo** de punta a punta, que cada productor solo accede a lo suyo, permisos por rol, CSRF, límite de intentos, estadísticas, integridad referencial y XSS. Del mercado: stock disponible, compra pendiente → completada, reserva con adelanto, cancelaciones (comprador vs. productor), cumplir reservas, cosecha menor a lo reservado, compra bloqueada si el certificado fue alterado, fórmula del ranking verificada a mano y permisos, panel y reportes con datos del mercado. Del desecho: cálculo de kg de desecho verificado a mano, reporte por productor y permisos.

## ⚙️ Variables de entorno

| Variable | Para qué sirve | Por defecto |
|---|---|---|
| `PORT` | Puerto del servidor | `3000` |
| `NODE_ENV` | `production` activa cookies seguras y exige `SESSION_SECRET` | — |
| `SESSION_SECRET` | Clave para firmar la sesión (mínimo 32 caracteres) | aleatoria en desarrollo |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Administrador inicial (solo con base vacía) | `admin@bitacoraagro.com` / `Admin123*` |
| `DATABASE_PATH` | Ubicación del archivo SQLite | `data/bitacora.db` |

---

## 🌿 Subir el código a Git y GitHub

1. Crea un repositorio **vacío** en GitHub (botón **New repository**, sin README ni .gitignore).
2. En la carpeta del proyecto:

```bash
git init
git add .
git commit -m "feat: BitácoraAgro completo (certificado con QR, calificaciones, mercado, reservas y ranking)"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/bitacora-agro.git
git push -u origin main
```

Si ya tenías el repositorio de la entrega anterior, solo copia los archivos nuevos encima y ejecuta `git add .`, `git commit -m "feat: core completo"` y `git push`. El archivo `.gitignore` ya evita subir `node_modules/` y la base de datos.

## 🚀 Despliegue en Render

1. Entra a <https://render.com> e inicia sesión con tu cuenta de GitHub.
2. **New +** → **Blueprint** → elige el repositorio. Render lee `render.yaml` solo.
3. Cuando pida `ADMIN_PASSWORD`, escribe la contraseña que quieras para el administrador (mínimo 8 caracteres).
4. Pulsa **Apply**, espera a que el estado sea **Live** y abre la URL.

> ⚠️ **Plan gratuito de Render:** el servicio se «duerme» tras 15 minutos sin uso (la primera visita tarda ~50 s) y el disco es temporal: si se reinicia, la base de datos vuelve a los datos de prueba. Para uso real habría que usar un disco persistente o una base de datos administrada.
>
> 📱 **El QR usa la dirección desde la que abres el sitio.** Para que el QR funcione con el celular, genera el certificado desde la URL de Render (no desde `localhost`).

## 📝 Cambios respecto al Documento de Análisis

| Tema | Documento de análisis | Implementación | Por qué |
|---|---|---|---|
| Acceso a datos | Prisma ORM | `better-sqlite3` (SQL directo sobre SQLite) | Más simple, sin paso de generación y con despliegue más fácil. El modelo de datos es el mismo. |
| Alcance del administrador | Usuarios, cultivos, insumos y estadísticas | Además gestiona **parcelas, lotes y labores** | Permite cargar datos del core y demostrar los dropdowns relacionados y en cascada (requisito 2). |
| Mercado | No estaba en el análisis | Se agregó (ofertas, compras, reservas con adelanto y ranking) a pedido del profesor; **no cambia** el core de trazabilidad | Es el núcleo comercial del sistema. Los pagos son simulados. |
| Qué entra en el hash | Historial del lote | Incluye los **nombres** de cultivo, parcela e insumos | Si se renombra un cultivo, parcela o insumo del catálogo, los certificados que lo usan dejan de verificar. Es intencional: el historial público debe ser el mismo que se certificó. |

El modelo de datos (Usuario, Parcela, Cultivo, Insumo, Lote, Labor, Cosecha, Certificado y Calificación) es el del Diagrama Entidad-Relación del análisis, más tres tablas nuevas del mercado: `ofertas`, `reservas` y `ventas`.

---
Proyecto académico — UDLA, Ingeniería de Software.
