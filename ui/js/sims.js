// Pestaña Tarjetas SIM: líneas de teléfono, en qué equipo van y quién las tiene (a través del equipo).
import {
  D, acc, FICHAS, inv, $, esc, on, toast, puede, modal, confirmar, form, leerForm, fecha, cat, activo, persona, nomPersona, avatar, miniatura,
  extras, extrasHTML, activarExtras, leerExtras, norm, ordenar, th, activarOrden, colorDe, opcionesPersonas, leerArchivo,
  sim, simPersonaId, simLibres, telefono, admiteSim,
} from './core.js';
import { tabAdjuntos, tabHistorial, pestañas, adjuntosDe } from './comunes.js';

const F = { q: '', modo: 'todas', dpto: '', orden: { k: 'numero', dir: 1 } };
const SECRETOS = [['pin', 'PIN'], ['puk', 'PUK'], ['desbloqueo', 'Código de desbloqueo']];
const MODOS = [
  ['todas', 'Todas', () => true],
  ['equipo', '📱 En un equipo', (s) => !!s.activo_id],
  ['usuario', '👤 Solo con usuario', (s) => !s.activo_id && !!s.persona_id],
  ['libre', '📭 Sin asignar', (s) => !s.activo_id && !s.persona_id],
];

export function render(el, arg) {
  // desde la búsqueda de arriba: «Ver todo lo que coincide en Tarjetas SIM»
  if (arg && 'q' in arg) { F.q = arg.q; F.modo = 'todas'; F.dpto = ''; delete arg.q; }
  el.innerHTML = `<div class="cabecera"><div><h1>Tarjetas SIM</h1><div class="sub">Cada línea va en un equipo y el equipo dice quién la tiene. Si no va en ningún equipo, se asigna a un usuario.</div></div>
    <div class="right row">${puede('exportar') || puede('importar') ? '<button class="btn" id="fs-excel" title="Exportar las líneas con sus PIN y PUK, o importarlas">📊 Excel</button>' : ''}
      <button class="btn pri" id="nueva">＋ Nueva línea</button></div></div>
    ${cabeceraStock()}
    <div class="row" style="align-items:flex-start;gap:12px"><div class="chips grow" id="fs-modo"></div><select id="fs-d" style="width:230px;flex:none" title="Departamento del usuario de la línea"></select></div><div id="lista"></div>`;
  on(el, '[data-fq]', 'click', () => { F.q = ''; pintar(el); });
  $('#fs-excel', el)?.addEventListener('click', () => modal({ titulo: '📊 Tarjetas SIM en Excel', ancho: 480, cuerpo: '<p style="margin-top:0">Saca todas las líneas a un Excel con su equipo, usuario, PIN, PUK y código de desbloqueo, o importa una lista de líneas (las que ya existen, por número, se actualizan).</p><p class="small muted">🔒 El Excel lleva los códigos sin cifrar: guárdalo en un sitio seguro.</p>', botones: [{ t: 'Cancelar' }, ...(puede('exportar') ? [{ t: '⬇️ Exportar líneas', fn: () => acc.ir('datos', { sub: 'exportar', ver: 'sims', codigos: true }) }] : []), ...(puede('importar') ? [{ t: '⬆️ Importar líneas', cls: 'pri', fn: () => acc.ir('datos', { sub: 'importar', ver: 'sims' }) }] : [])] }));
  $('#fs-d', el).addEventListener('change', (e) => { F.dpto = e.target.value; pintar(el); });
  $('#nueva', el).onclick = () => formSim();
  $('#ir-ajustes', el)?.addEventListener('click', () => acc.ir('ajustes'));
  on(el, '[data-modo]', 'click', (e, c) => { F.modo = c.dataset.modo; pintar(el); });
  on(el, '[data-sim]', 'click', (e, r) => { if (e.target.closest('.mini, a')) return; abrirSim(+r.dataset.sim); });
  activarSecretos(el);
  activarOrden(el, F.orden, () => pintar(el));
  pintar(el);
}

