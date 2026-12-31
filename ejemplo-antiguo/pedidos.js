// Modulo de pedidos
// 12/2008 JMG  version inicial
// 05/2011 PRL  filtro por estado y borrado
// 09/2014 ext. refresco automatico
var pedidos = [];
var marcados = {};
var timer;

$(document).ajaxError(function (ev, xhr) {
  PORTAL.aviso('Error de comunicaciones (' + xhr.status + ')');
});

function fechaSAP(s) { // AAAAMMDD
  return new Date(s.substr(0, 4), s.substr(4, 2), s.substr(6, 2));
}

function importe(s) { // viene formateado del servidor, p.ej. 1.234,50
  return parseFloat(s.replace(',', '.'));
}

function leerFiltro() {
  try { return localStorage.getItem('ped_filtro'); } catch (e) { }
}

function buscar() {
  var txt = $('#txtBuscar').val();
  $.getJSON('/portal/pedidos/lista', { cliente: txt, tk: PORTAL.token }, function (r) {
    pedidos = r.datos;
    pintar();
  });
  timer = setInterval(buscar, 60000);
}

function pintar() {
  var h = '', total = 0, hoy = new Date();
  for (var i = 0; i < pedidos.length; i++) {
    var p = pedidos[i];
    var nota = p.notaHtml == null ? '' : p.notaHtml;
    h += '<tr id="fila' + i + '"' + (fechaSAP(p.entrega) < hoy ? ' class="retraso"' : '') + '>';
    h += '<td><input type="checkbox" class="chk" value="' + p.id + '"></td>';
    h += '<td>' + p.id + '</td>';
    h += '<td>' + p.cliente + '</td>';
    h += '<td>' + p.entrega + '</td>';
    h += '<td align="right">' + p.importe + '</td>';
    h += '<td>' + nota + '</td>';
    h += '<td><input type="button" id="ver' + i + '" value="Ver"></td></tr>';
    total += importe(p.importe);
  }
  $('#tblPedidos tbody').html(h);
  $('#lblTotal').text(total.toFixed(2));
  for (var j = 0; j < pedidos.length; j++) {
    $('#ver' + j).click(function () { verDetalle(pedidos[j].id); });
  }
  filtrar();
}

function filtrar() {
  var est = $('#selEstado').val();
  for (var i = 0; i < pedidos.length; i++) {
    if (est && pedidos[i].estado != est) $('#fila' + i).addClass('oculta');
    else $('#fila' + i).removeClass('oculta');
  }
  try { localStorage.setItem('ped_filtro', est); } catch (e) { }
}

function verDetalle(id) {
  $.get('/portal/pedidos/detalle', { id: id, tk: PORTAL.token }, function (r) {
    $('#detalle').text(r).removeClass('ocultar');
  }, 'text');
}

function borrar() {
  if (!confirm('Borrar los pedidos marcados?')) return;
  marcados = {};
  $('.chk:checked').each(function () { marcados[this.value] = 1; });
  $.post('/portal/pedidos/borrar', { ids: Object.keys(marcados).join(','), tk: PORTAL.token }, function () {
    for (var i = 0; i < pedidos.length; i++) {
      if (marcados[pedidos[i].id]) pedidos.splice(i, 1);
    }
    pintar();
  });
}

$(function () {
  $('#selEstado').val(leerFiltro() || '').change(filtrar);
  $('#txtBuscar').keyup(buscar);
  $('#btnBorrar').click(borrar);
  buscar();
});
