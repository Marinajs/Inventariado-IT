// Pestaña Gestión financiera: resumen, proveedores, licencias, presupuestos y gastos.
import { D, acc, FICHAS, inv, $, esc, on, toast, puede, modal, confirmar, form, leerForm, fecha, euros, proveedor, activo, cat, tagCat, badgeEstado, miniatura, colorDe, norm, ordenar, th, activarOrden, PALETA, opciones } from './core.js';
import { tabAdjuntos, adjuntosDe } from './comunes.js';
import { esFactura, equiposDeFactura, factura, abrirFactura, dialogoEquiposFactura } from './facturas.js';

let sub = 'resumen';
let anio = null;
const FL = { q: '', orden: { k: 'nombre', dir: 1 } };
const FG = { orden: { k: 'fecha', dir: -1 } };

const anual = (l) => !l.activa ? 0 : (l.periodo === 'mes' ? (+l.coste || 0) * 12 : l.periodo === 'año' ? (+l.coste || 0) : 0);
const mensual = (l) => anual(l) / 12;
const PERIODO = { mes: '/mes', 'año': '/año', unico: ' (pago único)' };

export function render(el) {
  if (!puede('finanzas')) sub = 'licencias';
  if (!anio) anio = +D.hoy.slice(0, 4);
  const subs = [
    ...(puede('finanzas') ? [['resumen', '📈 Resumen'], ['proveedores', '🏢 Proveedores'], ['presupuestos', '🎯 Presupuestos'], ['gastos', '🧾 Costes']] : []),
    ...(puede('licencias') ? [['licencias', '🔐 Licencias']] : []),
  ];
  el.innerHTML = `<div class="cabecera"><div><h1>Gestión financiera</h1><div class="sub">Presupuestos, costes, proveedores y licencias en un solo sitio</div></div><div class="right row" id="fin-acc"></div></div>
    <div class="tabs">${subs.map(([k, l]) => `<button class="tab ${k === sub ? 'on' : ''}" data-sub="${k}">${l}</button>`).join('')}</div><div id="fin"></div>`;
  on(el, '[data-sub]', 'click', (e, b) => { sub = b.dataset.sub; acc.repintar(); });
  const c = $('#fin', el), a = $('#fin-acc', el);
  ({ resumen, proveedores, presupuestos, gastos, licencias })[sub](c, a, el);
}

// ================= resumen =================

function gastoAnio(y) {
  const ys = String(y);
  const hw = (D.t.activos || []).filter(a => (a.fecha_compra || '').startsWith(ys) && a.precio).reduce((s, a) => s + +a.precio, 0);
  const gs = (D.t.gastos || []).filter(g => (g.fecha || '').startsWith(ys));
  const lic = (D.t.licencias || []).reduce((s, l) => s + anual(l), 0) * (y === +D.hoy.slice(0, 4) || y > +D.hoy.slice(0, 4) ? 1 : 0);
  const porPartida = new Map([['Hardware', hw], ['Licencias', puede('licencias') || (D.t.licencias || []).length ? lic : 0]]);
  for (const g of gs) { const k = g.partida || 'Otros'; porPartida.set(k, (porPartida.get(k) || 0) + (+g.importe || 0)); }
  return { total: [...porPartida.values()].reduce((s, v) => s + v, 0), porPartida };
}

