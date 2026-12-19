// Pestaña Histórico: todos los movimientos (asignaciones, bajas, estados, préstamos, permisos…).
import { D, acc, inv, $, esc, on, fechaHora, norm, activo, persona, nomPersona } from './core.js';
import { colorAccion } from './comunes.js';

const F = { q: '', accion: '', op: '', desde: '', hasta: '', limite: 2000 };
let cache = null;

export async function render(el) {
  el.innerHTML = `<div class="cabecera"><div><h1>Histórico</h1><div class="sub">Cada alta, asignación, cambio de estado, baja, préstamo y permiso queda registrado con quién y cuándo</div></div></div>
    <div class="row wrap" style="margin-bottom:12px"><input type="search" id="h-q" placeholder="Buscar en el detalle…" value="${esc(F.q)}" style="width:280px">
      <select id="h-a" style="width:180px"></select><select id="h-o" style="width:200px"></select>
      <label class="row small muted">Desde <input type="date" id="h-d" value="${F.desde}" style="width:150px"></label><label class="row small muted">Hasta <input type="date" id="h-h" value="${F.hasta}" style="width:150px"></label>
      <select id="h-l" class="right" style="width:150px">${[500, 2000, 10000, 20000].map(n => `<option value="${n}" ${n === F.limite ? 'selected' : ''}>Últimos ${n}</option>`).join('')}</select></div>
    <div id="h-lista"><div class="muted">Cargando…</div></div>`;
  try { cache = await inv('historico', { limite: F.limite }); } catch (e) { $('#h-lista', el).textContent = e.message; return; }
  const acciones = [...new Set(cache.map(h => h.accion))].sort(), ops = [...new Set(cache.map(h => h.operador))].sort();
  $('#h-a', el).innerHTML = `<option value="">Todas las acciones</option>${acciones.map(a => `<option ${a === F.accion ? 'selected' : ''}>${esc(a)}</option>`).join('')}`;
  $('#h-o', el).innerHTML = `<option value="">Todas las personas</option>${ops.map(a => `<option ${a === F.op ? 'selected' : ''}>${esc(a)}</option>`).join('')}`;
  const pintar = () => {
    const t = norm(F.q);
    const vs = cache.filter(h => (!F.accion || h.accion === F.accion) && (!F.op || h.operador === F.op) && (!F.desde || h.fecha >= F.desde) && (!F.hasta || h.fecha.slice(0, 10) <= F.hasta) && (!t || norm(h.detalle + ' ' + h.entidad).includes(t)));
    $('#h-lista', el).innerHTML = `<div class="tabla-wrap"><table class="t"><thead><tr><th class="sin">Fecha</th><th class="sin">Acción</th><th class="sin">Detalle</th><th class="sin">Equipo</th><th class="sin">Usuario</th><th class="sin">Hecho por</th></tr></thead><tbody>
      ${vs.slice(0, 3000).map(h => { const a = activo(h.activo_id), p = persona(h.persona_id); return `<tr><td class="small" style="white-space:nowrap">${fechaHora(h.fecha)}</td><td><span class="badge" style="background:${colorAccion(h.accion)}1c;color:${colorAccion(h.accion)}">${esc(h.accion)}</span></td><td>${esc(h.detalle)}</td>
        <td>${a ? `<a data-a="${a.id}">${esc(a.nombre)}</a>` : (h.activo_id ? '<span class="muted small">borrado</span>' : '')}</td><td>${p ? `<a data-p="${p.id}">${esc(nomPersona(p))}</a>` : ''}</td><td class="small">${esc(h.operador)}</td></tr>`; }).join('') || '<tr><td colspan="6" class="vacio">Sin movimientos con esos filtros</td></tr>'}
      </tbody></table></div><div class="small muted" style="margin-top:8px">${vs.length} movimientos</div>`;
  };
  $('#h-q', el).oninput = (e) => { F.q = e.target.value; pintar(); };
  $('#h-a', el).onchange = (e) => { F.accion = e.target.value; pintar(); };
  $('#h-o', el).onchange = (e) => { F.op = e.target.value; pintar(); };
  $('#h-d', el).onchange = (e) => { F.desde = e.target.value; pintar(); };
  $('#h-h', el).onchange = (e) => { F.hasta = e.target.value; pintar(); };
  $('#h-l', el).onchange = (e) => { F.limite = +e.target.value; acc.repintar(); };
  on(el, '[data-a]', 'click', (e, a) => acc.abrirActivo(+a.dataset.a));
  on(el, '[data-p]', 'click', (e, a) => acc.abrirPersona(+a.dataset.p));
  pintar();
}
