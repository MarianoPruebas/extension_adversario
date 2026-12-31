const PRECIO = 10;
const nombre = new URLSearchParams(location.search).get('nombre');
document.getElementById('saludo').innerHTML = 'Hola, ' + nombre;

const cantidad = document.getElementById('cantidad');
const gastos = document.getElementById('gastos');

cantidad.addEventListener('input', () => {
  const total = cantidad.value * PRECIO + gastos.value;
  document.getElementById('total').textContent = 'Total: ' + total;
});

document.getElementById('form-pedido').addEventListener('submit', async (e) => {
  e.preventDefault();
  const respuesta = await fetch('/api/pedidos', {
    method: 'POST',
    body: JSON.stringify({ cantidad: cantidad.value }),
  });
  const pedido = await respuesta.json();
  const mensaje = document.getElementById('mensajes');
  mensaje.textContent = 'Pedido ' + pedido.id + ' creado';
  mensaje.classList.remove('oculto');
});