/** Datos fijos de arriba: tarjetas libres y contacto del proveedor. Solo se cambian en Ajustes. */
function cabeceraStock() {
  const ss = D.t.sims || [], st = simLibres(), pv = D.simProveedor;
  const n = (f) => ss.filter(f).length;
  const kpi = (l, v, col, s = '') => `<div class="kpi" style="--k:${col}"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const ajustes = puede('ajustes') ? '<a id="ir-ajustes">Cambiar en Ajustes</a>' : 'Se cambia en Ajustes';
  const libres = st ? kpi('🆓 Tarjetas SIM libres', st.libres, st.libres <= 0 ? '#d63a3a' : st.libres <= 2 ? '#d48a00' : '#0a9e62', `de ${st.total} que nos ha dado el proveedor`) : kpi('🆓 Tarjetas SIM libres', '—', '#8b92a3', 'Indica cuántas hay en Ajustes');
  const prov = pv ? `<div class="kpi" style="--k:#0ea5e9;grid-column:span 2"><div class="l">🏢 Nos las facilita</div>
      <div style="font-size:16px;font-weight:650;margin-top:4px">${esc(pv.nombre)}${pv.contacto ? ` <span class="muted" style="font-weight:500">· ${esc(pv.contacto)}</span>` : ''}</div>
      <div class="row wrap small" style="gap:12px;margin-top:3px">${pv.email ? `<a data-url="mailto:${esc(pv.email)}">✉️ ${esc(pv.email)}</a>` : ''}${pv.telefono ? `<span>📞 ${esc(pv.telefono)}</span>` : ''}${pv.web ? `<a data-url="${esc(pv.web)}">🌐 ${esc(pv.web.replace(/^https?:\/\//, ''))}</a>` : ''}<span class="muted right">${ajustes}</span></div></div>`
    : `<div class="kpi" style="--k:#8b92a3;grid-column:span 2"><div class="l">🏢 Nos las facilita</div><div class="s" style="margin-top:6px">Elige el proveedor de las líneas en Ajustes → Tarjetas SIM. ${puede('ajustes') ? '<a id="ir-ajustes">Ir a Ajustes</a>' : ''}</div></div>`;
  return `<div class="kpis">${libres}${kpi('📶 Líneas', ss.length, '#0ea5e9', `${n(s => s.activo_id)} en un equipo`)}${kpi('📭 Sin asignar', n(s => !s.activo_id && !s.persona_id), '#8b92a3')}${prov}</div>`;
}

function pintar(el) {
  const ss = D.t.sims || [];
  const t = norm(F.q.trim());
  $('#fs-modo', el).innerHTML = (F.q ? `<span class="chip on" data-fq title="Quitar la búsqueda" style="background:var(--primary)">🔎 «${esc(F.q)}» ✕</span>` : '') + MODOS.map(([k, l, f]) => `<span class="chip ${F.modo === k ? 'on' : ''}" data-modo="${k}" style="${F.modo === k ? 'background:var(--side)' : ''}">${l} <span class="n">${ss.filter(f).length}</span></span>`).join('');
  const filtro = MODOS.find(m => m[0] === F.modo)[2];
  // departamento: el de la ficha del usuario que tiene la línea
  const dptoDe = (s) => persona(simPersonaId(s))?.departamento || '';
  const dptos = [...new Set(ss.map(dptoDe).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  if (F.dpto && F.dpto !== '-' && !dptos.includes(F.dpto)) F.dpto = '';
  const selD = $('#fs-d', el);
  if (selD) selD.innerHTML = `<option value="">Todos los departamentos</option>${dptos.map(d => `<option ${F.dpto === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}${ss.some(s => !dptoDe(s)) ? `<option value="-" ${F.dpto === '-' ? 'selected' : ''}>Sin departamento</option>` : ''}`;
  let vs = ss.filter(s => filtro(s) && (!F.dpto || (F.dpto === '-' ? !dptoDe(s) : dptoDe(s) === F.dpto)) && (!t || norm([s.numero, String(s.numero || '').replace(/\D/g, ''), s.icc, activo(s.activo_id)?.nombre, activo(s.activo_id)?.codigo, nomPersona(persona(simPersonaId(s))), dptoDe(s), s.notas].join(' ')).includes(t)));
  vs = ordenar(vs, F.orden, { equipo: s => activo(s.activo_id)?.nombre || '', usuario: s => nomPersona(persona(simPersonaId(s))), dpto: dptoDe, docs: s => adjuntosDe('sim', s.id).length });
  const L = $('#lista', el);
  if (!vs.length) { L.innerHTML = `<div class="vacio"><div class="e">📶</div>${ss.length ? 'Ninguna línea coincide' : 'Todavía no hay líneas. Da de alta la primera con «Nueva línea».'}</div>`; return; }
  L.innerHTML = `<div class="tabla-wrap"><table class="t"><thead><tr>${th(F.orden, 'numero', 'Número móvil')}${th(F.orden, 'equipo', 'Equipo')}${th(F.orden, 'usuario', 'Usuario')}${th(F.orden, 'dpto', 'Dpto.')}${th(F.orden, 'icc', 'ICC')}
    ${SECRETOS.map(([, l]) => `<th class="sin">${l === 'Código de desbloqueo' ? 'Desbloqueo' : l}</th>`).join('')}${th(F.orden, 'docs', '📎', 'num')}</tr></thead><tbody>
    ${vs.map(s => {
      const a = activo(s.activo_id), p = persona(simPersonaId(s)), nd = adjuntosDe('sim', s.id).length;
      return `<tr data-sim="${s.id}"><td style="white-space:nowrap"><b>📶 ${esc(telefono(s.numero))}</b></td>
        <td>${a ? `<div class="row">${miniatura(a)}<div><div>${esc(a.nombre)}</div><div class="small muted">${esc(a.codigo || '')}</div></div></div>` : '<span class="muted">—</span>'}</td>
        <td>${p ? `<div class="row">${avatar(p)}<span>${esc(nomPersona(p))}</span></div>` : '<span class="muted">—</span>'}</td>
        <td>${p?.departamento ? `<span class="row" style="flex-wrap:nowrap"><span class="dot" style="background:${colorDe(p.departamento)}"></span><span class="small">${esc(p.departamento)}</span></span>` : '<span class="muted">—</span>'}</td>
        <td class="mono small">${esc(s.icc || '')}</td>
        ${SECRETOS.map(([k]) => `<td>${secreto(s, k)}</td>`).join('')}
        <td class="num" title="Documentos (contrato…)">${nd || ''}</td></tr>`;
    }).join('')}</tbody></table></div><div class="small muted" style="margin-top:8px">${vs.length} de ${ss.length}</div>`;
}

/** PIN, PUK y código, tapados hasta que se pulsa el ojo. */
const secreto = (s, k) => s[k] ? `<span class="secreto"><code data-sec="${s.id}:${k}">••••</code><button class="mini" data-ver="${s.id}:${k}" title="Ver">👁</button><button class="mini" data-copiar="${s.id}:${k}" title="Copiar">📋</button></span>` : '<span class="muted">—</span>';
function activarSecretos(el) {
  const valor = (ref) => { const [id, k] = ref.split(':'); return sim(+id)?.[k] || ''; };
  on(el, '[data-ver]', 'click', (e, b) => { e.stopPropagation(); const c = el.querySelector(`[data-sec="${b.dataset.ver}"]`); if (c) c.textContent = c.textContent === '••••' ? valor(b.dataset.ver) : '••••'; });
  on(el, '[data-copiar]', 'click', (e, b) => { e.stopPropagation(); navigator.clipboard.writeText(valor(b.dataset.copiar)); toast('Copiado'); });
}

// ================= ficha =================

export function abrirSim(id, tabInicial) {
  const m = modal({ titulo: 'Línea SIM', ancho: 860, alCerrar: () => FICHAS.delete(pintarF) });
  function pintarF() {
    const s = sim(id);
    if (!s) { m.cerrar(); return; }
    const a = activo(s.activo_id), p = persona(simPersonaId(s));
    m.body.innerHTML = `<div class="ficha-top">
      <div class="ficha-foto" style="width:120px;height:120px;font-size:54px;background:#0ea5e912;border-color:#0ea5e944">📶</div>
      <div class="ficha-tit"><div class="row wrap">${s.icc ? `<span class="tag mono">ICC ${esc(s.icc)}</span>` : ''}${s.fecha_alta ? `<span class="small muted">Alta ${fecha(s.fecha_alta)}</span>` : ''}</div>
        <h2>${esc(telefono(s.numero))}</h2>
        <div class="row wrap" style="gap:8px;align-items:stretch">
          <div class="item deco ${a ? 'click' : ''}" ${a ? `data-activo="${a.id}"` : ''} style="flex:1;min-width:230px;--c:${a ? cat(a.categoria_id).color || '#8b92a3' : '#8b92a3'}">${a ? `${miniatura(a)}<div class="grow"><div class="small muted">Va en el equipo</div><b>${esc(a.nombre)}</b><div class="small muted">${esc(a.codigo || '')}</div></div>` : '<span style="font-size:22px">📭</span><div class="muted">No va en ningún equipo</div>'}</div>
          <div class="item deco ${p ? 'click' : ''}" ${p ? `data-persona="${p.id}"` : ''} style="flex:1;min-width:230px;--c:${p ? colorDe(p.departamento || nomPersona(p)) : '#8b92a3'}">${p ? `${avatar(p, 'md')}<div class="grow"><div class="small muted">${a ? 'La tiene (por el equipo)' : 'La tiene'}</div><b>${esc(nomPersona(p))}</b><div class="small muted">${esc(p.departamento || '')}</div></div>` : '<span style="font-size:22px">👤</span><div class="muted">Sin usuario</div>'}</div>
        </div>
        <div class="acciones"><button class="btn sm" data-x="editar">✏️ Editar</button><button class="btn sm peligro" data-x="borrar">🗑 Eliminar</button></div></div></div>
      <div id="tabs"></div>`;
    const datos = [...SECRETOS.map(([k, l]) => [l, s[k] ? secreto(s, k) : '']), ['Fecha de alta', fecha(s.fecha_alta)], ...extras(s.extras).filter(x => x.v).map(x => [esc(x.l || 'Dato'), esc(x.v)])].filter(d => d[1]);
    const tabs = [
      { k: 'datos', l: 'Datos', pintar: (el) => { el.innerHTML = `<div class="datos">${datos.map(d => `<div class="dato"><div class="k">${d[0]}</div><div class="v">${d[1]}</div></div>`).join('')}${s.notas ? `<div class="dato ancho"><div class="k">Notas</div><div class="v" style="white-space:pre-wrap">${esc(s.notas)}</div></div>` : ''}</div>${datos.length || s.notas ? '' : '<div class="vacio" style="padding:24px">Sin más datos</div>'}`; activarSecretos(el); } },
      { k: 'adj', l: 'Contrato y documentos', n: adjuntosDe('sim', id).length || '', pintar: (el) => tabAdjuntos(el, 'sim', id, pintarF, 'Contrato') },
      { k: 'hist', l: 'Historial', pintar: (el) => tabHistorial(el, { simId: id }) },
    ];
    pestañas(m.body.querySelector('#tabs'), tabs, m.body.dataset.tab || tabInicial);
    m.body.querySelector('#tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-t]'); if (t) m.body.dataset.tab = t.dataset.t; });
  }
  FICHAS.add(pintarF);
  m.body.addEventListener('click', async (e) => {
    const ac = e.target.closest('[data-activo]'); if (ac) return acc.abrirActivo(+ac.dataset.activo);
    const pe = e.target.closest('[data-persona]'); if (pe) return acc.abrirPersona(+pe.dataset.persona);
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'editar') formSim(id);
    if (x === 'borrar') {
      const s = sim(id);
      if (!await confirmar(`¿Eliminar la línea <b>${esc(telefono(s.numero))}</b>? Se borran también su contrato y documentos. El histórico conserva que existió.`, { peligro: true, si: 'Eliminar' })) return;
      try { await inv('eliminar', { tabla: 'sims', id }); toast('Línea eliminada'); m.cerrar(); await acc.refrescar(); } catch (er) { toast(er.message, 'error'); }
    }
  });
  pintarF();
  return m;
}
acc.abrirSim = (id, tab) => puede('sims') && abrirSim(id, tab);