function resumen(c, a) {
  const anios = new Set([+D.hoy.slice(0, 4)]);
  (D.t.presupuestos || []).forEach(p => anios.add(+p.anio));
  (D.t.activos || []).forEach(x => x.fecha_compra && anios.add(+x.fecha_compra.slice(0, 4)));
  (D.t.gastos || []).forEach(x => x.fecha && anios.add(+x.fecha.slice(0, 4)));
  a.innerHTML = `<label class="row small muted">Año <select id="anio" style="width:110px">${[...anios].sort((x, y) => y - x).map(y => `<option ${y === anio ? 'selected' : ''}>${y}</option>`).join('')}</select></label>`;
  $('#anio', a).onchange = (e) => { anio = +e.target.value; acc.repintar(); };
  const pres = (D.t.presupuestos || []).filter(p => +p.anio === anio);
  const presTotal = pres.reduce((s, p) => s + (+p.importe || 0), 0);
  const g = gastoAnio(anio);
  const licMes = (D.t.licencias || []).reduce((s, l) => s + mensual(l), 0);
  const restante = presTotal - g.total;
  const partidas = new Set([...pres.map(p => p.partida), ...[...g.porPartida.entries()].filter(([, v]) => v).map(([k]) => k)]);
  const filas = [...partidas].map(k => ({ k, p: pres.filter(x => x.partida === k).reduce((s, x) => s + (+x.importe || 0), 0), g: g.porPartida.get(k) || 0 })).sort((x, y) => (y.p || y.g) - (x.p || x.g));
  // proveedores con más gasto en el año
  const porProv = new Map();
  (D.t.activos || []).filter(x => (x.fecha_compra || '').startsWith(anio) && x.proveedor_id && x.precio).forEach(x => porProv.set(x.proveedor_id, (porProv.get(x.proveedor_id) || 0) + +x.precio));
  (D.t.gastos || []).filter(x => (x.fecha || '').startsWith(anio) && x.proveedor_id).forEach(x => porProv.set(x.proveedor_id, (porProv.get(x.proveedor_id) || 0) + (+x.importe || 0)));
  const top = [...porProv.entries()].sort((x, y) => y[1] - x[1]).slice(0, 8);
  const maxTop = top[0]?.[1] || 1;
  c.innerHTML = `<div class="kpis">
    <div class="kpi" style="--k:#257de0"><div class="l">🎯 Presupuesto ${anio}</div><div class="v">${euros(presTotal)}</div><div class="s">${pres.length} partidas</div></div>
    <div class="kpi" style="--k:#f47230"><div class="l">💸 Gastado</div><div class="v">${euros(g.total)}</div><div class="s">${presTotal ? Math.round(g.total / presTotal * 100) + '% del presupuesto' : 'sin presupuesto'}</div></div>
    <div class="kpi" style="--k:${restante < 0 ? '#d63a3a' : '#0a9e62'}"><div class="l">${restante < 0 ? '🔴 Por encima' : '🟢 Queda'}</div><div class="v">${euros(Math.abs(restante))}</div></div>
    <div class="kpi" style="--k:#6a4ce2"><div class="l">🔐 Licencias</div><div class="v">${euros(licMes)}<span class="small muted">/mes</span></div><div class="s">${euros(licMes * 12)} al año</div></div></div>
    <div class="charts">
      <div class="panel"><div class="ph"><h3>Presupuesto frente a gasto por partida</h3></div><div class="pb">${filas.length ? filas.map(f => {
        const pct = f.p ? Math.min(100, f.g / f.p * 100) : 100, over = f.p && f.g > f.p, col = over ? '#d63a3a' : f.p ? '#257de0' : '#8b92a3';
        return `<div style="margin-bottom:12px" data-tip="<b>${esc(f.k)}</b><br>Gastado ${euros(f.g)}<br>Presupuesto ${f.p ? euros(f.p) : '—'}"><div class="row small"><b>${esc(f.k)}</b><span class="right">${euros(f.g)} <span class="muted">/ ${f.p ? euros(f.p) : 'sin presupuesto'}</span></span></div><div class="meter" style="margin-top:4px"><div style="width:${pct}%;background:${col}"></div></div>${over ? `<div class="small" style="color:var(--bad)">Supera en ${euros(f.g - f.p)}</div>` : ''}</div>`;
      }).join('') : '<div class="muted">Sin datos este año. Añade presupuestos y costes, o precios y fechas de compra a los activos.</div>'}
      <div class="small muted">Hardware = precio de los activos con fecha de compra en ${anio}. Licencias = coste anual de las licencias activas.</div></div></div>
      <div class="panel"><div class="ph"><h3>Proveedores con más gasto en ${anio}</h3></div><div class="pb"><div class="barras">${top.length ? top.map(([id, v]) => `<div class="fila" data-prov="${id}" style="cursor:pointer" data-tip="${esc(proveedor(id)?.nombre)}: ${euros(v)}"><span class="lab">${esc(proveedor(id)?.nombre || '¿?')}</span><div class="pista"><div class="rel" style="width:${v / maxTop * 100}%;background:#f47230"></div></div><span class="val">${euros(v).replace(/,\d\d/, '')}</span></div>`).join('') : '<div class="muted">Sin compras con proveedor este año</div>'}</div></div></div>
    </div>`;
  on(c, '[data-prov]', 'click', (e, b) => abrirProveedor(+b.dataset.prov));
}

