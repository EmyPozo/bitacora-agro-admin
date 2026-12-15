// BitácoraAgro Admin - ayudas de interfaz.
// IMPORTANTE: nada de esto es una validación de seguridad; el servidor valida todo otra vez.
(function () {
  'use strict';

  // 0) En el celular cada fila de tabla se ve como tarjeta: copiamos el título de la columna a cada celda
  document.querySelectorAll('table.table').forEach(function (tabla) {
    var titulos = Array.prototype.map.call(tabla.querySelectorAll('thead th'), function (th) { return th.textContent.trim(); });
    tabla.querySelectorAll('tbody tr').forEach(function (fila) {
      Array.prototype.forEach.call(fila.children, function (celda, i) {
        if (celda.tagName === 'TD' && !celda.hasAttribute('data-label') && titulos[i] && celda.colSpan === 1) celda.setAttribute('data-label', titulos[i]);
      });
    });
  });

  // 1) Dropdown en cascada (por ejemplo Productor -> Parcela)
  document.querySelectorAll('select[data-dep-url]').forEach(function (hijo) {
    var padre = document.getElementById(hijo.dataset.parent);
    var estado = document.querySelector('[data-estado-para="' + hijo.name + '"]');
    if (!padre) return;
    var pedido = 0;

    function mensaje(txt) { if (estado) estado.textContent = txt; }

    function cargar(valorAnterior) {
      var valorPadre = padre.value;
      hijo.innerHTML = '<option value="">Selecciona...</option>';
      if (!valorPadre) { hijo.disabled = true; mensaje('Primero elige la opción anterior.'); return; }

      var numero = ++pedido;
      hijo.disabled = true;
      mensaje('Cargando...');
      fetch(hijo.dataset.depUrl.replace(':id', encodeURIComponent(valorPadre)), { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (lista) {
          if (numero !== pedido) return; // llegó una respuesta vieja: se ignora
          lista.forEach(function (o) {
            var op = document.createElement('option');
            op.value = o.valor;
            op.textContent = o.etiqueta; // textContent: evita inyectar HTML
            if (valorAnterior && String(o.valor) === String(valorAnterior)) op.selected = true;
            hijo.appendChild(op);
          });
          hijo.disabled = false;
          mensaje(lista.length === 1 ? '1 opción disponible.' : lista.length + ' opciones disponibles.');
        })
        .catch(function () { if (numero === pedido) { hijo.disabled = true; mensaje('No se pudo cargar. Recarga la página.'); } });
    }

    padre.addEventListener('change', function () { cargar(''); });
    if (!padre.value) { hijo.disabled = true; mensaje('Primero elige la opción anterior.'); }
    // Al deshabilitar un select no se envía: se reactiva justo antes de enviar para que el servidor lo reciba y lo valide
    if (hijo.form) hijo.form.addEventListener('submit', function () { hijo.disabled = false; });
  });

  // 2) Modal de eliminar: rellena nombre y destino
  var modal = document.getElementById('modalEliminar');
  if (modal) {
    modal.addEventListener('show.bs.modal', function (ev) {
      var boton = ev.relatedTarget;
      if (!boton) return;
      document.getElementById('formEliminar').action = boton.dataset.action;
      document.getElementById('nombreEliminar').textContent = '«' + boton.dataset.nombre + '»';
    });
  }

  // 3) Confirmación antes de borrar (formularios con data-confirmar) y botones de imprimir
  document.querySelectorAll('form[data-confirmar]').forEach(function (f) {
    f.addEventListener('submit', function (ev) { if (!window.confirm(f.dataset.confirmar)) ev.preventDefault(); });
  });
  document.querySelectorAll('[data-imprimir]').forEach(function (b) {
    b.addEventListener('click', function () { window.print(); });
  });

  // 4) Total y adelanto en vivo al escribir los kg (compra y reserva)
  document.querySelectorAll('input[data-precio]').forEach(function (inp) {
    var precio = parseFloat(inp.dataset.precio);
    var pct = parseFloat(inp.dataset.pct || '0');
    var total = document.querySelector(inp.dataset.total);
    var adel = inp.dataset.adelanto ? document.querySelector(inp.dataset.adelanto) : null;
    function fmt(n) { return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function calc() {
      var kg = parseFloat(String(inp.value).replace(',', '.')) || 0;
      if (total) total.textContent = fmt(kg * precio);
      if (adel) adel.textContent = fmt(kg * precio * pct / 100);
    }
    inp.addEventListener('input', calc);
    calc();
  });
})();
