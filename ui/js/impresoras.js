// Pestaña Impresoras: dónde está cada una, su IP (abre su configuración), si es a color y en qué servidor están sus drivers.
import {
  D, acc, FICHAS, inv, $, esc, on, toast, puede, modal, confirmar, form, leerForm, fecha, fechaHora, euros, proveedor, colorDe,
  extras, extrasHTML, activarExtras, leerExtras, norm, ordenar, th, activarOrden, opciones, diasEntre, leerArchivo,
} from './core.js';
import { tabAdjuntos, tabHistorial, pestañas, adjuntosDe } from './comunes.js';

const F = { q: '', modo: 'todas', sede: '', dpto: '', orden: { k: 'departamento', dir: 1 } };
export const TIPOS = ['Multifunción', 'Láser', 'Tinta', 'Etiquetas', 'Plotter', 'Otra'];
export const ESTADOS_IMP = [
  { n: 'Activa', c: '#0a9e62', i: '✅' },
  { n: 'Averiada', c: '#d63a3a', i: '⚠️' },
  { n: 'Reparación', c: '#d48a00', i: '🔧' },
  { n: 'Baja', c: '#6b7280', i: '♻️' },
];
const estadoImp = (n) => ESTADOS_IMP.find(e => e.n === n) || { n: n || '—', c: '#8b92a3', i: '•' };
const badgeImp = (n) => { const e = estadoImp(n); return `<span class="badge" style="background:${e.c}1c;color:${e.c}"><span class="dot" style="background:${e.c}"></span>${esc(e.n)}</span>`; };
const MODOS = [
  ['todas', 'Todas', (x) => x.estado !== 'Baja'],
  ['color', '🎨 Color', (x) => x.estado !== 'Baja' && !!x.color],
  ['bn', '⚫ B/N', (x) => x.estado !== 'Baja' && !x.color],
  ['caidas', '🔴 No responden', (x) => x.estado !== 'Baja' && !!x.ip && x.red_ok === 0],
  ['baja', '♻️ De baja', (x) => x.estado === 'Baja'],
];