// ================= proveedores =================

function comprasDe(id) { return (D.t.activos || []).filter(a => a.proveedor_id === id); }

function proveedores(c, a) {
  a.innerHTML = '<button class="btn pri" id="np">＋ Nuevo proveedor</button>';
  $('#np', a).onclick = () => formProveedor();
  const ps = (D.t.proveedores || []).slice().sort((x, y) => x.nombre.localeCompare(y.nombre));
  c.innerHTML = ps.length ? `<div class="grid-cards">${ps.map(p => {
    const cs = comprasDe(p.id), tot = cs.reduce((s, x) => s + (+x.precio || 0), 0) + (D.t.gastos || []).filter(g => g.proveedor_id === p.id).reduce((s, g) => s + (+g.importe || 0), 0), col = colorDe(p.nombre);
    return `<div class="card" data-prov="${p.id}"><span class="franja" style="background:${col}"></span><div class="cb" style="padding:14px 14px 14px 18px"><div class="row"><span class="avatar md" style="background:${col}">${esc(p.nombre[0].toUpperCase())}</span><div class="grow"><b>${esc(p.nombre)}</b><div class="small muted">${esc(p.contacto || p.email || p.web || '')}</div></div></div>
      <div class="row small"><span class="tag">💻 ${cs.length} equipos</span><span class="tag">💶 ${euros(tot)}</span></div></div></div>`;
  }).join('')}</div>` : '<div class="vacio"><div class="e">🏢</div>Sin proveedores. Añádelos y luego elige el proveedor en cada activo.</div>';
  on(c, '[data-prov]', 'click', (e, b) => abrirProveedor(+b.dataset.prov));
}

