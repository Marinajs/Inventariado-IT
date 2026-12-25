// Pestaña Datos: gráficas, exportación a Excel con elección de campos e importación.
import { TIPOS, ESTADOS_IMP } from './impresoras.js';
import { textoSO, textoDiscos, leerDiscos } from './hardware.js';
import { D, acc, inv, $, $$, esc, on, toast, puede, modal, fecha, euros, ESTADOS, estado, cat, persona, proveedor, activo, nomPersona, extras, colorDe, norm, dialogo, iso8601, simPersonaId, simLibres, simsDeActivo, telefono, opciones } from './core.js';
import { añadirALista } from './ajustes.js';

let sub = null;
let destPref = null; // al llegar desde Activos o Fichas de usuario, qué se importa
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function render(el, arg) {
  // acceso directo desde otra pestaña: {sub: 'importar' | 'exportar', ver: conjunto que sale marcado}
  if (arg?.sub) { sub = arg.sub; if (arg.ver) { EX.ver = arg.ver; EX.marcados = new Set([arg.ver]); } destPref = arg.ver || null; if (arg.codigos) { EX.conCodigos = arg.ver; delete EX.cols[arg.ver]; } arg.sub = null; }
  const subs = [...(puede('datos') ? [['graficas', '📊 Gráficas']] : []), ...(puede('exportar') ? [['exportar', '⬇️ Exportar a Excel']] : []), ...(puede('importar') ? [['importar', '⬆️ Importar desde Excel']] : [])];
  if (!subs.find(s => s[0] === sub)) sub = subs[0]?.[0];
  el.innerHTML = `<div class="cabecera"><div><h1>Datos</h1><div class="sub">Gráficas del inventario y Excel de entrada y salida</div></div></div>
    <div class="tabs">${subs.map(([k, l]) => `<button class="tab ${k === sub ? 'on' : ''}" data-sub="${k}">${l}</button>`).join('')}</div><div id="dc"></div>`;
  on(el, '[data-sub]', 'click', (e, b) => { sub = b.dataset.sub; acc.repintar(); });
  ({ graficas, exportar, importar })[sub]?.($('#dc', el));
}

// ================= gráficas =================

function barras(items, { fmt = (v) => v, total } = {}) {
  const max = Math.max(1, ...items.map(i => i.v));
  const tot = total ?? items.reduce((s, i) => s + i.v, 0);
  return `<div class="barras">${items.map(i => `<div class="fila" ${i.ir ? `data-ir='${esc(JSON.stringify(i.ir))}' style="cursor:pointer"` : ''} data-tip="<b>${esc(i.l)}</b><br>${fmt(i.v)}${tot ? ` · ${Math.round(i.v / tot * 100)}%` : ''}">
    <span class="lab">${i.ic ? `<span>${i.ic}</span>` : `<span class="dot" style="background:${i.c}"></span>`}${esc(i.l)}</span>
    <div class="pista"><div class="rel" style="width:${i.v / max * 100}%;background:${i.c}"></div></div><span class="val">${fmt(i.v)}</span></div>`).join('')}</div>`;
}

function columnas(items, { fmt = (v) => v, color = '#257de0' } = {}) {
  const max = Math.max(1, ...items.map(i => i.v));
  return `<div class="columnas">${items.map(i => `<div class="col" data-tip="<b>${esc(i.l)}</b><br>${fmt(i.v)}"><span class="tv">${i.v ? fmt(i.v) : ''}</span><div class="r" style="height:${i.v / max * 100}%;background:${color}"></div></div>`).join('')}</div>
    <div class="ejes">${items.map(i => `<div>${esc(i.l)}</div>`).join('')}</div>`;
}

/** Barra apilada por categoría con los estados (hueco de 2px entre tramos). */
function apiladas(filas) {
  const max = Math.max(1, ...filas.map(f => f.total));
  const usados = ESTADOS.filter(e => filas.some(f => f.por[e.n]));
  return `<div class="row wrap small" style="gap:12px;margin-bottom:10px">${usados.map(e => `<span class="row" style="gap:5px"><span class="dot" style="background:${e.c}"></span>${e.n}</span>`).join('')}</div>
    <div class="barras">${filas.map(f => `<div class="fila"><span class="lab">${f.ic} ${esc(f.l)}</span><div class="pista" style="display:flex;gap:2px;width:${f.total / max * 100}%">
    ${usados.filter(e => f.por[e.n]).map(e => `<div class="rel" data-ir='${esc(JSON.stringify({ estado: e.n, categoria: f.id }))}' style="cursor:pointer;flex:${f.por[e.n]};background:${e.c};border-radius:0" data-tip="<b>${esc(f.l)}</b> · ${e.n}<br>${f.por[e.n]} de ${f.total}"></div>`).join('')}</div><span class="val">${f.total}</span></div>`).join('')}</div>`;
}