// ================= alta / edición =================

/** Solo los equipos cuyo tipo admite SIM (y el que ya tenga la línea, por si se cambió el tipo). */
function opcionesEquipos(sel) {
  const as = (D.t.activos || []).filter(a => a.id === +sel || (admiteSim(a) && !['Punto limpio', 'Extraviado'].includes(a.estado)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  const op = (a) => `<option value="${a.id}" ${a.id === +sel ? 'selected' : ''}>${cat(a.categoria_id).icono || ''} ${esc(a.nombre)}${a.codigo ? ' · ' + esc(a.codigo) : ''}${a.persona_id ? ' — ' + esc(nomPersona(persona(a.persona_id))) : ''}</option>`;
  return `<option value="">— En ningún equipo —</option>${as.map(op).join('')}`;
}

export function formSim(id = null, plantilla = null) {
  const s = id ? sim(id) : { fecha_alta: D.hoy, ...(plantilla || {}) };
  const defs = [
    { t: 'grupo', l: 'Línea' },
    { n: 'numero', l: 'Número móvil', req: true, c: 'c2', ph: 'Ej.: 600 123 456' }, { n: 'icc', l: 'ICC (nº de la tarjeta)', c: 'c2', ph: 'Opcional' },
    { t: 'html', c: 'c2', html: `<label class="f"><span>Equipo en el que va</span><select name="activo_id" data-num id="fs-a">${opcionesEquipos(s.activo_id)}</select></label><div class="small muted" style="margin-top:4px">Salen los equipos cuyo tipo admite SIM (Ajustes → Tipos de activo).</div>` },
    { t: 'html', c: 'c2', html: `<label class="f"><span>Usuario</span><select name="persona_id" data-num id="fs-p">${opcionesPersonas(s.persona_id, { vacia: '— Nadie —' })}</select></label><div class="small muted" id="fs-pi" style="margin-top:4px"></div>` },
    { t: 'grupo', l: 'Códigos <span style="text-transform:none;font-weight:400;letter-spacing:0">— se guardan cifrados y solo los ve quien tiene el permiso de Tarjetas SIM</span>' },
    { n: 'pin', l: 'PIN', req: !id || !!s.pin }, { n: 'puk', l: 'PUK' }, { n: 'desbloqueo', l: 'Código de desbloqueo', c: 'c2', ph: 'Si tiene' },
    { t: 'grupo', l: 'Más datos' },
    { n: 'fecha_alta', l: 'Fecha de alta', t: 'date' },
    ...(!id ? [{ t: 'html', c: 'c3', html: `<label class="f"><span>Contrato de la línea (opcional)</span><input type="file" id="fs-contrato"></label>` }] : [{ t: 'html', c: 'c3', html: '<div class="small muted" style="padding-top:22px">El contrato se adjunta en la ficha, pestaña «Contrato y documentos».</div>' }]),
    { n: 'notas', l: 'Notas', t: 'textarea', c: 'c4' },
    { t: 'grupo', l: 'Campos extra <span style="text-transform:none;font-weight:400;letter-spacing:0">— si se dejan vacíos no aparecen en la ficha</span>' },
    { t: 'html', html: extrasHTML(s.extras) },
  ];
  const m = modal({
    titulo: id ? 'Editar línea SIM' : 'Nueva línea SIM', ancho: 780, cuerpo: `<div class="form">${form(defs, s)}</div>`,
    botones: [{ t: 'Cancelar' }, { t: 'Guardar', cls: 'pri', fn: guardar }],
  });
  activarExtras(m.body);
  // con equipo, el usuario es el del equipo
  const selA = m.body.querySelector('#fs-a'), selP = m.body.querySelector('#fs-p'), info = m.body.querySelector('#fs-pi');
  const sync = () => {
    const a = activo(+selA.value);
    selP.disabled = !!a;
    if (a) { selP.value = a.persona_id || ''; info.textContent = a.persona_id ? 'Es el usuario del equipo: cambia si se reasigna el equipo.' : 'El equipo no está asignado a nadie.'; }
    else info.textContent = 'Solo si la línea no va en ningún equipo.';
  };
  selA.addEventListener('change', sync); sync();
  async function guardar(mm) {
    const v = leerForm(mm.body, defs); if (!v) return false;
    v.extras = leerExtras(mm.body);
    if (v.activo_id) v.persona_id = null;
    if (id) v.id = id;
    const archivo = mm.body.querySelector('#fs-contrato')?.files?.[0];
    if (archivo && archivo.size > 50 * 1048576) { toast('El contrato supera 50 MB', 'error'); return false; }
    const nid = await inv('guardar', { tabla: 'sims', datos: v });
    if (archivo) {
      try { await inv('subir_adjunto', { entidad: 'sim', entidadId: nid, nombre: archivo.name, tipo: 'Contrato', datos: await leerArchivo(archivo) }); }
      catch (e) { toast('La línea se ha guardado, pero el contrato no: ' + e.message, 'error'); }
    }
    toast(id ? 'Línea guardada' : 'Línea creada');
    await acc.refrescar();
    if (!id) setTimeout(() => abrirSim(nid), 50);
  }
}
acc.formSim = (id, pl) => puede('sims') && formSim(id, pl);

// ================= líneas de un equipo (desde su ficha) =================

/** Pone en el equipo una de las líneas ya creadas que no van en ningún equipo, o le quita las que tiene.
 *  Las líneas se crean en la pestaña Tarjetas SIM. */
export function lineasEquipo(aid) {
  const m = modal({ titulo: '📶 Líneas SIM del equipo', ancho: 600, botones: [{ t: 'Cerrar' }] });
  const cambiar = async (sid, activo_id, aviso) => {
    try { await inv('guardar', { tabla: 'sims', datos: { id: sid, activo_id } }); toast(aviso); await acc.refrescar(); pintarL(); }
    catch (e) { toast(e.message, 'error'); }
  };
  function pintarL() {
    const a = activo(aid);
    if (!a) { m.cerrar(); return; }
    const p = persona(a.persona_id);
    const suyas = (D.t.sims || []).filter(s => s.activo_id === aid);
    const libres = (D.t.sims || []).filter(s => !s.activo_id).sort((x, y) => (!!x.persona_id - !!y.persona_id) || String(x.numero).localeCompare(String(y.numero)));
    const op = (s) => { const u = persona(s.persona_id); return `<option value="${s.id}">${esc(telefono(s.numero))}${u ? ` — ahora con ${esc(nomPersona(u))}` : ''}</option>`; };
    const sinUsuario = libres.filter(s => !s.persona_id), conUsuario = libres.filter(s => s.persona_id);
    m.body.innerHTML = `<div class="row" style="margin-bottom:14px">${miniatura(a)}<div class="grow"><b>${esc(a.nombre)}</b> <span class="small muted">${esc(a.codigo || '')}</span>
        <div class="small muted">${p ? `Lo tiene ${esc(nomPersona(p))}: la línea pasa a su nombre` : 'No está asignado a nadie'}</div></div></div>
      ${!admiteSim(a) ? '<p class="small" style="color:#b26a00">⚠️ El tipo de este equipo no está marcado como «Admite tarjeta SIM» en Ajustes → Tipos de activo.</p>' : ''}
      <div class="grupo" style="margin-top:0">Lleva</div>
      ${suyas.length ? `<div class="lista">${suyas.map(s => `<div class="item"><span style="font-size:20px">📶</span><b class="grow">${esc(telefono(s.numero))}</b><a data-abrir="${s.id}">Abrir</a><button class="btn sm" data-quitar="${s.id}">Quitar del equipo</button></div>`).join('')}</div>`
        : '<p class="muted" style="margin:6px 0 0">Ninguna línea todavía.</p>'}
      <div class="grupo">Añadir una línea</div>
      ${libres.length ? `<div class="row"><select id="le-s" class="grow">${sinUsuario.length ? `<optgroup label="Libres">${sinUsuario.map(op).join('')}</optgroup>` : ''}${conUsuario.length ? `<optgroup label="Con usuario, sin equipo">${conUsuario.map(op).join('')}</optgroup>` : ''}</select><button class="btn pri" id="le-ok">Poner en este equipo</button></div>
          <p class="small muted" style="margin:6px 0 0">Salen las líneas que no van en ningún equipo. Las nuevas se dan de alta en la pestaña <a id="le-ir">Tarjetas SIM</a>.</p>`
        : `<p class="muted" style="margin:6px 0 0">No hay líneas libres. Se dan de alta en la pestaña <a id="le-ir">Tarjetas SIM</a>.</p>`}`;
    m.body.querySelector('#le-ok')?.addEventListener('click', () => cambiar(+m.body.querySelector('#le-s').value, aid, 'Línea puesta en el equipo'));
    m.body.querySelector('#le-ir')?.addEventListener('click', () => { document.querySelectorAll('.capa .x').forEach(x => x.click()); acc.ir('sims'); });
  }
  m.body.addEventListener('click', async (e) => {
    const q = e.target.closest('[data-quitar]');
    if (q) {
      const s = sim(+q.dataset.quitar);
      if (!await confirmar(`¿Quitar la línea <b>${esc(telefono(s.numero))}</b> de este equipo? Vuelve a quedar libre en Tarjetas SIM.`, { si: 'Quitar' })) return;
      return cambiar(s.id, null, 'Línea quitada del equipo');
    }
    const ab = e.target.closest('[data-abrir]'); if (ab) acc.abrirSim(+ab.dataset.abrir);
  });
  pintarL();
  return m;
}
acc.lineasEquipo = (aid) => puede('sims') && lineasEquipo(aid);