export function abrirProveedor(id) {
  if (!puede('finanzas')) return;
  const m = modal({ titulo: 'Proveedor', ancho: 960, alCerrar: () => FICHAS.delete(pintar) });
  function pintar() {
    const p = D.ix.proveedores.get(id);
    if (!p) { m.cerrar(); return; }
    const cs = comprasDe(id).sort((x, y) => (y.fecha_compra || '').localeCompare(x.fecha_compra || ''));
    const gs = (D.t.gastos || []).filter(g => g.proveedor_id === id);
    const ls = (D.t.licencias || []).filter(l => l.proveedor_id === id);
    const facs = adjuntosDe('proveedor', id).filter(esFactura);
    const tot = cs.reduce((s, x) => s + (+x.precio || 0), 0), totG = gs.reduce((s, g) => s + (+g.importe || 0), 0);
    const datos = [['CIF', esc(p.cif)], ['Contacto', esc(p.contacto)], ['Correo', p.email && `<a data-url="mailto:${esc(p.email)}">${esc(p.email)}</a>`], ['Teléfono', esc(p.telefono)], ['Web', p.web && `<a data-url="${esc(p.web)}">${esc(p.web)} ↗</a>`]].filter(d => d[1]);
    m.body.innerHTML = `<div class="row" style="margin-bottom:12px"><span class="avatar lg" style="background:${colorDe(p.nombre)};width:64px;height:64px;font-size:24px">${esc(p.nombre[0].toUpperCase())}</span><div class="grow"><h2>${esc(p.nombre)}</h2><div class="muted">${cs.length} equipos · ${euros(tot + totG)} en total</div></div>
      <button class="btn sm" data-x="editar">✏️ Editar</button><button class="btn sm peligro" data-x="borrar">🗑 Eliminar</button></div>
      <div class="datos" style="margin-bottom:14px">${datos.map(d => `<div class="dato"><div class="k">${d[0]}</div><div class="v">${d[1]}</div></div>`).join('')}${p.notas ? `<div class="dato ancho"><div class="k">Notas</div><div class="v">${esc(p.notas)}</div></div>` : ''}</div>
      <h3 style="margin-bottom:8px">Dispositivos comprados</h3>
      ${cs.length ? `<div class="tabla-wrap"><table class="t"><thead><tr><th class="sin"></th><th class="sin">Fecha de compra</th><th class="sin">Equipo</th><th class="sin">Tipo</th><th class="sin">S/N</th><th class="sin">Estado</th><th class="sin">Factura</th><th class="sin num">Precio</th></tr></thead><tbody>
        ${cs.map(x => `<tr data-act="${x.id}"><td>${miniatura(x)}</td><td>${fecha(x.fecha_compra) || '<span class="muted">—</span>'}</td><td><b>${esc(x.nombre)}</b></td><td>${tagCat(x.categoria_id)}</td><td class="mono">${esc(x.serial || '')}</td><td>${badgeEstado(x.estado)}</td><td class="small">${factura(x.factura_id) ? `<a data-factura="${x.factura_id}" title="Abrir la factura">🧾 ${esc(factura(x.factura_id).nombre)}</a>` : '<span class="muted">—</span>'}</td><td class="num">${euros(x.precio)}</td></tr>`).join('')}
        <tr><td colspan="7" style="text-align:right"><b>Total</b></td><td class="num"><b>${euros(tot)}</b></td></tr></tbody></table></div>` : '<div class="muted">Ningún activo tiene este proveedor.</div>'}
      ${gs.length ? `<h3 style="margin:16px 0 8px">Otros costes</h3><div class="lista">${gs.map(g => `<div class="item">🧾<div class="grow"><b>${esc(g.concepto)}</b><div class="small muted">${fecha(g.fecha)} · ${esc(g.partida || '')}</div></div><b>${euros(g.importe)}</b></div>`).join('')}</div>` : ''}
      ${ls.length && puede('licencias') ? `<h3 style="margin:16px 0 8px">Licencias</h3><div class="lista">${ls.map(l => `<div class="item">🔐<div class="grow"><b>${esc(l.nombre)}</b></div><b>${euros(l.coste)}${PERIODO[l.periodo] || ''}</b></div>`).join('')}</div>` : ''}
      <h3 style="margin:16px 0 8px">Facturas de compra</h3>
      ${facs.length ? `<div class="lista">${facs.map(f => { const n = equiposDeFactura(f.id).length; return `<div class="item click" data-factura="${f.id}" title="Abrir la factura"><span style="font-size:22px">🧾</span><div class="grow"><b>${esc(f.nombre)}</b><div class="small muted">${fecha((f.fecha || '').slice(0, 10))} · ${n ? `${n} equipo${n === 1 ? '' : 's'}` : 'sin equipos ligados'}</div></div>${puede('activos_crear') ? `<button class="btn sm" data-ligar="${f.id}" title="Marcar los equipos de esta compra">🔗 Equipos…</button>` : ''}</div>`; }).join('')}</div>`
        : '<div class="small muted">Adjunta la factura abajo con el tipo de documento de facturas y después pulsa «🔗 Equipos…» para marcar los equipos de esa compra.</div>'}
      <h3 style="margin:16px 0 8px">Documentos (facturas, contratos, presupuestos…)</h3><div id="adj"></div>`;
    // al adjuntar, el tipo propuesto es el de facturas (en Ajustes puede llamarse «Factura» o «Facturas»)
    tabAdjuntos(m.body.querySelector('#adj'), 'proveedor', id, pintar, opciones('documento').find(t => /factura/i.test(t)));
  }
  FICHAS.add(pintar);
  m.body.addEventListener('click', async (e) => {
    const lg = e.target.closest('[data-ligar]'); if (lg) return dialogoEquiposFactura(+lg.dataset.ligar);
    const fc = e.target.closest('[data-factura]'); if (fc) return abrirFactura(fc.dataset.factura);
    const t = e.target.closest('[data-act]'); if (t) return acc.abrirActivo(+t.dataset.act);
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'editar') formProveedor(id);
    if (x === 'borrar') {
      if (!await confirmar('¿Eliminar este proveedor? Sus equipos, licencias y costes se quedan sin proveedor, y se borran sus documentos y facturas.', { peligro: true, si: 'Eliminar' })) return;
      await inv('eliminar', { tabla: 'proveedores', id }).catch(er => toast(er.message, 'error')); await acc.refrescar();
    }
  });
  pintar();
}
acc.abrirProveedor = abrirProveedor;