function panel(titulo, cuerpo, tabla) {
  return `<div class="panel"><div class="ph"><h3>${titulo}</h3>${tabla ? '<button class="btn sm right" data-vt>Ver tabla</button>' : ''}</div><div class="pb"><div class="vg">${cuerpo}</div>${tabla ? `<div class="vt hidden">${tabla}</div>` : ''}</div></div>`;
}
const tablaDe = (cab, filas) => `<table class="t"><thead><tr>${cab.map((c, i) => `<th class="sin ${i ? 'num' : ''}">${c}</th>`).join('')}</tr></thead><tbody>${filas.map(f => `<tr>${f.map((v, i) => `<td class="${i ? 'num' : ''}">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

function ultimosMeses(n) {
  const h = new Date(D.hoy + 'T12:00:00');
  return Array.from({ length: n }, (_, i) => { const d = new Date(h.getFullYear(), h.getMonth() - (n - 1 - i), 1, 12); return { k: iso8601(d).slice(0, 7), l: MES[d.getMonth()] }; });
}

function graficas(c) {
  const as = D.t.activos || [], ps = D.t.personas || [];
  const activos = ps.filter(p => p.activo);
  const conEquipo = new Set(as.map(a => a.persona_id).filter(Boolean));
  const n = (f) => as.filter(f).length;
  const venc = (D.t.prestamos || []).filter(p => p.estado === 'activo' && p.hasta < D.hoy).length;
  const kpi = (l, v, col, s = '', ir = null) => `<div class="kpi ${ir ? 'click' : ''}" style="--k:${col}" ${ir ? `data-ir='${esc(JSON.stringify(ir))}'` : ''}><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const pct = (x) => as.length ? Math.round(x / as.length * 100) + '% del total' : '';
  const porEstado = ESTADOS.map(e => ({ l: e.n, v: n(a => a.estado === e.n), c: e.c, ir: { estado: e.n } })).filter(i => i.v);
  const cats = (D.t.categorias || []).map(k => ({ id: k.id, l: k.nombre, ic: k.icono || '📦', c: k.color || '#8b92a3', total: n(a => a.categoria_id === k.id), por: Object.fromEntries(ESTADOS.map(e => [e.n, n(a => a.categoria_id === k.id && a.estado === e.n)])) })).filter(x => x.total).sort((a, b) => b.total - a.total);
  const dptos = new Map(); activos.forEach(p => { const d = p.departamento || 'Sin departamento'; dptos.set(d, (dptos.get(d) || 0) + 1); });
  const porDpto = [...dptos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([l, v]) => ({ l, v, c: '#00a888' }));
  const meses = ultimosMeses(12);
  const altas = meses.map(m => ({ l: m.l, v: as.filter(a => (a.fecha_alta || '').startsWith(m.k)).length }));
  const gasto = meses.map(m => ({ l: m.l, v: as.filter(a => (a.fecha_compra || '').startsWith(m.k)).reduce((s, a) => s + (+a.precio || 0), 0) + (D.t.gastos || []).filter(g => (g.fecha || '').startsWith(m.k)).reduce((s, g) => s + (+g.importe || 0), 0) }));
  const eqPorUsuario = activos.length ? (as.filter(a => a.persona_id && persona(a.persona_id)?.activo).length / activos.length).toFixed(1).replace('.', ',') : '0';
  // tarjetas SIM (solo con su permiso)
  const ss = D.t.sims, st = simLibres();
  const simsPor = ss ? [
    { l: 'Con equipo y usuario', v: ss.filter(s => s.activo_id && simPersonaId(s)).length, c: '#0ea5e9' },
    { l: 'Equipo sin usuario', v: ss.filter(s => s.activo_id && !simPersonaId(s)).length, c: '#7dd3fc' },
    { l: 'Solo con usuario', v: ss.filter(s => !s.activo_id && s.persona_id).length, c: '#00a888' },
    { l: 'Sin asignar', v: ss.filter(s => !s.activo_id && !s.persona_id).length, c: '#8b92a3' },
    ...(st ? [{ l: 'Libres (sin línea)', v: Math.max(0, st.libres), c: '#0a9e62' }] : []),
  ] : [];
  const simDpto = new Map();
  (ss || []).forEach(s => { const p = persona(simPersonaId(s)); if (p) { const d = p.departamento || 'Sin departamento'; simDpto.set(d, (simDpto.get(d) || 0) + 1); } });
  const simsDpto = [...simDpto.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([l, v]) => ({ l, v, c: '#0ea5e9' }));
  const prestables = as.filter(a => a.prestamo);

  c.innerHTML = `<div class="kpis">
    ${kpi('💻 Activos', as.length, '#2f5bd3', `${cats.length} tipos`)}
    ${kpi('👤 En uso', n(a => a.estado === 'En uso'), estado('En uso').c, pct(n(a => a.estado === 'En uso')), { estado: 'En uso' })}
    ${kpi('✅ Disponibles', n(a => a.estado === 'Disponible'), estado('Disponible').c, pct(n(a => a.estado === 'Disponible')), { estado: 'Disponible' })}
    ${kpi('🔁 En préstamo', n(a => a.estado === 'Préstamo'), estado('Préstamo').c, venc ? `${venc} vencidos` : `${prestables.filter(a => a.estado === 'Disponible').length} de préstamo libres`, { estado: 'Préstamo' })}
    ${ss ? kpi('📶 Líneas SIM', ss.length, '#0ea5e9', st ? `${st.libres === 1 ? '1 tarjeta libre' : st.libres + ' tarjetas libres'}` : '') : ''}
    ${kpi('⚠️ Estropeados', n(a => a.estado === 'Estropeado'), estado('Estropeado').c, `${n(a => a.estado === 'Reparación')} en reparación`, { estado: 'Estropeado' })}
    ${kpi('👥 Usuarios activos', activos.length, '#00a888', `${ps.length - activos.length} de baja`)}
    ${kpi('📭 Sin equipo', activos.filter(p => !conEquipo.has(p.id)).length, '#8b92a3', `${eqPorUsuario} equipos por usuario`)}
    ${puede('finanzas') ? kpi('💶 Valor del inventario', euros(as.filter(a => !['Punto limpio', 'Extraviado'].includes(a.estado)).reduce((s, a) => s + (+a.precio || 0), 0)).replace(/,\d\d/, ''), '#d28e05', 'precio de compra') : ''}
    </div>
    <div class="charts">
      ${panel('Activos por estado', barras(porEstado), tablaDe(['Estado', 'Activos'], porEstado.map(i => [i.l, i.v])))}
      ${panel('Estado de cada tipo de equipo', apiladas(cats), tablaDe(['Tipo', 'Total', ...ESTADOS.map(e => e.n)], cats.map(k => [k.l, k.total, ...ESTADOS.map(e => k.por[e.n])])))}
      ${panel('Activos por tipo', barras(cats.map(k => ({ l: k.l, v: k.total, c: k.c, ic: k.ic, ir: { categoria: k.id } }))), tablaDe(['Tipo', 'Activos'], cats.map(k => [k.l, k.total])))}
      ${panel('Usuarios activos por departamento', barras(porDpto), tablaDe(['Departamento', 'Usuarios'], porDpto.map(i => [i.l, i.v])))}
      ${panel('Usuarios', barras([{ l: 'Con equipo asignado', v: activos.filter(p => conEquipo.has(p.id)).length, c: '#257de0' }, { l: 'Sin equipo', v: activos.filter(p => !conEquipo.has(p.id)).length, c: '#8b92a3' }, { l: 'Con acceso a la app', v: ps.filter(p => p.login).length, c: '#e24d8b' }, { l: 'De baja', v: ps.length - activos.length, c: '#c3c8d4' }], { total: 0 }))}
      ${ss ? panel('Tarjetas SIM', barras(simsPor, { total: 0 }), tablaDe(['Situación', 'Tarjetas'], simsPor.map(i => [i.l, i.v]))) : ''}
      ${ss && simsDpto.length ? panel('Líneas SIM por departamento', barras(simsDpto), tablaDe(['Departamento', 'Líneas'], simsDpto.map(i => [i.l, i.v]))) : ''}
      ${prestables.length ? panel('Equipos de préstamo', barras(ESTADOS.map(e => ({ l: e.n, v: prestables.filter(a => a.estado === e.n).length, c: e.c, ir: { prestamo: true } })).filter(i => i.v)), tablaDe(['Estado', 'Equipos'], ESTADOS.map(e => [e.n, prestables.filter(a => a.estado === e.n).length]).filter(f => f[1]))) : ''}
      ${panel('Altas de activos (últimos 12 meses)', columnas(altas), tablaDe(['Mes', 'Altas'], altas.map(i => [i.l, i.v])))}
      ${puede('finanzas') ? panel('Gasto en equipos y costes (últimos 12 meses)', columnas(gasto, { fmt: (v) => euros(v).replace(/,\d\d/, ''), color: '#f47230' }), tablaDe(['Mes', 'Gasto'], gasto.map(i => [i.l, euros(i.v)]))) : ''}
    </div>`;
  on(c, '[data-vt]', 'click', (e, b) => { const p = b.closest('.panel'); const t = p.querySelector('.vt').classList.toggle('hidden'); p.querySelector('.vg').classList.toggle('hidden', !t); b.textContent = t ? 'Ver tabla' : 'Ver gráfica'; });
  on(c, '[data-ir]', 'click', (e, b) => acc.ir('activos', JSON.parse(b.dataset.ir)));
}


// ================= exportar =================

const ext = (j) => extras(j).filter(x => x.v).map(x => `${x.l}: ${x.v}`).join('; ');
function conjuntos() {
  const fin = puede('finanzas');
  const c = {
    activos: { l: '💻 Activos', filas: () => D.t.activos || [], cols: [
      ['codigo', 'Código'], ['nombre', 'Nombre'], ['cat', 'Tipo', a => cat(a.categoria_id).nombre], ['marca', 'Marca'], ['modelo', 'Modelo'], ['serial', 'Nº de serie'], ['estado', 'Estado'],
      ['persona', 'Asignado a', a => nomPersona(persona(a.persona_id))], ['p_usuario', 'Usuario (dominio)', a => persona(a.persona_id)?.usuario], ['p_dpto', 'Departamento', a => persona(a.persona_id)?.departamento],
      ['so', 'Sistema operativo', a => textoSO(a)], ['cpu', 'Procesador (CPU)'], ['ram', 'Memoria RAM'], ['discos', 'Disco(s)', a => textoDiscos(a)],
      ['ubicacion', 'Ubicación'], ['fecha_alta', 'Fecha de alta', a => fecha(a.fecha_alta)], ['ticket', 'Ticket Freshdesk'], ['prestamo', 'Equipo de préstamo', a => a.prestamo ? 'Sí' : 'No'],
      ...(D.t.sims ? [['lineas', 'Líneas SIM', a => simsDeActivo(a.id).map(s => telefono(s.numero)).join('; ')]] : []),
      ...(fin ? [['proveedor', 'Proveedor', a => proveedor(a.proveedor_id)?.nombre], ['factura', 'Factura', a => D.ix.adjuntos?.get(a.factura_id)?.nombre], ['fecha_compra', 'Fecha de compra', a => fecha(a.fecha_compra)], ['precio', 'Precio (€)'], ['garantia_hasta', 'Garantía hasta', a => fecha(a.garantia_hasta)]] : []),
      ['notas', 'Notas'], ['extras', 'Campos extra', a => ext(a.extras)]] },
    personas: { l: '👥 Usuarios', filas: () => D.t.personas || [], cols: [
      ['nombre', 'Nombre'], ['apellidos', 'Apellidos'], ['usuario', 'Usuario'], ['email', 'Correo'], ['telefono', 'Teléfono'], ['departamento', 'Departamento'], ['cargo', 'Cargo'], ['ubicacion', 'Ubicación'],
      ['fecha_alta', 'Fecha de alta', p => fecha(p.fecha_alta)], ['fecha_baja', 'Fecha de baja', p => fecha(p.fecha_baja)], ['estado', 'Estado', p => p.activo ? 'Activo' : 'Baja'],
      ['n_eq', 'Nº de equipos', p => (D.t.activos || []).filter(a => a.persona_id === p.id).length], ['eqs', 'Equipos', p => (D.t.activos || []).filter(a => a.persona_id === p.id).map(a => `${a.nombre}${a.serial ? ' (' + a.serial + ')' : ''}`).join('; ')],
      ['acceso', 'Acceso a la app', p => p.login ? ({ superadmin: 'Súper Admin', admin: 'Admin' }[p.rol] || 'Usuario') : ''], ['notas', 'Notas'], ['extras', 'Campos extra', p => ext(p.extras)]] },
  };
  if (D.t.sims) c.sims = { l: '📶 Tarjetas SIM', filas: () => D.t.sims, cols: [
    ['numero', 'Número móvil', s => telefono(s.numero)], ['icc', 'ICC'], ['equipo', 'Equipo', s => activo(s.activo_id)?.nombre], ['codigo', 'Código del equipo', s => activo(s.activo_id)?.codigo],
    ['persona', 'Usuario', s => nomPersona(persona(simPersonaId(s)))], ['dpto', 'Departamento', s => persona(simPersonaId(s))?.departamento], ['fecha_alta', 'Fecha de alta', s => fecha(s.fecha_alta)],
    ['pin', 'PIN', null, true], ['puk', 'PUK', null, true], ['desbloqueo', 'Código de desbloqueo', null, true], ['notas', 'Notas'], ['extras', 'Campos extra', s => ext(s.extras)]] };
  if (D.t.impresoras) c.impresoras = { l: '🖨️ Impresoras', filas: () => D.t.impresoras, cols: [
    ['departamento', 'Departamento'], ['nombre', 'Nombre'], ['marca', 'Marca'], ['modelo', 'Modelo'], ['serial', 'Nº de serie'], ['tipo', 'Tipo'], ['color', 'Impresión', x => x.color ? 'Color' : 'B/N'],
    ['ip', 'IP'], ['sede', 'Sede'], ['servidor', 'Servidor de drivers', x => { try { return (JSON.parse(D.cfg.impresoras_sedes || '[]').find(s => s.sede === x.sede) || {}).servidor; } catch { return null; } }], ['cola', 'Nombre en el servidor'],
    ['red', 'En la red', x => x.estado === 'Baja' || !x.ip || x.red_ok == null ? null : x.red_ok ? 'Responde' : 'No responde'],
    ['proveedor', 'Proveedor', x => proveedor(x.proveedor_id)?.nombre], ['renting', 'Renting', x => x.renting ? 'Sí' : 'No'], ['cuota', 'Cuota al mes (€)'], ['contrato_fin', 'Fin de contrato', x => fecha(x.contrato_fin)],
    ['estado', 'Estado'], ['notas', 'Notas'], ['extras', 'Campos extra', x => ext(x.extras)]] };
  if (D.t.prestamos) c.prestamos = { l: '🔁 Préstamos', filas: () => D.t.prestamos, cols: [['equipo', 'Equipo', p => activo(p.activo_id)?.nombre], ['serial', 'Nº de serie', p => activo(p.activo_id)?.serial], ['persona', 'Usuario', p => nomPersona(persona(p.persona_id))], ['desde', 'Desde', p => fecha(p.desde)], ['hasta', 'Hasta', p => fecha(p.hasta)], ['devuelto', 'Devuelto', p => fecha(p.devuelto)], ['estado', 'Estado', p => p.estado === 'activo' && p.hasta < D.hoy ? 'vencido' : p.estado], ['motivo', 'Motivo']] };
  if (D.t.proveedores) c.proveedores = { l: '🏢 Proveedores', filas: () => D.t.proveedores, cols: [['nombre', 'Nombre'], ['cif', 'CIF'], ['contacto', 'Contacto'], ['email', 'Correo'], ['telefono', 'Teléfono'], ['web', 'Web'], ['n', 'Nº de equipos', p => (D.t.activos || []).filter(a => a.proveedor_id === p.id).length], ['tot', 'Total equipos (€)', p => (D.t.activos || []).filter(a => a.proveedor_id === p.id).reduce((s, a) => s + (+a.precio || 0), 0)], ['notas', 'Notas']] };
  if (D.t.licencias) c.licencias = { l: '🔐 Licencias', filas: () => D.t.licencias, cols: [['nombre', 'Nombre'], ['proveedor', 'Proveedor', l => proveedor(l.proveedor_id)?.nombre], ['coste', 'Coste (€)'], ['periodo', 'Periodo', l => ({ mes: 'Mensual', 'año': 'Anual', unico: 'Único' }[l.periodo])], ['url', 'Web'], ['usuario', 'Usuario'], ['password', 'Contraseña', null, true], ['puestos', 'Puestos'], ['renovacion', 'Renovación', l => fecha(l.renovacion)], ['activa', 'Activa', l => l.activa ? 'Sí' : 'No'], ['notas', 'Notas']] };
  if (D.t.gastos) c.gastos = { l: '🧾 Costes', filas: () => D.t.gastos, cols: [['fecha', 'Fecha', g => fecha(g.fecha)], ['concepto', 'Concepto'], ['partida', 'Partida'], ['proveedor', 'Proveedor', g => proveedor(g.proveedor_id)?.nombre], ['factura', 'Factura'], ['importe', 'Importe (€)'], ['notas', 'Notas']] };
  if (D.t.presupuestos) c.presupuestos = { l: '🎯 Presupuestos', filas: () => D.t.presupuestos, cols: [['anio', 'Año'], ['partida', 'Partida'], ['importe', 'Importe (€)'], ['notas', 'Notas']] };
  if (puede('historico')) c.historico = { l: '🕘 Histórico', filas: null, cols: [['fecha', 'Fecha'], ['operador', 'Quién'], ['entidad', 'Sobre'], ['accion', 'Acción'], ['detalle', 'Detalle']] };
  return c;
}

const EX = { marcados: new Set(['activos']), cols: {}, ver: 'activos', est: '', cat: '' };

function exportar(c) {
  const cs = conjuntos();
  // los códigos (PIN, PUK…) salen desmarcados, salvo si se viene del botón Excel de Tarjetas SIM
  for (const [k, v] of Object.entries(cs)) if (!EX.cols[k]) EX.cols[k] = new Set(v.cols.filter(x => !x[3] || EX.conCodigos === k).map(x => x[0]));
  if (!cs[EX.ver]) EX.ver = 'activos';
  c.innerHTML = `<div style="display:grid;grid-template-columns:300px 1fr;gap:16px;align-items:start">
    <div class="panel"><div class="ph"><h3>1 · ¿Qué quieres sacar?</h3></div><div class="pb lista">${Object.entries(cs).map(([k, v]) => `<div class="item click" data-ver="${k}" style="${EX.ver === k ? 'border-color:var(--primary);background:var(--primary-2)' : ''}"><input type="checkbox" data-mk="${k}" ${EX.marcados.has(k) ? 'checked' : ''} style="width:16px;height:16px"><b class="grow">${v.l}</b><span class="small muted">${v.filas ? v.filas().length : ''}</span></div>`).join('')}
      <div class="row" style="margin-top:6px"><a data-todo="1">Todo</a> · <a data-todo="0">Nada</a></div></div></div>
    <div class="panel"><div class="ph"><h3>2 · Campos de «${cs[EX.ver].l}»</h3><span class="right small"><a data-cols="1">Todos</a> · <a data-cols="0">Ninguno</a></span></div><div class="pb">
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px 16px">${cs[EX.ver].cols.map(([k, l, , sens]) => `<label class="check"><input type="checkbox" data-col="${k}" ${EX.cols[EX.ver].has(k) ? 'checked' : ''}> ${l}${sens ? ' 🔒' : ''}</label>`).join('')}</div>
      ${EX.ver === 'activos' ? `<div class="row" style="margin-top:14px"><span class="small muted">Solo activos en estado</span><select id="ex-est" style="width:180px"><option value="">Todos</option>${ESTADOS.map(e => `<option ${EX.est === e.n ? 'selected' : ''}>${e.n}</option>`).join('')}</select><span class="small muted">de tipo</span><select id="ex-cat" style="width:200px"><option value="">Todos</option>${(D.t.categorias || []).map(k => `<option value="${k.id}" ${+EX.cat === k.id ? 'selected' : ''}>${k.icono} ${esc(k.nombre)}</option>`).join('')}</select></div>` : ''}
      ${EX.ver === 'licencias' ? '<p class="small muted">🔒 La contraseña no se exporta salvo que marques su casilla.</p>' : ''}
      ${EX.ver === 'sims' ? '<p class="small muted">🔒 El PIN, el PUK y el código de desbloqueo no se exportan salvo que marques sus casillas.</p>' : ''}
    </div></div></div>
    <div class="row" style="margin-top:16px"><span class="muted">Cada conjunto marcado sale en su propia hoja del Excel.</span><button class="btn pri right" id="ex-ir">⬇️ Descargar Excel</button></div>`;
  on(c, '[data-ver]', 'click', (e, b) => { if (e.target.matches('input')) return; EX.ver = b.dataset.ver; acc.repintar(); });
  on(c, '[data-mk]', 'change', (e, i) => { i.checked ? EX.marcados.add(i.dataset.mk) : EX.marcados.delete(i.dataset.mk); });
  on(c, '[data-todo]', 'click', (e, a) => { Object.keys(cs).forEach(k => a.dataset.todo === '1' ? EX.marcados.add(k) : EX.marcados.delete(k)); acc.repintar(); });
  on(c, '[data-col]', 'change', (e, i) => { const s = EX.cols[EX.ver]; i.checked ? s.add(i.dataset.col) : s.delete(i.dataset.col); });
  on(c, '[data-cols]', 'click', (e, a) => { EX.cols[EX.ver] = new Set(a.dataset.cols === '1' ? cs[EX.ver].cols.map(x => x[0]) : []); acc.repintar(); });
  $('#ex-est', c)?.addEventListener('change', (e) => { EX.est = e.target.value; });
  $('#ex-cat', c)?.addEventListener('change', (e) => { EX.cat = e.target.value; });
  $('#ex-ir', c).onclick = async (ev) => {
    if (!EX.marcados.size) return toast('Marca al menos un conjunto', 'error');
    const ruta = await dialogo.save({ defaultPath: `Inventario ${D.hoy}.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (!ruta) return;
    ev.target.disabled = true;
    try {
      const hojas = [];
      for (const k of Object.keys(cs).filter(k => EX.marcados.has(k))) {
        const d = cs[k];
        const cols = d.cols.filter(x => EX.cols[k].has(x[0]));
        if (!cols.length) continue;
        let filas = d.filas ? d.filas() : await inv('historico', { limite: 20000 });
        if (k === 'activos') filas = filas.filter(a => (!EX.est || a.estado === EX.est) && (!EX.cat || a.categoria_id === +EX.cat));
        hojas.push({ nombre: d.l.replace(/^\S+\s/, ''), cabeceras: cols.map(x => x[1]), filas: filas.map(f => cols.map(([key, , fn]) => { const v = fn ? fn(f) : f[key]; return v === undefined || v === '' ? null : v; })) });
      }
      if (!hojas.length) throw new Error('No hay ningún campo marcado');
      await inv('exportar_excel', { ruta, hojas });
      toast('Excel guardado');
      modal({ titulo: 'Excel listo', ancho: 420, cuerpo: `<p style="margin:0">Guardado en <span class="mono">${esc(ruta)}</span></p>`, botones: [{ t: 'Cerrar' }, { t: 'Abrir', cls: 'pri', fn: () => inv('abrir_excel', { ruta }) }] });
    } catch (e) { toast(e.message, 'error'); } finally { ev.target.disabled = false; }
  };
}

// ================= importar =================

const DESTINOS = {
  activos: { l: 'Activos', campos: [
    ['nombre', 'Nombre', ['nombre', 'dispositivo', 'equipo', 'nombre disp', 'descripcion']], ['categoria', 'Tipo / categoría', ['tipo', 'categoria']], ['marca', 'Marca', ['marca', 'fabricante']], ['modelo', 'Modelo', ['modelo']],
    ['serial', 'Nº de serie', ['s/n', 'sn', 'serial', 'numero de serie', 'n serie', 'serie']], ['codigo', 'Código', ['codigo', 'etiqueta', 'asset tag']], ['estado', 'Estado', ['estado']],
    ['persona', 'Asignado a (nombre, usuario o correo)', ['asignado', 'asignado a', 'usuario', 'persona', 'empleado']], ['ubicacion', 'Ubicación', ['ubicacion', 'sede', 'oficina']], ['fecha_alta', 'Fecha de alta', ['fecha alta', 'alta', 'fecha de alta']],
    ['ticket', 'Ticket Freshdesk', ['ticket', 'freshdesk']], ['proveedor', 'Proveedor', ['proveedor']], ['fecha_compra', 'Fecha de compra', ['fecha compra', 'fecha de compra', 'compra']], ['precio', 'Precio', ['precio', 'importe', 'coste']],
    ['garantia_hasta', 'Garantía hasta', ['garantia']], ['so', 'Sistema operativo', ['sistema operativo', 'so', 's.o', 'sistema', 'os']], ['cpu', 'Procesador (CPU)', ['cpu', 'procesador']], ['ram', 'Memoria RAM', ['ram', 'memoria', 'memoria ram']],
    ['discos', 'Disco(s)', ['disco', 'discos', 'almacenamiento', 'disco duro', 'hdd', 'ssd']], ['notas', 'Notas', ['notas', 'observaciones', 'comentarios']]] },
  personas: { l: 'Usuarios', campos: [
    ['nombre', 'Nombre', ['nombre']], ['apellidos', 'Apellidos', ['apellidos', 'apellido']], ['usuario', 'Usuario', ['usuario', 'login', 'nombre usuario', 'samaccountname']], ['email', 'Correo', ['correo', 'email', 'e-mail', 'mail']],
    ['telefono', 'Teléfono', ['telefono', 'movil', 'extension']], ['departamento', 'Departamento', ['departamento', 'dpto', 'area']], ['cargo', 'Cargo', ['cargo', 'puesto']], ['ubicacion', 'Ubicación', ['ubicacion', 'sede']],
    ['fecha_alta', 'Fecha de alta', ['fecha alta', 'alta']], ['notas', 'Notas', ['notas', 'observaciones']]] },
  sims: { l: 'Líneas SIM', permiso: 'sims', campos: [
    ['numero', 'Número móvil', ['numero', 'numero movil', 'movil', 'telefono', 'linea', 'numero de telefono']], ['icc', 'ICC', ['icc', 'iccid', 'numero de tarjeta', 'tarjeta']],
    ['equipo', 'Equipo (código, nº de serie o nombre)', ['equipo', 'activo', 'dispositivo', 'codigo', 'imei']], ['persona', 'Usuario, si no va en un equipo (nombre, usuario o correo)', ['usuario', 'asignado', 'asignado a', 'persona', 'empleado']],
    ['pin', 'PIN', ['pin']], ['puk', 'PUK', ['puk']], ['desbloqueo', 'Código de desbloqueo', ['desbloqueo', 'codigo de desbloqueo', 'codigo desbloqueo']],
    ['fecha_alta', 'Fecha de alta', ['fecha alta', 'alta']], ['notas', 'Notas', ['notas', 'observaciones']]] },
  impresoras: { l: 'Impresoras', permiso: 'impresoras', campos: [
    ['nombre', 'Nombre', ['nombre', 'nombre impresora', 'impresora', 'modelo impresora']], ['departamento', 'Departamento', ['departamento', 'dpto', 'area', 'zona']], ['marca', 'Marca', ['marca', 'fabricante']], ['modelo', 'Modelo', ['modelo']],
    ['serial', 'Nº de serie', ['s/n', 'sn', 'serial', 'numero de serie', 'n serie', 'serie']], ['tipo', 'Tipo', ['tipo']], ['color', 'Color o B/N', ['color', 'impresion', 'b/n', 'bn', 'color o b/n']], ['ip', 'IP', ['ip', 'direccion ip', 'direccion']],
    ['sede', 'Sede', ['sede', 'ubicacion']], ['cola', 'Nombre en el servidor', ['cola', 'nombre en el servidor', 'recurso', 'compartida']], ['proveedor', 'Proveedor', ['proveedor']], ['estado', 'Estado', ['estado']], ['notas', 'Notas', ['notas', 'observaciones']]] },
};
/** Cómo se reconoce que una fila ya existe: así se actualiza en vez de repetirla. */
const YA_EXISTE = {
  activos: { l: 'mismo código o nº de serie', buscar: (o) => (D.t.activos || []).find(a => (o.codigo && norm(a.codigo || '') === norm(o.codigo)) || (o.serial && norm(a.serial || '') === norm(o.serial))) },
  personas: { l: 'mismo usuario o correo', buscar: (o) => (D.t.personas || []).find(p => (o.usuario && norm(p.usuario || '') === norm(o.usuario)) || (o.email && norm(p.email || '') === norm(o.email))) },
  sims: { l: 'mismo número', buscar: (o) => { const c = String(o.numero || '').replace(/\D/g, ''); return c && (D.t.sims || []).find(s => String(s.numero || '').replace(/\D/g, '') === c); } },
  impresoras: { l: 'misma IP o nº de serie', buscar: (o) => (D.t.impresoras || []).find(x => (o.ip && norm(x.ip || '') === norm(o.ip)) || (o.serial && norm(x.serial || '') === norm(o.serial))) },
};
const destinos = () => Object.entries(DESTINOS).filter(([, d]) => !d.permiso || puede(d.permiso));
/** dd/mm/aaaa → aaaa-mm-dd */
const fechaISO = (v) => { if (v && /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(v)) { const [dd, mm, yy] = v.split('/'); return `${yy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`; } return v; };

function importar(c) {
  c.innerHTML = `<div class="panel" style="max-width:820px"><div class="pb" style="padding-top:16px">
    <p style="margin-top:0">Carga un Excel con una fila de cabeceras. Después eliges a qué campo va cada columna (se emparejan solas si los nombres se parecen). Las categorías, usuarios y proveedores se buscan por su nombre. Si una fila ya existe (mismo usuario o correo, mismo código o nº de serie, mismo número de línea, misma IP de impresora) se actualiza en vez de repetirse.</p>
    <div class="row"><button class="btn pri" id="im-f">📂 Elegir Excel…</button><button class="btn" id="im-pl">⬇️ Descargar plantilla</button></div></div></div><div id="im-paso" style="margin-top:16px"></div>`;
  $('#im-pl', c).onclick = async () => {
    const ruta = await dialogo.save({ defaultPath: 'Plantilla inventario.xlsx', filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (!ruta) return;
    await inv('exportar_excel', { ruta, hojas: destinos().map(([, d]) => ({ nombre: d.l, cabeceras: d.campos.map(x => x[1]), filas: [] })) }).then(() => toast('Plantilla guardada')).catch(e => toast(e.message, 'error'));
  };
  $('#im-f', c).onclick = async () => {
    const ruta = await dialogo.open({ filters: [{ name: 'Excel', extensions: ['xlsx', 'xls', 'xlsm', 'ods', 'csv'] }] });
    if (!ruta) return;
    try { pasoMapeo($('#im-paso', c), await inv('leer_excel', { ruta })); } catch (e) { toast(e.message, 'error'); }
  };
}

function pasoMapeo(el, hojas) {
  hojas = hojas.filter(h => h.cabeceras.length);
  if (!hojas.length) return toast('El Excel no tiene datos', 'error');
  const adivinar = (n) => /usuar|personal|emplead/i.test(n) ? 'personas' : /impres/i.test(n) && puede('impresoras') ? 'impresoras' : /sim|l[ií]nea|tel[eé]fono|m[oó]vil/i.test(n) && puede('sims') ? 'sims' : 'activos';
  const g = adivinar(hojas[0].nombre);
  let h = 0, dest = g === 'activos' && DESTINOS[destPref] ? destPref : g, dup = 'actualizar';
  const pintar = () => {
    const hoja = hojas[h], d = DESTINOS[dest], clave = dest === 'sims' ? 'numero' : 'nombre';
    const auto = (sin) => hoja.cabeceras.findIndex(x => sin.includes(norm(x).replace(/[^a-z0-9/ ]/g, '').trim()));
    const listas = puede('desplegables_crear') ? { activos: ['marca', 'ubicacion', 'so'], impresoras: ['marca'], personas: ['departamento', 'cargo', 'ubicacion'] }[dest] || [] : [];
    el.innerHTML = `<div class="panel"><div class="ph"><h3>Emparejar columnas</h3></div><div class="pb">
      <div class="row wrap" style="margin-bottom:12px;align-items:flex-end"><label class="f" style="width:240px"><span>Hoja</span><select id="im-h">${hojas.map((x, i) => `<option value="${i}" ${i === h ? 'selected' : ''}>${esc(x.nombre)} (${x.filas.length} filas)</option>`).join('')}</select></label>
      <label class="f" style="width:200px"><span>Importar como</span><select id="im-d">${destinos().map(([k, v]) => `<option value="${k}" ${k === dest ? 'selected' : ''}>${v.l}</option>`).join('')}</select></label>
      <label class="f" style="width:300px"><span>Si ya existe (${YA_EXISTE[dest].l})</span><select id="im-dup"><option value="actualizar" ${dup === 'actualizar' ? 'selected' : ''}>Actualizar sus datos con los del Excel</option><option value="saltar" ${dup === 'saltar' ? 'selected' : ''}>Dejarlo como está (saltar la fila)</option><option value="crear" ${dup === 'crear' ? 'selected' : ''}>Crear otro igualmente</option></select></label></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:8px 18px">${d.campos.map(([k, l, sin]) => { const a = auto(sin); return `<label class="f"><span>${l}${k === clave ? ' *' : ''}</span><select data-map="${k}"><option value="-1">— No importar —</option>${hoja.cabeceras.map((x, i) => `<option value="${i}" ${i === a ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`; }).join('')}</div>
      ${listas.length ? `<label class="check" style="margin-top:12px"><input type="checkbox" id="im-listas" checked> Añadir a los desplegables (Ajustes → Desplegables) lo que sea nuevo en ${listas.map(l => ({ marca: 'marcas', so: 'sistemas operativos', departamento: 'departamentos', cargo: 'cargos', ubicacion: 'ubicaciones' })[l]).join(', ').replace(/, ([^,]*)$/, ' y $1')}</label>` : ''}
      ${dest === 'sims' ? '<p class="small muted" style="margin:10px 0 0">🔒 El PIN, el PUK y el código de desbloqueo se guardan cifrados. Si se indica el equipo, el usuario es el de ese equipo.</p>' : ''}
      <h3 style="margin:16px 0 8px">Vista previa</h3><div class="tabla-wrap" style="max-height:220px"><table class="t"><thead><tr>${hoja.cabeceras.map(x => `<th class="sin">${esc(x)}</th>`).join('')}</tr></thead><tbody>${hoja.filas.slice(0, 5).map(f => `<tr>${hoja.cabeceras.map((_, i) => `<td>${esc(f[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="row" style="margin-top:14px"><span class="muted">${hoja.filas.length} filas</span><button class="btn pri right" id="im-ok">⬆️ Importar ${hoja.filas.length} ${d.l.toLowerCase()}</button></div></div></div>`;
    $('#im-h', el).onchange = (e) => { h = +e.target.value; pintar(); };
    $('#im-d', el).onchange = (e) => { dest = e.target.value; pintar(); };
    $('#im-dup', el).onchange = (e) => { dup = e.target.value; };
    $('#im-ok', el).onclick = async (ev) => {
      const map = Object.fromEntries($$('[data-map]', el).map(s => [s.dataset.map, +s.value]).filter(x => x[1] >= 0));
      if (map[clave] === undefined) return toast(`Empareja al menos la columna «${d.campos.find(c => c[0] === clave)[1]}»`, 'error');
      const avisos = [], origen = [], vistos = new Set();
      let nAct = 0, nSalt = 0;
      const buscarPersona = (t) => { const n = norm(t); return (D.t.personas || []).find(p => [nomPersona(p), p.usuario, p.email].some(x => x && norm(x) === n)); };
      const buscarEquipo = (t) => { const n = norm(t); return (D.t.activos || []).find(a => [a.codigo, a.serial].some(x => x && norm(x) === n)) || (D.t.activos || []).find(a => norm(a.nombre || '') === n); };
      // claves para no repetir dentro del mismo Excel
      const llaves = (o) => dest === 'impresoras' ? [o.ip && 'i' + norm(o.ip), o.serial && 's' + norm(o.serial)] : dest === 'personas' ? [o.usuario && 'u' + norm(o.usuario), o.email && 'e' + norm(o.email)] : dest === 'sims' ? ['n' + String(o.numero || '').replace(/\D/g, '')] : [o.codigo && 'c' + norm(o.codigo), o.serial && 's' + norm(o.serial)];
      const filas = [];
      hoja.filas.forEach((f, i) => {
        const g = (k) => map[k] === undefined ? null : f[map[k]];
        const s = (k) => { const v = g(k); return v === null || v === undefined ? null : String(v).trim(); };
        if (!s(clave)) return;
        const o = {};
        if (dest === 'personas') { for (const [k] of DESTINOS.personas.campos) if (map[k] !== undefined) o[k] = s(k); }
        else if (dest === 'impresoras') {
          for (const k of ['nombre', 'departamento', 'marca', 'modelo', 'serial', 'ip', 'sede', 'cola', 'notas']) if (map[k] !== undefined) o[k] = s(k);
          if (s('tipo')) o.tipo = TIPOS.find(t => norm(t) === norm(s('tipo'))) || s('tipo');
          if (s('color')) o.color = /color|^s[ií]$|^1$/i.test(s('color')) && !/^b\s*\/?\s*n|negro/i.test(s('color')) ? 1 : 0;
          if (s('estado')) { const e = ESTADOS_IMP.find(x => norm(x.n) === norm(s('estado'))); if (e) o.estado = e.n; }
          if (s('proveedor') && D.t.proveedores) { const p = D.t.proveedores.find(x => norm(x.nombre) === norm(s('proveedor'))); if (p) o.proveedor_id = p.id; else avisos.push(`Fila ${i + 2}: proveedor «${s('proveedor')}» no encontrado`); }
        }
        else if (dest === 'sims') {
          for (const k of ['numero', 'icc', 'pin', 'puk', 'desbloqueo', 'notas', 'fecha_alta']) if (map[k] !== undefined) o[k] = s(k);
          if (s('equipo')) { const a = buscarEquipo(s('equipo')); if (a) o.activo_id = a.id; else avisos.push(`Fila ${i + 2}: equipo «${s('equipo')}» no encontrado`); }
          if (!o.activo_id && s('persona')) { const p = buscarPersona(s('persona')); if (p) o.persona_id = p.id; else avisos.push(`Fila ${i + 2}: usuario «${s('persona')}» no encontrado`); }
        } else {
          for (const k of ['nombre', 'marca', 'modelo', 'serial', 'codigo', 'ubicacion', 'ticket', 'notas', 'fecha_alta', 'fecha_compra', 'garantia_hasta', 'cpu', 'ram']) if (map[k] !== undefined) o[k] = s(k);
          if (s('so')) { const t = s('so'), so = opciones('so').find(x => norm(t).startsWith(norm(x))); if (so) { o.so = so; const r = t.slice(so.length).trim(); if (r) o.so_version = r; } else o.so = t; }
          if (s('discos')) { const ds = leerDiscos(s('discos')); if (ds.length) o.discos = JSON.stringify(ds); }
          if (map.precio !== undefined) { const v = g('precio'); o.precio = typeof v === 'number' ? v : (parseFloat(String(v || '').replace(/[€\s.]/g, '').replace(',', '.')) || null); }
          if (s('categoria')) { const k = (D.t.categorias || []).find(x => norm(x.nombre) === norm(s('categoria'))); if (k) o.categoria_id = k.id; else avisos.push(`Fila ${i + 2}: tipo «${s('categoria')}» no existe`); }
          if (s('estado')) { const e = ESTADOS.find(x => norm(x.n) === norm(s('estado'))); if (e) o.estado = e.n; }
          if (s('persona')) { const p = buscarPersona(s('persona')); if (p) o.persona_id = p.id; else avisos.push(`Fila ${i + 2}: usuario «${s('persona')}» no encontrado`); }
          if (s('proveedor') && D.t.proveedores) { const p = D.t.proveedores.find(x => norm(x.nombre) === norm(s('proveedor'))); if (p) o.proveedor_id = p.id; }
        }
        for (const k of ['fecha_alta', 'fecha_compra', 'garantia_hasta']) if (o[k]) o[k] = fechaISO(o[k]);
        const ll = llaves(o).filter(Boolean);
        if (dup !== 'crear' && ll.some(x => vistos.has(x))) { avisos.push(`Fila ${i + 2}: repetida en el propio Excel, se salta`); nSalt++; return; }
        ll.forEach(x => vistos.add(x));
        const ya = dup === 'crear' ? null : YA_EXISTE[dest].buscar(o);
        if (ya && dup === 'saltar') { nSalt++; return; }
        if (ya) { for (const k of Object.keys(o)) if (o[k] === null || o[k] === '') delete o[k]; o.id = ya.id; nAct++; }
        filas.push(o); origen.push(i + 2);
      });
      if (!filas.length) return toast(nSalt ? `No hay nada nuevo: ${nSalt} filas ya existían` : 'No hay filas con datos', 'error');
      const añadir = listas.length && $('#im-listas', el)?.checked;
      ev.target.disabled = true;
      try {
        const n = await inv('guardar_varios', { tabla: dest, filas });
        let nOp = 0;
        if (añadir) for (const l of listas) {
          const hay = new Set(opciones(l).map(v => v.toLowerCase()));
          const nuevos = [...new Map(filas.map(o => (o[l] || '').trim()).filter(v => v && !hay.has(v.toLowerCase())).map(v => [v.toLowerCase(), v])).values()];
          nOp += await añadirALista(l, nuevos);
        }
        await acc.refrescar();
        const pl = (k, uno, varios) => `${k} ${k === 1 ? uno : varios}`;
        const partes = [pl(n - nAct, 'nuevo', 'nuevos'), nAct && pl(nAct, 'actualizado', 'actualizados'), nSalt && pl(nSalt, 'saltado', 'saltados'), nOp && pl(nOp, 'opción nueva en los desplegables', 'opciones nuevas en los desplegables')].filter(Boolean).join(' · ');
        toast(`${d.l}: ${partes}`);
        if (avisos.length) modal({ titulo: 'Importado con avisos', cuerpo: `<p>${partes}. Revisa esto:</p><ul class="small">${avisos.slice(0, 80).map(a => `<li>${esc(a)}</li>`).join('')}</ul>` });
      } catch (e) {
        // el servidor numera las filas que se le envían: se traduce a la fila del Excel
        toast(e.message.replace(/^Fila (\d+):/, (_, k) => `Fila ${origen[+k - 2] ?? k} del Excel:`) + ' — no se ha importado nada', 'error');
        ev.target.disabled = false;
      }
    };
  };
  pintar();
}