export const impresora = (id) => id ? D.ix.impresoras?.get(+id) : null;
/** Sedes y su servidor de impresión (Ajustes → Impresoras). */
export function sedes() {
  try { const v = JSON.parse(D.cfg.impresoras_sedes || '[]'); return Array.isArray(v) ? v.filter(s => s && s.sede) : []; } catch { return []; }
}
export const servidorDe = (sede) => sedes().find(s => s.sede === sede)?.servidor || '';
/** Ruta para instalarla desde el servidor: \\servidor\cola (o solo el servidor si no hay cola). */
const rutaDriver = (x) => { const s = servidorDe(x.sede).replace(/\\+$/, ''); return s ? (x.cola ? `${s}\\${x.cola}` : s) : ''; };
const urlConf = (ip) => { const t = (ip || '').trim(); return !t ? '' : /^[a-z]+:\/\//i.test(t) ? t : 'http://' + t; };
const ipCorta = (ip) => (ip || '').trim().replace(/^[a-z]+:\/\//i, '').replace(/\/$/, '');

/** Lo último que sabe el servidor de la impresora en la red (lo comprueba cada 5 minutos). */
export function red(x) {
  if (x.estado === 'Baja') return { c: '#b9bec9', t: 'Dada de baja: no se comprueba', l: '—' };
  if (!x.ip) return { c: '#c3c8d4', t: 'Sin IP', l: 'Sin IP' };
  if (x.red_ok === null || x.red_ok === undefined) return { c: '#c3c8d4', t: 'Aún no se ha comprobado', l: 'Sin comprobar' };
  if (x.red_ok) return { c: '#0a9e62', t: `Responde en la red · comprobado ${fechaHora(x.red_comprobado)}`, l: 'Responde' };
  return { c: '#d63a3a', t: `No responde en la red${x.red_visto ? ` · respondió por última vez el ${fechaHora(x.red_visto)}` : ''}`, l: 'No responde' };
}
const punto = (x) => { const r = red(x); return `<span class="punto-red ${x.red_ok === 0 && x.estado !== 'Baja' && x.ip ? 'mal' : ''}" style="--c:${r.c}" data-tip="${esc(r.t)}"></span>`; };
export const badgeColor = (x) => x.color ? '<span class="badge-color color">🎨 Color</span>' : '<span class="badge-color bn">⚫ B/N</span>';
const enlaceIP = (x) => x.ip ? `<a class="mono ip" data-url="${esc(urlConf(x.ip))}" data-tip="Abrir su página de configuración">${esc(ipCorta(x.ip))} ↗</a>` : '<span class="muted">—</span>';

/** Fila corta (ficha del proveedor). */
export function filaImpresora(x) {
  return `<div class="item click" data-impresora="${x.id}">${punto(x)}<span style="font-size:20px">🖨️</span><div class="grow"><b>${esc(x.nombre)}</b><div class="small muted">${esc([x.departamento, x.sede].filter(Boolean).join(' · '))}</div></div>${badgeColor(x)}${x.ip ? enlaceIP(x) : ''}${badgeImp(x.estado)}</div>`;
}

export function render(el, arg) {
  // desde la búsqueda de arriba: «Ver todo lo que coincide en Impresoras»
  if (arg && 'q' in arg) { F.q = arg.q; F.modo = 'todas'; F.sede = ''; F.dpto = ''; delete arg.q; }
  if (arg?.modo) { F.modo = arg.modo; delete arg.modo; }
  el.innerHTML = `<div class="cabecera"><div><h1>Impresoras</h1><div class="sub">Dónde está cada una y en qué servidor están sus drivers. Pincha en la IP para abrir su configuración.</div></div>
    <div class="right row"><button class="btn" id="fi-red" title="Ver ahora cuáles responden (el servidor lo comprueba solo cada 5 minutos)">🔄 Comprobar red</button>
      ${puede('exportar') || puede('importar') ? '<button class="btn" id="fi-excel" title="Exportar las impresoras o importarlas">📊 Excel</button>' : ''}
      <button class="btn pri" id="nueva">＋ Nueva impresora</button></div></div>
    <div id="fi-kpis"></div>
    <div class="row" style="align-items:flex-start;gap:12px"><div class="chips grow" id="fi-modo"></div><select id="fi-d" style="width:240px;flex:none" title="Departamento: dónde está cada impresora"></select><select id="fi-s" style="width:200px;flex:none" title="Sede"></select></div><div id="lista"></div>`;
  on(el, '[data-fq]', 'click', () => { F.q = ''; pintar(el); });
  $('#fi-excel', el)?.addEventListener('click', () => modal({ titulo: '📊 Impresoras en Excel', ancho: 460, cuerpo: '<p style="margin-top:0">Saca todas las impresoras a un Excel, o importa una lista (las que ya existen, por IP o nº de serie, se actualizan).</p>', botones: [{ t: 'Cancelar' }, ...(puede('exportar') ? [{ t: '⬇️ Exportar impresoras', fn: () => acc.ir('datos', { sub: 'exportar', ver: 'impresoras' }) }] : []), ...(puede('importar') ? [{ t: '⬆️ Importar impresoras', cls: 'pri', fn: () => acc.ir('datos', { sub: 'importar', ver: 'impresoras' }) }] : [])] }));
  $('#fi-red', el).onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = '⏳ Comprobando…';
    try { const n = await inv('comprobar_impresoras'); await acc.refrescar(); toast(`${n} impresora${n === 1 ? ' responde' : 's responden'} en la red`); }
    catch (er) { toast(er.message, 'error'); } finally { b.disabled = false; b.textContent = '🔄 Comprobar red'; }
  };
  $('#fi-s', el).addEventListener('change', (e) => { F.sede = e.target.value; pintar(el); });
  $('#fi-d', el).addEventListener('change', (e) => { F.dpto = e.target.value; pintar(el); });
  $('#nueva', el).onclick = () => formImpresora();
  on(el, '[data-modo]', 'click', (e, c) => { F.modo = c.dataset.modo; pintar(el); });
  on(el, '[data-ir-ajustes]', 'click', () => acc.ir('ajustes'));
  on(el, '[data-copiar]', 'click', (e, b) => { e.stopPropagation(); navigator.clipboard.writeText(b.dataset.copiar); toast('Ruta copiada: pégala en Ejecutar (Win+R) para instalar la impresora'); });
  on(el, '[data-impresora]', 'click', (e, r) => { if (e.target.closest('a, button, .mini')) return; abrirImpresora(+r.dataset.impresora); });
  activarOrden(el, F.orden, () => pintar(el));
  pintar(el);
}

function cabecera() {
  const xs = (D.t.impresoras || []).filter(x => x.estado !== 'Baja');
  const n = (f) => xs.filter(f).length;
  const kpi = (l, v, col, s = '', modo = '') => `<div class="kpi ${modo ? 'click' : ''}" style="--k:${col}" ${modo ? `data-modo="${modo}"` : ''}><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const caidas = n(x => x.ip && x.red_ok === 0), comprobadas = n(x => x.ip && x.red_ok !== null && x.red_ok !== undefined);
  const ss = sedes();
  const drivers = `<div class="kpi" style="--k:#475569;grid-column:span 2"><div class="l">🗄️ Drivers instalados en</div>
    ${ss.length ? `<div class="lista" style="gap:4px;margin-top:6px">${ss.map(s => `<div class="row" style="gap:8px"><span class="tag" style="border-color:${colorDe(s.sede)}66;background:${colorDe(s.sede)}14">📍 ${esc(s.sede)}</span><span class="mono grow">${esc(s.servidor || '—')}</span>${s.servidor ? `<button class="mini" data-copiar="${esc(s.servidor)}" title="Copiar">📋</button>` : ''}</div>`).join('')}</div>`
      : `<div class="s" style="margin-top:6px">Indica las sedes y su servidor de impresión en Ajustes → Impresoras. ${puede('ajustes') ? '<a data-ir-ajustes>Ir a Ajustes</a>' : ''}</div>`}</div>`;
  return `<div class="kpis">${kpi('🖨️ Impresoras', xs.length, '#0d9488', `${n(x => x.tipo === 'Multifunción')} multifunción`)}${kpi('🎨 Color', n(x => x.color), '#c026d3', `${n(x => !x.color)} en blanco y negro`, 'color')}
    ${kpi(caidas ? '🔴 No responden' : '🟢 En la red', caidas || comprobadas, caidas ? '#d63a3a' : '#0a9e62', caidas ? 'Pincha para verlas' : comprobadas ? 'Todas responden' : 'Aún sin comprobar', caidas ? 'caidas' : '')}${drivers}</div>`;
}

function pintar(el) {
  const xs = D.t.impresoras || [];
  const t = norm(F.q.trim());
  $('#fi-kpis', el).innerHTML = cabecera();
  $('#fi-modo', el).innerHTML = (F.q ? `<span class="chip on" data-fq title="Quitar la búsqueda" style="background:var(--primary)">🔎 «${esc(F.q)}» ✕</span>` : '') + MODOS.map(([k, l, f]) => `<span class="chip ${F.modo === k ? 'on' : ''}" data-modo="${k}" style="${F.modo === k ? 'background:var(--side)' : ''}">${l} <span class="n">${xs.filter(f).length}</span></span>`).join('');
  const filtro = MODOS.find(m => m[0] === F.modo)[2];
  const ss = [...new Set([...sedes().map(s => s.sede), ...xs.map(x => x.sede).filter(Boolean)])];
  if (F.sede && F.sede !== '-' && !ss.includes(F.sede)) F.sede = '';
  $('#fi-s', el).innerHTML = `<option value="">📍 Todas las sedes</option>${ss.map(s => `<option ${F.sede === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}${xs.some(x => !x.sede) ? `<option value="-" ${F.sede === '-' ? 'selected' : ''}>Sin sede</option>` : ''}`;
  const ds = [...new Set(xs.map(x => x.departamento).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  if (F.dpto && F.dpto !== '-' && !ds.includes(F.dpto)) F.dpto = '';
  $('#fi-d', el).innerHTML = `<option value="">🏢 Todos los departamentos</option>${ds.map(d => `<option value="${esc(d)}" ${F.dpto === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}${xs.some(x => !x.departamento) ? `<option value="-" ${F.dpto === '-' ? 'selected' : ''}>Sin departamento</option>` : ''}`;
  let vs = xs.filter(x => filtro(x) && (!F.dpto || (F.dpto === '-' ? !x.departamento : x.departamento === F.dpto)) && (!F.sede || (F.sede === '-' ? !x.sede : x.sede === F.sede)) && (!t || norm([x.nombre, x.departamento, x.marca, x.modelo, x.serial, x.ip, x.sede, x.cola, x.tipo, proveedor(x.proveedor_id)?.nombre, x.notas].join(' ')).includes(t)));
  vs = ordenar(vs, F.orden, { red: x => x.estado === 'Baja' || !x.ip ? 3 : x.red_ok === 0 ? 0 : x.red_ok ? 2 : 1, impresora: x => x.nombre, ip: x => ipCorta(x.ip).split('.').map(n => n.padStart(3, '0')).join('.'), color: x => x.color ? 0 : 1, proveedor: x => proveedor(x.proveedor_id)?.nombre || '', docs: x => adjuntosDe('impresora', x.id).length });
  const L = $('#lista', el);
  if (!vs.length) { L.innerHTML = `<div class="vacio"><div class="e">🖨️</div>${xs.length ? 'Ninguna impresora coincide' : 'Todavía no hay impresoras. Da de alta la primera con «Nueva impresora».'}</div>`; return; }
  const conProv = !!D.t.proveedores;
  L.innerHTML = `<div class="tabla-wrap"><table class="t"><thead><tr>${th(F.orden, 'red', '', 'centro')}${th(F.orden, 'departamento', 'Departamento')}${th(F.orden, 'impresora', 'Impresora')}${th(F.orden, 'ip', 'IP')}${th(F.orden, 'color', 'Color')}${th(F.orden, 'sede', 'Sede y drivers')}${conProv ? th(F.orden, 'proveedor', 'Proveedor') : ''}${th(F.orden, 'estado', 'Estado')}${th(F.orden, 'docs', '📎', 'num')}</tr></thead><tbody>
    ${vs.map(x => {
      const nd = adjuntosDe('impresora', x.id).length, pv = proveedor(x.proveedor_id), ruta = rutaDriver(x);
      return `<tr data-impresora="${x.id}" class="${x.estado === 'Baja' ? 'apagada' : ''}"><td class="centro">${punto(x)}</td>
        <td>${x.departamento ? `<span class="row" style="flex-wrap:nowrap"><span class="dot" style="background:${colorDe(x.departamento)}"></span><span>${esc(x.departamento)}</span></span>` : '<span class="muted">—</span>'}</td>
        <td><div class="row" style="flex-wrap:nowrap"><span class="thumb imp ${x.color ? 'color' : ''}">🖨️</span><div><b>${esc(x.nombre)}</b><div class="small muted">${esc([x.marca, x.modelo, x.tipo].filter(Boolean).join(' · '))}</div></div></div></td>
        <td style="white-space:nowrap">${enlaceIP(x)}</td>
        <td>${badgeColor(x)}</td>
        <td>${x.sede ? `<div><span class="tag" style="border-color:${colorDe(x.sede)}66;background:${colorDe(x.sede)}14">📍 ${esc(x.sede)}</span></div>${ruta ? `<div class="row small" style="gap:4px;margin-top:3px;flex-wrap:nowrap"><span class="mono muted">${esc(ruta)}</span><button class="mini" data-copiar="${esc(ruta)}" title="Copiar la ruta">📋</button></div>` : ''}` : '<span class="muted">—</span>'}</td>
        ${conProv ? `<td class="small">${pv ? esc(pv.nombre) + (x.renting ? ' <span class="tag" title="Renting">Renting</span>' : '') : '<span class="muted">—</span>'}</td>` : ''}
        <td>${badgeImp(x.estado)}</td>
        <td class="num" title="Documentos (contrato…)">${nd || ''}</td></tr>`;
    }).join('')}</tbody></table></div><div class="small muted" style="margin-top:8px">${vs.length} de ${xs.length}${D.t.impresoras.some(x => x.red_comprobado) ? ` · Red comprobada por última vez el ${fechaHora(D.t.impresoras.map(x => x.red_comprobado || '').sort().pop())}` : ''}</div>`;
}

// ================= ficha =================

export function abrirImpresora(id, tabInicial) {
  const m = modal({ titulo: 'Impresora', ancho: 880, alCerrar: () => FICHAS.delete(pintarF) });
  function pintarF() {
    const x = impresora(id);
    if (!x) { m.cerrar(); return; }
    const r = red(x), pv = proveedor(x.proveedor_id), ruta = rutaDriver(x);
    const fin = x.contrato_fin ? diasEntre(D.hoy, x.contrato_fin) : null;
    m.body.innerHTML = `<div class="ficha-top">
      <div class="ficha-foto imp-foto ${x.color ? 'color' : ''}">🖨️</div>
      <div class="ficha-tit"><div class="row wrap">${badgeImp(x.estado)}${badgeColor(x)}${x.tipo ? `<span class="tag">${esc(x.tipo)}</span>` : ''}<span class="row small" style="gap:6px">${punto(x)}<span style="color:${r.c === '#c3c8d4' ? 'var(--muted)' : r.c}">${esc(r.l)}</span></span></div>
        <h2>${esc(x.nombre)}</h2>
        <div class="muted" style="margin:-4px 0 10px">${esc([x.departamento, [x.marca, x.modelo].filter(Boolean).join(' ')].filter(Boolean).join(' · '))}</div>
        <div class="row wrap" style="gap:8px;align-items:stretch">
          <div class="item deco ${x.ip ? 'click' : ''}" ${x.ip ? `data-url="${esc(urlConf(x.ip))}"` : ''} style="flex:1;min-width:200px;--c:#0d9488"><span style="font-size:22px">🌐</span><div class="grow"><div class="small muted">Configuración</div>${x.ip ? `<b class="mono">${esc(ipCorta(x.ip))} ↗</b>` : '<span class="muted">Sin IP</span>'}</div></div>
          <div class="item deco" style="flex:1.3;min-width:240px;--c:#475569"><span style="font-size:22px">🗄️</span><div class="grow"><div class="small muted">Drivers${x.sede ? ` · ${esc(x.sede)}` : ''}</div>${ruta ? `<b class="mono">${esc(ruta)}</b>` : `<span class="muted">${x.sede ? 'Falta el servidor de la sede en Ajustes' : 'Sin sede'}</span>`}</div>${ruta ? `<button class="mini" data-copiar="${esc(ruta)}" title="Copiar la ruta">📋</button>` : ''}</div>
          ${pv ? `<div class="item deco ${puede('finanzas') ? 'click' : ''}" ${puede('finanzas') ? `data-prov="${pv.id}"` : ''} style="flex:1;min-width:200px;--c:${colorDe(pv.nombre)}"><span style="font-size:22px">🏢</span><div class="grow"><div class="small muted">${x.renting ? 'Renting con' : 'Proveedor'}</div><b>${esc(pv.nombre)}</b>${pv.telefono ? `<div class="small muted">📞 ${esc(pv.telefono)}</div>` : ''}</div></div>` : ''}
        </div>
        <div class="acciones"><button class="btn sm" data-x="editar">✏️ Editar</button><button class="btn sm peligro" data-x="borrar">🗑 Eliminar</button></div></div></div>
      <div id="tabs"></div>`;
    const datos = [
      ['Departamento', esc(x.departamento)], ['Marca', esc(x.marca)], ['Modelo', esc(x.modelo)], ['Nº de serie', x.serial ? `<span class="mono">${esc(x.serial)}</span>` : ''],
      ['Tipo', esc(x.tipo)], ['Impresión', x.color ? '🎨 Color' : '⚫ Blanco y negro'], ['IP', x.ip ? `<a class="mono" data-url="${esc(urlConf(x.ip))}">${esc(ipCorta(x.ip))} ↗</a>` : ''],
      ['Sede', esc(x.sede)], ['Servidor de drivers', esc(servidorDe(x.sede))], ['Nombre en el servidor', esc(x.cola)],
      ['En la red', esc(r.t)],
      ['Renting', x.renting ? 'Sí' : ''], ['Cuota', x.cuota ? `${euros(x.cuota)} al mes` : ''],
      ['Fin de contrato', x.contrato_fin ? `${fecha(x.contrato_fin)} <span class="small" style="color:${fin < 0 ? 'var(--bad)' : fin <= 60 ? '#b26a00' : 'var(--muted)'}">${fin < 0 ? `(terminó hace ${-fin} días)` : fin === 0 ? '(hoy)' : `(quedan ${fin} días)`}</span>` : ''],
      ...extras(x.extras).filter(e => e.v).map(e => [esc(e.l || 'Dato'), esc(e.v)]),
    ].filter(d => d[1]);
    const tabs = [
      { k: 'datos', l: 'Datos', pintar: (el) => { el.innerHTML = `<div class="datos">${datos.map(d => `<div class="dato"><div class="k">${d[0]}</div><div class="v">${d[1]}</div></div>`).join('')}${x.notas ? `<div class="dato ancho"><div class="k">Notas</div><div class="v" style="white-space:pre-wrap">${esc(x.notas)}</div></div>` : ''}</div>`; } },
      { k: 'adj', l: 'Contrato y documentos', n: adjuntosDe('impresora', id).length || '', pintar: (el) => tabAdjuntos(el, 'impresora', id, pintarF, opciones('documento').find(t => /contrat/i.test(t)) || 'Contrato') },
      { k: 'hist', l: 'Historial', pintar: (el) => tabHistorial(el, { impresoraId: id }) },
    ];
    pestañas(m.body.querySelector('#tabs'), tabs, m.body.dataset.tab || tabInicial);
    m.body.querySelector('#tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-t]'); if (t) m.body.dataset.tab = t.dataset.t; });
  }
  FICHAS.add(pintarF);
  m.body.addEventListener('click', async (e) => {
    const cp = e.target.closest('[data-copiar]');
    if (cp) { e.stopPropagation(); navigator.clipboard.writeText(cp.dataset.copiar); toast('Ruta copiada: pégala en Ejecutar (Win+R) para instalar la impresora'); return; }
    const pv = e.target.closest('[data-prov]'); if (pv) return acc.abrirProveedor?.(+pv.dataset.prov);
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'editar') formImpresora(id);
    if (x === 'borrar') {
      const i = impresora(id);
      if (!await confirmar(`¿Eliminar la impresora <b>${esc(i.nombre)}</b>? Se borran también su contrato y documentos. Si solo ya no se usa, mejor ponla en estado «Baja». El histórico conserva que existió.`, { peligro: true, si: 'Eliminar' })) return;
      try { await inv('eliminar', { tabla: 'impresoras', id }); toast('Impresora eliminada'); m.cerrar(); await acc.refrescar(); } catch (er) { toast(er.message, 'error'); }
    }
  });
  pintarF();
  return m;
}
acc.abrirImpresora = (id, tab) => puede('impresoras') && abrirImpresora(id, tab);

// ================= alta / edición =================

export function formImpresora(id = null) {
  const x = id ? impresora(id) : { estado: 'Activa', color: 0, sede: sedes().length === 1 ? sedes()[0].sede : '' };
  const dptos = [...new Set([...opciones('departamento'), ...(D.t.impresoras || []).map(i => i.departamento).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'es'));
  const ss = [...new Set([...sedes().map(s => s.sede), x.sede].filter(Boolean))];
  const defs = [
    { t: 'grupo', l: '🖨️ Impresora' },
    { n: 'nombre', l: 'Nombre', req: true, c: 'c2', ph: 'Ej.: Kyocera ECOSYS P6130cdn (Contabilidad)' }, { n: 'departamento', l: 'Departamento o zona', c: 'c2', dl: dptos, ph: 'Ej.: Contabilidad + Recepción' },
    { n: 'marca', l: 'Marca', t: 'lista', lista: 'marca' }, { n: 'modelo', l: 'Modelo' }, { n: 'serial', l: 'Nº de serie' },
    { n: 'tipo', l: 'Tipo', t: 'select', op: [['', '—'], ...TIPOS] },
    { n: 'color', l: 'Impresión', t: 'select', num: true, op: [[0, '⚫ Blanco y negro'], [1, '🎨 Color']] },
    { n: 'estado', l: 'Estado', t: 'select', op: ESTADOS_IMP.map(e => [e.n, `${e.i} ${e.n}`]) },
    { t: 'grupo', l: '🌐 Red y drivers' },
    { n: 'ip', l: 'IP', c: 'c2', ph: 'Ej.: 192.168.1.50' },
    { n: 'sede', l: 'Sede', t: 'select', op: [['', '—'], ...ss] },
    { n: 'cola', l: 'Nombre en el servidor', ph: 'Como se comparte' },
    { t: 'html', c: 'c4', html: `<div class="small muted">Los drivers se instalan desde el servidor de impresión de la sede${sedes().length ? '' : ' (se indica en Ajustes → Impresoras)'}: la ficha muestra la ruta para copiarla.</div>` },
    { t: 'grupo', l: '📝 Contrato' },
    ...(D.t.proveedores ? [{ n: 'proveedor_id', l: 'Proveedor', t: 'proveedor', c: 'c2' }] : []),
    { n: 'renting', l: 'Es de renting', t: 'check', c: 'c2' },
    { n: 'cuota', l: 'Cuota al mes (€)', t: 'number' }, { n: 'contrato_fin', l: 'Fin de contrato', t: 'date' },
    ...(!id ? [{ t: 'html', c: 'c2', html: `<label class="f"><span>Contrato (opcional)</span><input type="file" id="fi-contrato"></label>` }] : [{ t: 'html', c: 'c2', html: '<div class="small muted" style="padding-top:22px">El contrato se adjunta en la ficha, pestaña «Contrato y documentos».</div>' }]),
    { n: 'notas', l: 'Notas', t: 'textarea', c: 'c4' },
    { t: 'grupo', l: 'Campos extra <span style="text-transform:none;font-weight:400;letter-spacing:0">— si se dejan vacíos no aparecen en la ficha</span>' },
    { t: 'html', html: extrasHTML(x.extras) },
  ];
  const m = modal({
    titulo: id ? 'Editar impresora' : 'Nueva impresora', ancho: 800, cuerpo: `<div class="form">${form(defs, x)}</div>`,
    botones: [{ t: 'Cancelar' }, { t: 'Guardar', cls: 'pri', fn: guardar }],
  });
  activarExtras(m.body);
  async function guardar(mm) {
    const v = leerForm(mm.body, defs); if (!v) return false;
    v.extras = leerExtras(mm.body);
    if (id) v.id = id;
    const archivo = mm.body.querySelector('#fi-contrato')?.files?.[0];
    if (archivo && archivo.size > 50 * 1048576) { toast('El contrato supera 50 MB', 'error'); return false; }
    const nid = await inv('guardar', { tabla: 'impresoras', datos: v });
    if (archivo) {
      try { await inv('subir_adjunto', { entidad: 'impresora', entidadId: nid, nombre: archivo.name, tipo: opciones('documento').find(t => /contrat/i.test(t)) || 'Contrato', datos: await leerArchivo(archivo) }); }
      catch (e) { toast('La impresora se ha guardado, pero el contrato no: ' + e.message, 'error'); }
    }
    toast(id ? 'Impresora guardada' : 'Impresora creada');
    await acc.refrescar();
    if (!id) setTimeout(() => abrirImpresora(nid), 50);
  }
}
acc.formImpresora = (id) => puede('impresoras') && formImpresora(id);