function formProveedor(id = null) {
  const p = id ? D.ix.proveedores.get(id) : {};
  const defs = [{ n: 'nombre', l: 'Nombre', req: true, c: 'c2' }, { n: 'cif', l: 'CIF' }, { n: 'contacto', l: 'Persona de contacto' }, { n: 'email', l: 'Correo', t: 'email', c: 'c2' }, { n: 'telefono', l: 'Teléfono' }, { n: 'web', l: 'Web' }, { n: 'notas', l: 'Notas', t: 'textarea', c: 'c4' }];
  guardarSimple('proveedores', id, defs, p, id ? 'Editar proveedor' : 'Nuevo proveedor');
}

function guardarSimple(tabla, id, defs, v, titulo, ancho = 640) {
  modal({
    titulo, ancho, cuerpo: `<div class="form">${form(defs, v)}</div>`,
    botones: [{ t: 'Cancelar' }, {
      t: 'Guardar', cls: 'pri', fn: async (m) => {
        const d = leerForm(m.body, defs); if (!d) return false;
        if (id) d.id = id;
        await inv('guardar', { tabla, datos: d });
        toast('Guardado'); await acc.refrescar();
      },
    }],
  });
}

// ================= licencias =================

function licencias(c, a) {
  a.innerHTML = '<input type="search" id="lq" placeholder="Buscar licencia…" style="width:220px"><button class="btn pri" id="nl">＋ Nueva licencia</button>';
  $('#lq', a).value = FL.q;
  $('#lq', a).oninput = (e) => { FL.q = e.target.value; pintarL(); };
  $('#nl', a).onclick = () => formLicencia();
  const ls = D.t.licencias || [];
  const tm = ls.reduce((s, l) => s + mensual(l), 0);
  c.innerHTML = `<div class="kpis"><div class="kpi" style="--k:#6a4ce2"><div class="l">Coste mensual</div><div class="v">${euros(tm)}</div></div><div class="kpi" style="--k:#257de0"><div class="l">Coste anual</div><div class="v">${euros(tm * 12)}</div></div>
    <div class="kpi" style="--k:#0a9e62"><div class="l">Licencias activas</div><div class="v">${ls.filter(l => l.activa).length}</div><div class="s">${ls.filter(l => !l.activa).length} canceladas</div></div>
    <div class="kpi" style="--k:#d48a00"><div class="l">Renuevan en 30 días</div><div class="v">${ls.filter(l => l.activa && l.renovacion && l.renovacion >= D.hoy && l.renovacion <= sumar30()).length}</div></div></div>
    <div class="panel" style="padding:4px 0" id="ll"></div>`;
  function pintarL() {
    const t = norm(FL.q);
    const vs = ls.filter(l => !t || norm([l.nombre, l.url, l.usuario, l.notas, proveedor(l.proveedor_id)?.nombre].join(' ')).includes(t)).sort((x, y) => (y.activa - x.activa) || x.nombre.localeCompare(y.nombre));
    $('#ll', c).innerHTML = vs.length ? vs.map(l => {
      const col = colorDe(l.nombre), renueva = l.renovacion && l.renovacion <= sumar30() && l.activa;
      return `<div class="lic" style="${l.activa ? '' : 'opacity:.5'}"><span class="fr" style="background:${col}"></span>
        <div><b style="font-size:15px">${esc(l.nombre)}</b>${l.activa ? '' : ' <span class="tag">Cancelada</span>'}<div class="small muted">${esc(proveedor(l.proveedor_id)?.nombre || '')}${l.puestos ? ` · ${l.puestos} puestos` : ''}</div></div>
        <div><b>${euros(l.coste)}</b><span class="muted">${PERIODO[l.periodo] || ''}</span><div class="small muted">${l.periodo === 'mes' ? euros(anual(l)) + '/año' : l.periodo === 'año' ? euros(mensual(l)) + '/mes' : ''}</div></div>
        <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${l.url ? `<a data-url="${esc(l.url)}" title="${esc(l.url)}">🌐 ${esc(l.url.replace(/^https?:\/\//, ''))}</a>` : '<span class="muted">—</span>'}</div>
        <div class="secreto">${l.usuario ? `<span class="small muted">Usuario</span> <code>${esc(l.usuario)}</code><button class="mini" data-copia="${esc(l.usuario)}" title="Copiar usuario">📋</button>` : ''}</div>
        <div class="secreto">${l.password ? `<span class="small muted">Pass</span> <code data-pw="${l.id}">••••••••</code><button class="mini" data-ver="${l.id}" title="Ver">👁</button><button class="mini" data-copiapw="${l.id}" title="Copiar contraseña">📋</button>` : ''}</div>
        <div class="row">${renueva ? `<span class="tag" style="color:var(--warn)" title="Renovación">⏳ ${fecha(l.renovacion)}</span>` : l.renovacion ? `<span class="small muted" title="Renovación">${fecha(l.renovacion)}</span>` : ''}<button class="btn sm" data-edit="${l.id}">✏️</button></div></div>`;
    }).join('') : '<div class="vacio"><div class="e">🔐</div>Sin licencias. Ejemplo: DROPBOX · 50 €/mes · www.dropbox.com · usuario y contraseña.</div>';
  }
  pintarL();
  on(c, '[data-copia]', 'click', (e, b) => { navigator.clipboard.writeText(b.dataset.copia); toast('Usuario copiado'); });
  on(c, '[data-copiapw]', 'click', (e, b) => { navigator.clipboard.writeText(D.ix.licencias.get(+b.dataset.copiapw).password); toast('Contraseña copiada'); });
  on(c, '[data-ver]', 'click', (e, b) => { const code = c.querySelector(`[data-pw="${b.dataset.ver}"]`); const l = D.ix.licencias.get(+b.dataset.ver); code.textContent = code.textContent.startsWith('•') ? l.password : '••••••••'; });
  on(c, '[data-edit]', 'click', (e, b) => formLicencia(+b.dataset.edit));
}
const sumar30 = () => { const d = new Date(D.hoy + 'T12:00:00'); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10); };

function formLicencia(id = null) {
  const l = id ? D.ix.licencias.get(id) : { periodo: 'mes', activa: 1 };
  const defs = [{ n: 'nombre', l: 'Nombre', req: true, c: 'c2', ph: 'Ej.: Dropbox Business' }, { n: 'proveedor_id', l: 'Proveedor', t: 'proveedor', c: 'c2' },
    { n: 'coste', l: 'Coste (€)', t: 'number', step: '0.01' }, { n: 'periodo', l: 'Periodicidad', t: 'select', op: [['mes', 'Al mes'], ['año', 'Al año'], ['unico', 'Pago único']] }, { n: 'puestos', l: 'Puestos / usuarios', t: 'number', step: '1' }, { n: 'renovacion', l: 'Renovación', t: 'date' },
    { n: 'url', l: 'Web de acceso', c: 'c4', ph: 'www.dropbox.com' }, { n: 'usuario', l: 'Usuario', c: 'c2' }, { n: 'password', l: 'Contraseña', c: 'c2' },
    { n: 'notas', l: 'Notas', t: 'textarea', c: 'c4' }, { n: 'activa', l: 'Licencia activa (cuenta en el coste)', t: 'check', c: 'c4' }];
  modal({
    titulo: id ? 'Editar licencia' : 'Nueva licencia', ancho: 680, cuerpo: `<div class="form">${form(defs, l)}</div><p class="small muted">La contraseña se guarda cifrada y solo la ven quienes tienen el permiso «Licencias».</p>`,
    botones: [...(id ? [{ t: '🗑 Eliminar', cls: 'peligro', izq: true, fn: async () => { if (!await confirmar('¿Eliminar esta licencia?', { peligro: true, si: 'Eliminar' })) return false; await inv('eliminar', { tabla: 'licencias', id }); await acc.refrescar(); } }] : []),
      { t: 'Cancelar' }, {
        t: 'Guardar', cls: 'pri', fn: async (m) => {
          const d = leerForm(m.body, defs); if (!d) return false;
          if (id) d.id = id;
          await inv('guardar', { tabla: 'licencias', datos: d });
          toast('Licencia guardada'); await acc.refrescar();
        },
      }],
  });
}

// ================= presupuestos =================

function presupuestos(c, a) {
  a.innerHTML = `<label class="row small muted">Año <input type="number" id="pa" value="${anio}" style="width:90px"></label><button class="btn pri" id="np">＋ Partida</button>`;
  $('#pa', a).onchange = (e) => { anio = +e.target.value; acc.repintar(); };
  $('#np', a).onclick = () => formPresupuesto();
  const ps = (D.t.presupuestos || []).filter(p => +p.anio === anio);
  const g = gastoAnio(anio);
  c.innerHTML = `<div class="tabla-wrap"><table class="t"><thead><tr><th class="sin">Partida</th><th class="sin num">Presupuesto</th><th class="sin num">Gastado</th><th class="sin" style="width:30%">Consumo</th><th class="sin">Notas</th></tr></thead><tbody>
    ${ps.map(p => { const gs = g.porPartida.get(p.partida) || 0, pct = p.importe ? gs / p.importe * 100 : 0; return `<tr data-pres="${p.id}"><td><b>${esc(p.partida)}</b></td><td class="num">${euros(p.importe)}</td><td class="num">${euros(gs)}</td><td><div class="meter"><div style="width:${Math.min(100, pct)}%;background:${pct > 100 ? '#d63a3a' : '#257de0'}"></div></div><span class="small muted">${Math.round(pct)}%</span></td><td class="small muted">${esc(p.notas || '')}</td></tr>`; }).join('') || `<tr><td colspan="5" class="vacio">Sin partidas para ${anio}. Crea por ejemplo «Hardware», «Licencias», «Formación», «Mantenimiento».</td></tr>`}
    ${ps.length ? `<tr><td><b>Total</b></td><td class="num"><b>${euros(ps.reduce((s, p) => s + (+p.importe || 0), 0))}</b></td><td class="num"><b>${euros(g.total)}</b></td><td colspan="2"></td></tr>` : ''}</tbody></table></div>
    <p class="small muted">Los activos cuentan en la partida «Hardware» y las licencias en «Licencias»; los costes, en la partida que les pongas.</p>`;
  on(c, '[data-pres]', 'click', (e, r) => formPresupuesto(+r.dataset.pres));
}
function formPresupuesto(id = null) {
  const p = id ? D.ix.presupuestos.get(id) : { anio };
  const partidas = [...new Set(['Hardware', 'Licencias', 'Mantenimiento', 'Formación', 'Comunicaciones', ...(D.t.presupuestos || []).map(x => x.partida), ...(D.t.gastos || []).map(x => x.partida).filter(Boolean)])];
  const defs = [{ n: 'anio', l: 'Año', t: 'number', req: true }, { n: 'partida', l: 'Partida', req: true, dl: partidas }, { n: 'importe', l: 'Importe (€)', t: 'number', step: '0.01', c: 'c2' }, { n: 'notas', l: 'Notas', c: 'c4' }];
  modal({
    titulo: id ? 'Editar partida' : 'Nueva partida de presupuesto', ancho: 560, cuerpo: `<div class="form">${form(defs, p)}</div>`,
    botones: [...(id ? [{ t: '🗑 Eliminar', cls: 'peligro', izq: true, fn: async () => { await inv('eliminar', { tabla: 'presupuestos', id }); await acc.refrescar(); } }] : []), { t: 'Cancelar' },
      { t: 'Guardar', cls: 'pri', fn: async (m) => { const d = leerForm(m.body, defs); if (!d) return false; if (id) d.id = id; await inv('guardar', { tabla: 'presupuestos', datos: d }); await acc.refrescar(); } }],
  });
}

// ================= costes =================

function gastos(c, a) {
  a.innerHTML = '<button class="btn pri" id="ng">＋ Nuevo coste</button>';
  $('#ng', a).onclick = () => formGasto();
  const gs = ordenar(D.t.gastos || [], FG.orden, { proveedor: g => proveedor(g.proveedor_id)?.nombre || '' });
  const compras = (D.t.activos || []).filter(x => x.precio).length;
  c.innerHTML = `<p class="muted" style="margin-top:0">Aquí van los costes que no son un equipo del inventario (reparaciones, cableado, servicios, formación…). Las compras de equipos se apuntan con su precio en la ficha del activo (${compras} con precio).</p>
    <div class="tabla-wrap"><table class="t"><thead><tr>${th(FG.orden, 'fecha', 'Fecha')}${th(FG.orden, 'concepto', 'Concepto')}${th(FG.orden, 'partida', 'Partida')}${th(FG.orden, 'proveedor', 'Proveedor')}${th(FG.orden, 'factura', 'Factura')}${th(FG.orden, 'importe', 'Importe', 'num')}</tr></thead><tbody>
    ${gs.map(g => `<tr data-g="${g.id}"><td>${fecha(g.fecha)}</td><td><b>${esc(g.concepto)}</b></td><td>${g.partida ? `<span class="row"><span class="dot" style="background:${colorDe(g.partida)}"></span>${esc(g.partida)}</span>` : ''}</td><td>${esc(proveedor(g.proveedor_id)?.nombre || '')}</td><td class="small">${esc(g.factura || '')}${adjuntosDe('gasto', g.id).length ? ' 📎' : ''}</td><td class="num">${euros(g.importe)}</td></tr>`).join('') || '<tr><td colspan="6" class="vacio">Sin costes apuntados</td></tr>'}
    </tbody></table></div>`;
  activarOrden(c, FG.orden, () => acc.repintar());
  on(c, '[data-g]', 'click', (e, r) => formGasto(+r.dataset.g));
}
function formGasto(id = null) {
  const g = id ? D.ix.gastos.get(id) : { fecha: D.hoy };
  const partidas = [...new Set(['Mantenimiento', 'Reparaciones', 'Formación', 'Comunicaciones', 'Servicios', ...(D.t.presupuestos || []).map(x => x.partida), ...(D.t.gastos || []).map(x => x.partida).filter(Boolean)])];
  const defs = [{ n: 'concepto', l: 'Concepto', req: true, c: 'c4' }, { n: 'fecha', l: 'Fecha', t: 'date' }, { n: 'importe', l: 'Importe (€)', t: 'number', step: '0.01', req: true }, { n: 'partida', l: 'Partida', dl: partidas, c: 'c2' },
    { n: 'proveedor_id', l: 'Proveedor', t: 'proveedor', c: 'c2' }, { n: 'factura', l: 'Nº factura', c: 'c2' }, { n: 'notas', l: 'Notas', t: 'textarea', c: 'c4' }, ...(id ? [{ t: 'html', html: '<div id="adj-g"></div>' }] : [])];
  const m = modal({
    titulo: id ? 'Editar coste' : 'Nuevo coste', ancho: 660, cuerpo: `<div class="form">${form(defs, g)}</div>`,
    botones: [...(id ? [{ t: '🗑 Eliminar', cls: 'peligro', izq: true, fn: async () => { if (!await confirmar('¿Eliminar este coste?', { peligro: true, si: 'Eliminar' })) return false; await inv('eliminar', { tabla: 'gastos', id }); await acc.refrescar(); } }] : []), { t: 'Cancelar' },
      { t: 'Guardar', cls: 'pri', fn: async (mm) => { const d = leerForm(mm.body, defs); if (!d) return false; if (id) d.id = id; await inv('guardar', { tabla: 'gastos', datos: d }); toast('Coste guardado'); await acc.refrescar(); } }],
  });
  if (id) { const pa = () => tabAdjuntos(m.body.querySelector('#adj-g'), 'gasto', id, pa); pa(); }
}
