// Pestaña Activos: listado con filtros de colores, fichas, alta/edición, QR.
import {
  D, acc, FICHAS, inv, $, esc, on, toast, puede, modal, confirmar, form, leerForm, fecha, euros, ESTADOS, estado, badgeEstado, cat, tagCat,
  persona, proveedor, nomPersona, nomActivo, fotoURL, avatar, miniatura, extras, ticketHTML, extrasHTML, activarExtras, leerExtras,
  fotoPick, activarFoto, verImagen, norm, ordenar, th, activarOrden, imprimir, colorDe, simsDeActivo, telefono, admiteSim,
} from './core.js';
import { tabAdjuntos, tabHistorial, dialogoAsignar, dialogoEstado, pestañas, adjuntosDe } from './comunes.js';
import { hojaEntrega } from './hoja.js';
import { opcionesFacturas, enlaceFactura, abrirFactura, dialogoFactura, docsDeActivo, iconoDoc, tipoCorto } from './facturas.js';
import { hardwareHTML, hardwareForm, activarHardwareForm, llevaHardware, marcaSO, textoSO, textoDiscos } from './hardware.js';

const F = { cat: new Set(), est: new Set(), pre: false, q: '', vista: localStorage.vistaActivos || 'tabla', orden: { k: 'codigo', dir: -1 }, sel: new Set() };

export function render(el, arg) {
  if (arg?.estado) { F.est = new Set([arg.estado]); F.cat.clear(); F.pre = false; }
  if (arg?.categoria) { F.cat = new Set([arg.categoria]); F.est.clear(); F.pre = false; }
  if (arg?.prestamo) { F.pre = true; F.cat.clear(); F.est.clear(); }
  // desde la búsqueda de arriba: «Ver todos en Activos»
  if (arg && 'q' in arg) { F.q = arg.q; F.cat.clear(); F.est.clear(); F.pre = false; delete arg.q; }
  const todos = D.t.activos || [];
  el.innerHTML = `<div class="cabecera"><div><h1>Activos</h1><div class="sub">${todos.length} equipos en el inventario</div></div>
    <div class="right row">
      <button class="btn ${F.vista === 'tabla' ? 'pri' : ''} ico" data-vista="tabla" title="Tabla">☰</button>
      <button class="btn ${F.vista === 'tarjetas' ? 'pri' : ''} ico" data-vista="tarjetas" title="Tarjetas con foto">▦</button>
      ${puede('importar') || puede('exportar') ? '<button class="btn" id="fa-excel" title="Importar o exportar los activos en Excel">📊 Excel</button>' : ''}
      ${puede('activos_crear') ? '<button class="btn pri" id="nuevo">＋ Nuevo activo</button>' : ''}
    </div></div>
    <div class="chips" id="f-cat"></div><div class="chips" id="f-est"></div>
    <div id="sel-bar" class="row hidden" style="margin-bottom:10px;padding:8px 12px;background:var(--primary-2);border-radius:10px"></div>
    <div id="lista"></div>`;
  const pintar = () => pintarLista(el);
  $('#fa-excel', el)?.addEventListener('click', () => modal({ titulo: '📊 Activos en Excel', ancho: 460, cuerpo: '<p style="margin-top:0">Importa una lista de equipos para darlos de alta de una vez (los que ya existen, por código o nº de serie, se actualizan), o saca los activos a un Excel.</p>', botones: [{ t: 'Cancelar' }, ...(puede('exportar') ? [{ t: '⬇️ Exportar activos', fn: () => acc.ir('datos', { sub: 'exportar', ver: 'activos' }) }] : []), ...(puede('importar') ? [{ t: '⬆️ Importar activos', cls: 'pri', fn: () => acc.ir('datos', { sub: 'importar', ver: 'activos' }) }] : [])] }));
  on(el, '[data-fq]', 'click', () => { F.q = ''; pintar(); });
  on(el, '[data-vista]', 'click', (e, b) => { F.vista = b.dataset.vista; localStorage.vistaActivos = F.vista; acc.repintar(); });
  $('#nuevo', el)?.addEventListener('click', () => formActivo());
  on(el, '[data-fcat]', 'click', (e, c) => { if (c.dataset.fcat === 'todas') F.cat.clear(); else toggle(F.cat, +c.dataset.fcat, e.ctrlKey); pintar(); });
  on(el, '[data-fest]', 'click', (e, c) => { toggle(F.est, c.dataset.fest, e.ctrlKey); pintar(); });
  on(el, '[data-fpre]', 'click', () => { F.pre = !F.pre; pintar(); });
  activarOrden(el, F.orden, pintar);
  on(el, '[data-id]', 'click', (e, r) => {
    if (e.target.closest('input[type=checkbox]')) return;
    if (e.target.closest('[data-est]')) { if (puede('asignar')) dialogoEstado([+r.dataset.id]); else abrirActivo(+r.dataset.id); return; }
    abrirActivo(+r.dataset.id);
  });
  on(el, '[data-sel]', 'change', (e, c) => { c.checked ? F.sel.add(+c.dataset.sel) : F.sel.delete(+c.dataset.sel); barraSel(el); c.closest('tr')?.classList.toggle('sel', c.checked); });
  on(el, '#sel-todos', 'change', (e, c) => { visibles().forEach(a => c.checked ? F.sel.add(a.id) : F.sel.delete(a.id)); pintar(); });
  pintar();
}

/** Clic = solo ese filtro (o quitarlo); Ctrl+clic = sumar varios. */
function toggle(set, v, multi) {
  if (multi) { set.has(v) ? set.delete(v) : set.add(v); return; }
  if (set.has(v) && set.size === 1) set.clear(); else { set.clear(); set.add(v); }
}

function visibles() {
  const t = norm(F.q.trim());
  return (D.t.activos || []).filter(a =>
    (!F.cat.size || F.cat.has(a.categoria_id || 0)) &&
    (!F.est.size || F.est.has(a.estado)) &&
    (!F.pre || a.prestamo) &&
    (!t || norm([a.nombre, a.serial, a.codigo, a.marca, a.modelo, a.ticket, a.ubicacion, textoSO(a), a.cpu, a.ram, textoDiscos(a), nomPersona(persona(a.persona_id)), extras(a.extras).map(x => x.v).join(' '), simsDeActivo(a.id).map(s => s.numero).join(' ')].join(' ')).includes(t)));
}

function pintarLista(el) {
  const todos = D.t.activos || [];
  const porCat = new Map(), porEst = new Map();
  for (const a of todos) { porCat.set(a.categoria_id || 0, (porCat.get(a.categoria_id || 0) || 0) + 1); porEst.set(a.estado, (porEst.get(a.estado) || 0) + 1); }
  $('#f-cat', el).innerHTML = `<span class="chip ${!F.cat.size ? 'on' : ''}" data-fcat="todas" style="${!F.cat.size ? 'background:var(--side)' : ''}">Todas las categorías</span>` +
    (D.t.categorias || []).filter(c => porCat.get(c.id)).map(c => { const on = F.cat.has(c.id); return `<span class="chip ${on ? 'on' : ''}" data-fcat="${c.id}" style="${on ? `background:${c.color}` : `border-color:${c.color}66`}">${c.icono || ''} ${esc(c.nombre)} <span class="n">${porCat.get(c.id)}</span></span>`; }).join('') +
    (porCat.get(0) ? `<span class="chip ${F.cat.has(0) ? 'on' : ''}" data-fcat="0" style="${F.cat.has(0) ? 'background:#8b92a3' : ''}">📦 Sin categoría <span class="n">${porCat.get(0)}</span></span>` : '');
  const nPre = todos.filter(a => a.prestamo).length;
  $('#f-est', el).innerHTML = (F.q ? `<span class="chip on" data-fq title="Quitar la búsqueda" style="background:var(--primary)">🔎 «${esc(F.q)}» ✕</span>` : '') + ESTADOS.filter(e => porEst.get(e.n)).map(e => { const on = F.est.has(e.n); return `<span class="chip ${on ? 'on' : ''}" data-fest="${e.n}" style="${on ? `background:${e.c}` : ''}"><span class="dot" style="background:${on ? '#fff' : e.c}"></span>${e.n} <span class="n">${porEst.get(e.n)}</span></span>`; }).join('') +
    (nPre || F.pre ? `<span class="chip ${F.pre ? 'on' : ''}" data-fpre title="Equipos marcados para préstamo" style="${F.pre ? 'background:#6a4ce2' : 'border-color:#6a4ce266'}">🔁 De préstamo <span class="n">${nPre}</span></span>` : '') +
    (F.est.size || F.cat.size || F.q || F.pre ? '<a class="small" id="limpiar" style="align-self:center;margin-left:6px">Quitar filtros</a>' : '') +
    '<span class="small muted" style="align-self:center;margin-left:auto">Ctrl+clic para combinar filtros</span>';
  $('#limpiar', el)?.addEventListener('click', () => { F.est.clear(); F.cat.clear(); F.pre = false; F.q = ''; acc.repintar(); });

  const vs = ordenar(visibles(), F.orden, {
    nombre: a => a.nombre.toLowerCase(), cat: a => cat(a.categoria_id).nombre, persona: a => nomPersona(persona(a.persona_id)),
    codigo: a => a.codigo || '',
  });
  const L = $('#lista', el);
  if (!vs.length) {
    L.innerHTML = `<div class="vacio"><div class="e">💻</div>${todos.length ? 'Ningún activo coincide con los filtros' : 'Todavía no hay activos. ¡Crea el primero!'}</div>`;
  } else if (F.vista === 'tarjetas') {
    L.innerHTML = `<div class="grid-cards">${vs.map(a => {
      const c = cat(a.categoria_id), p = persona(a.persona_id);
      return `<div class="card" data-id="${a.id}"><span class="franja" style="background:${estado(a.estado).c}"></span>
        <div class="foto">${a.foto ? `<img src="${fotoURL(a.foto)}" loading="lazy">` : c.icono || '📦'}</div>
        <div class="cb"><div class="row"><b class="grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a.nombre)}</b>${marcaSO(a)}<span class="small muted">${esc(a.codigo || '')}</span></div>
        <div class="small muted">${esc([a.marca, a.modelo].filter(Boolean).join(' '))}${a.serial ? ' · S/N ' + esc(a.serial) : ''}</div>
        <div class="row wrap"><span data-est class="est-clic">${badgeEstado(a.estado)}</span> ${tagCat(a.categoria_id)}${a.prestamo ? ' <span class="tag" title="Equipo de préstamo">🔁 PRE</span>' : ''}</div>
        ${p ? `<div class="row small">${avatar(p)} ${esc(nomPersona(p))}</div>` : ''}</div></div>`;
    }).join('')}</div>`;
  } else {
    L.innerHTML = `<div class="tabla-wrap"><table class="t"><thead><tr><th class="sin" style="width:30px"><input type="checkbox" id="sel-todos"></th><th class="sin"></th>
      ${th(F.orden, 'codigo', 'Código')}${th(F.orden, 'nombre', 'Nombre')}${th(F.orden, 'cat', 'Categoría')}${th(F.orden, 'serial', 'S/N')}${th(F.orden, 'estado', 'Estado')}${th(F.orden, 'persona', 'Asignado a')}${th(F.orden, 'ticket', 'Ticket')}${th(F.orden, 'fecha_alta', 'Alta')}</tr></thead>
      <tbody>${vs.map(a => {
        const p = persona(a.persona_id);
        return `<tr data-id="${a.id}" class="${F.sel.has(a.id) ? 'sel' : ''}"><td><input type="checkbox" data-sel="${a.id}" ${F.sel.has(a.id) ? 'checked' : ''}></td><td>${miniatura(a)}</td>
        <td class="mono">${esc(a.codigo || '')}</td><td><b>${esc(a.nombre)}</b>${marcaSO(a)}<div class="small muted">${esc([a.marca, a.modelo].filter(Boolean).join(' '))}</div></td>
        <td>${tagCat(a.categoria_id)}</td><td class="mono">${esc(a.serial || '')}</td><td><div class="row" style="gap:4px"><span data-est class="est-clic" title="${puede('asignar') ? 'Cambiar el estado' : ''}">${badgeEstado(a.estado)}</span>${a.prestamo ? '<span class="tag" title="Equipo de préstamo">🔁 PRE</span>' : ''}</div></td>
        <td>${p ? `<div class="row">${avatar(p)}<span>${esc(nomPersona(p))}</span></div>` : '<span class="muted">—</span>'}</td>
        <td>${ticketHTML(a.ticket)}</td><td class="small muted">${fecha(a.fecha_alta)}</td></tr>`;
      }).join('')}</tbody></table></div><div class="small muted" style="margin-top:8px">${vs.length} de ${todos.length}</div>`;
  }
  barraSel(el);
}

function barraSel(el) {
  const b = $('#sel-bar', el);
  for (const id of [...F.sel]) if (!D.ix.activos.has(id)) F.sel.delete(id);
  if (!F.sel.size) { b.classList.add('hidden'); return; }
  b.classList.remove('hidden');
  b.innerHTML = `<b>${F.sel.size} seleccionados</b>
    ${puede('asignar') ? '<button class="btn sm" data-b="asignar">👤 Asignar…</button><button class="btn sm" data-b="estado">🎨 Cambiar estado…</button><button class="btn sm" data-b="hoja">✍️ Hoja de entrega…</button>' : ''}
    ${puede('activos_crear') ? '<button class="btn sm" data-b="pre" title="Marcar o desmarcar como equipos de préstamo">🔁 De préstamo…</button>' : ''}
    ${puede('activos_crear') && puede('finanzas') ? '<button class="btn sm" data-b="factura" title="Ligar a la factura de compra del proveedor">🧾 Factura…</button>' : ''}
    <button class="btn sm" data-b="qr">🏷️ Etiquetas QR</button><a class="right small" data-b="nada">Quitar selección</a>`;
  b.onclick = async (e) => {
    const k = e.target.closest('[data-b]')?.dataset.b; if (!k) return;
    const ids = [...F.sel];
    if (k === 'nada') { F.sel.clear(); pintarLista(el); }
    if (k === 'asignar' && await dialogoAsignar(ids)) F.sel.clear();
    if (k === 'estado' && await dialogoEstado(ids)) F.sel.clear();
    if (k === 'hoja') {
      const ps = new Set(ids.map(i => D.ix.activos.get(i).persona_id));
      hojaEntrega({ persona_id: ps.size === 1 ? [...ps][0] : null, activos: ids });
    }
    if (k === 'qr') etiquetas(ids);
    if (k === 'pre') marcarPrestamo(ids, () => { F.sel.clear(); pintarLista(el); });
    if (k === 'factura') dialogoFactura(ids, () => { F.sel.clear(); pintarLista(el); });
  };
}

/** Marca o desmarca varios equipos como «de préstamo» (los que salen al crear un préstamo). */
function marcarPrestamo(ids, hecho) {
  const ya = ids.filter(i => D.ix.activos.get(i)?.prestamo).length;
  modal({
    titulo: `🔁 Equipos de préstamo (${ids.length})`, ancho: 480,
    cuerpo: `<p style="margin-top:0;line-height:1.5">Los equipos <b>de préstamo</b> son los únicos que aparecen al crear un préstamo. ${ya ? `Ahora lo son ${ya} de los ${ids.length} elegidos.` : ''}</p>`,
    botones: [{ t: 'Cancelar' },
      { t: 'Quitar la marca', fn: () => guardarMarca(0) },
      { t: 'Marcar de préstamo', cls: 'pri', fn: () => guardarMarca(1) }],
  });
  async function guardarMarca(v) {
    for (const id of ids) if (+!!D.ix.activos.get(id)?.prestamo !== v) await inv('guardar', { tabla: 'activos', datos: { id, prestamo: v } });
    toast(v ? 'Marcados como equipos de préstamo' : 'Ya no son equipos de préstamo');
    await acc.refrescar();
    hecho();
  }
}

// ================= ficha =================

export function abrirActivo(id, tabInicial) {
  const m = modal({ titulo: 'Ficha de activo', ancho: 980, alCerrar: () => FICHAS.delete(pintar) });
  const pintar = () => {
    const a = D.ix.activos.get(id);
    if (!a) { m.cerrar(); return; }
    const c = cat(a.categoria_id), p = persona(a.persona_id), pr = proveedor(a.proveedor_id);
    const garantia = a.garantia_hasta ? (a.garantia_hasta < D.hoy ? `<span style="color:var(--bad)">${fecha(a.garantia_hasta)} (caducada)</span>` : fecha(a.garantia_hasta)) : '';
    const datos = [
      ['Código', a.codigo && `<span class="mono">${esc(a.codigo)}</span>`], ['Categoría', a.categoria_id && tagCat(a.categoria_id)], ['Marca', esc(a.marca)], ['Modelo', esc(a.modelo)],
      ['Nº de serie', a.serial && `<span class="mono">${esc(a.serial)}</span>`], ['Ubicación', esc(a.ubicacion)], ['Fecha de alta', fecha(a.fecha_alta)], ['Ticket Freshdesk', ticketHTML(a.ticket)],
      ['Proveedor', pr && `<a data-prov="${pr.id}">${esc(pr.nombre)}</a>`], ['Factura', enlaceFactura(a)], ...docsDeActivo(a.id).map(d => [esc(tipoCorto(d)), `<a data-factura="${d.id}" title="Abrir el documento">${iconoDoc(d)} ${esc(d.nombre)}</a>`]), ['Fecha de compra', fecha(a.fecha_compra)], ['Precio', euros(a.precio)], ['Garantía hasta', garantia],
      ...extras(a.extras).filter(x => x.v).map(x => [esc(x.l || 'Dato'), esc(x.v)]),
    ].filter(d => d[1]);
    const prestamos = (D.t.prestamos || []).filter(x => x.activo_id === id);
    const lineas = simsDeActivo(id);
    m.body.innerHTML = `<div class="ficha-top">
      <div class="ficha-foto">${a.foto ? `<img src="${fotoURL(a.foto)}" id="ver-foto">` : c.icono || '📦'}</div>
      <div class="ficha-tit"><div class="row wrap">${badgeEstado(a.estado)} ${tagCat(a.categoria_id)}${a.prestamo ? ' <span class="tag" title="Sale al crear un préstamo">🔁 Equipo de préstamo</span>' : ''} <span class="mono muted">${esc(a.codigo || '')}</span></div>
        <h2>${esc(a.nombre)}</h2><div class="muted">${esc([a.marca, a.modelo].filter(Boolean).join(' '))}${a.serial ? ` · S/N <span class="mono">${esc(a.serial)}</span>` : ''}</div>
        <div class="item deco ${p ? 'click' : ''}" ${p ? `data-persona="${p.id}"` : ''} style="max-width:420px;--c:${p ? colorDe(p.departamento || nomPersona(p)) : c.color || '#8b92a3'}">${p ? `${avatar(p, 'md')}<div class="grow"><div class="small muted">Asignado a</div><b>${esc(nomPersona(p))}</b><div class="small muted">${esc(p.departamento || '')}</div></div>` : '<span style="font-size:22px">📭</span><div class="muted">Sin asignar</div>'}</div>
        ${D.t.sims && lineas.length ? `<div class="lineas">${lineas.map(s => `<span class="linea" data-sim="${s.id}" title="Abrir la línea">📶 ${esc(telefono(s.numero))}</span>`).join('')}</div>` : ''}
        <div class="acciones">
          ${puede('activos_crear') ? '<button class="btn sm" data-a="editar">✏️ Editar</button>' : ''}
          ${puede('asignar') ? `<button class="btn sm" data-a="asignar">👤 ${p ? 'Reasignar / liberar' : 'Asignar'}</button><button class="btn sm" data-a="estado">🎨 Estado</button>` : ''}
          ${puede('asignar') ? '<button class="btn sm" data-a="hoja">✍️ Hoja de entrega</button>' : ''}
          ${puede('prestamos') && a.estado === 'Disponible' ? '<button class="btn sm" data-a="prestar">🔁 Prestar</button>' : ''}
          <button class="btn sm" data-a="qr">🏷️ Etiqueta QR</button>
          ${puede('sims') && (admiteSim(a) || lineas.length) ? '<button class="btn sm" data-a="linea" title="Poner o quitar líneas SIM de este equipo">📶 Línea SIM</button>' : ''}
          ${puede('activos_crear') ? '<button class="btn sm" data-a="duplicar">⧉ Duplicar</button>' : ''}
          ${puede('activos_eliminar') ? '<button class="btn sm peligro" data-a="borrar">🗑 Eliminar</button>' : ''}
        </div></div></div>
      <div id="tabs"></div>`;
    const tabs = [
      { k: 'datos', l: 'Detalles', pintar: (el) => { el.innerHTML = `<div class="datos">${datos.map(d => `<div class="dato"><div class="k">${d[0]}</div><div class="v">${d[1]}</div></div>`).join('')}${a.notas ? `<div class="dato ancho"><div class="k">Notas</div><div class="v" style="white-space:pre-wrap">${esc(a.notas)}</div></div>` : ''}</div>`; } },
      ...(llevaHardware(a) ? [{ k: 'hw', l: '🧩 Hardware', pintar: (el) => { el.innerHTML = hardwareHTML(a, puede('activos_crear')); } }] : []),
      { k: 'adj', l: 'Documentos', n: adjuntosDe('activo', id).length || '', pintar: (el) => tabAdjuntos(el, 'activo', id, () => pintar()) },
      { k: 'hist', l: 'Historial', pintar: (el) => tabHistorial(el, { activoId: id }) },
    ];
    if (puede('prestamos')) tabs.push({ k: 'prest', l: 'Préstamos', n: prestamos.length || '', pintar: (el) => { el.innerHTML = prestamos.length ? `<div class="lista">${prestamos.map(x => `<div class="item click" data-prest="${x.id}">🔁<div class="grow"><b>${esc(nomPersona(persona(x.persona_id)))}</b> · ${fecha(x.desde)} → ${fecha(x.hasta)}<div class="small muted">${esc(x.motivo || '')}</div></div><span class="tag">${esc(x.estado)}</span></div>`).join('')}</div>` : '<div class="vacio" style="padding:24px">Nunca se ha prestado</div>'; } });
    pestañas(m.body.querySelector('#tabs'), tabs, m.body.dataset.tab || tabInicial);
    m.body.querySelector('#tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-t]'); if (t) m.body.dataset.tab = t.dataset.t; });
  };
  m.repintar = pintar;
  FICHAS.add(pintar);
  m.body.addEventListener('click', async (e) => {
    const a = D.ix.activos.get(id);
    if (e.target.id === 'ver-foto') return verImagen(fotoURL(a.foto));
    const per = e.target.closest('[data-persona]'); if (per) return acc.abrirPersona(+per.dataset.persona);
    const prov = e.target.closest('[data-prov]'); if (prov) return acc.abrirProveedor?.(+prov.dataset.prov);
    const fac = e.target.closest('[data-factura]'); if (fac) return abrirFactura(fac.dataset.factura);
    const pr = e.target.closest('[data-prest]'); if (pr) return acc.abrirPrestamo?.(+pr.dataset.prest, pintar);
    const sm = e.target.closest('[data-sim]'); if (sm) return acc.abrirSim?.(+sm.dataset.sim);
    const k = e.target.closest('[data-a]')?.dataset.a; if (!k) return;
    if (k === 'editar') formActivo(id, null, pintar);
    if (k === 'asignar') dialogoAsignar([id]);
    if (k === 'estado') dialogoEstado([id]);
    if (k === 'hoja') hojaEntrega({ persona_id: a.persona_id, activos: [id], alGuardar: pintar });
    if (k === 'prestar') acc.nuevoPrestamo?.({ activo_id: id }, pintar);
    if (k === 'qr') etiquetas([id]);
    if (k === 'linea') acc.lineasEquipo?.(id);
    if (k === 'duplicar') { const copia = { ...a }; delete copia.id; copia.codigo = ''; copia.serial = ''; copia.persona_id = null; copia.estado = 'Disponible'; copia.foto = a.foto; formActivo(null, copia); }
    if (k === 'borrar') {
      if (!await confirmar(`¿Eliminar definitivamente <b>${esc(nomActivo(a))}</b>? Se borran también sus documentos y préstamos. El histórico conserva que existió.`, { peligro: true, si: 'Eliminar' })) return;
      try { await inv('eliminar', { tabla: 'activos', id }); toast('Activo eliminado'); m.cerrar(); await acc.refrescar(); } catch (x) { toast(x.message, 'error'); }
    }
  });
  pintar();
  return m;
}
acc.abrirActivo = abrirActivo;

// ================= alta / edición =================

export function formActivo(id = null, plantilla = null, alGuardar = null) {
  const a = id ? D.ix.activos.get(id) : (plantilla || { estado: 'Disponible', fecha_alta: D.hoy });
  const fin = puede('finanzas');
  const defs = [
    { t: 'grupo', l: 'Identificación' },
    { n: 'nombre', l: 'Nombre del dispositivo', req: true, c: 'c2', ph: 'Ej.: Portátil Dell Latitude 5440' }, { n: 'categoria_id', l: 'Tipo', t: 'categoria' }, { n: 'codigo', l: 'Código interno', ph: 'Automático' },
    { n: 'marca', l: 'Marca', t: 'lista', lista: 'marca', vacia: '— Sin marca —' }, { n: 'modelo', l: 'Modelo' }, { n: 'serial', l: 'Nº de serie (S/N)', c: 'c2' },
    { t: 'html', c: 'c4', html: hardwareForm(a) },
    { t: 'grupo', l: 'Estado y asignación' },
    { n: 'estado', l: 'Estado', t: 'select', op: ESTADOS.map(e => e.n) },
    ...(puede('asignar') ? [{ n: 'persona_id', l: 'Asignado a', t: 'persona' }] : []),
    { n: 'fecha_alta', l: 'Fecha de alta', t: 'date' }, { n: 'ticket', l: 'Nº ticket Freshdesk', ph: 'Ej.: 4521' },
    { n: 'ubicacion', l: 'Ubicación', c: 'c2', t: 'lista', lista: 'ubicacion', vacia: '— Sin ubicación —' },
    { t: 'html', c: 'c2', html: `<label class="check" style="height:100%;padding-top:20px" title="Solo los equipos de préstamo salen al crear un préstamo"><input type="checkbox" name="prestamo" ${a.prestamo ? 'checked' : ''}> 🔁 Equipo de préstamo</label>` },
    ...(fin ? [{ t: 'grupo', l: 'Compra' }, { n: 'proveedor_id', l: 'Proveedor', t: 'proveedor' }, { t: 'html', c: 'c3', html: `<label class="f"><span>Factura de la compra (documento del proveedor)</span><select id="fa-fac">${opcionesFacturas(a.proveedor_id, a.factura_id)}</select></label>` }, { n: 'fecha_compra', l: 'Fecha de compra', t: 'date' }, { n: 'precio', l: 'Precio (€)', t: 'number', step: '0.01' }, { n: 'garantia_hasta', l: 'Garantía hasta', t: 'date' }] : []),
    { t: 'grupo', l: 'Foto y notas' },
    { t: 'html', c: 'c2', html: fotoPick(a.foto, cat(a.categoria_id).icono || '📷') },
    { n: 'notas', l: 'Notas', t: 'textarea', c: 'c2' },
    { t: 'grupo', l: 'Campos extra <span style="text-transform:none;font-weight:400;letter-spacing:0">— si se dejan vacíos no aparecen en la ficha</span>' },
    { t: 'html', html: extrasHTML(a.extras) },
  ];
  const m = modal({
    titulo: id ? 'Editar activo' : 'Nuevo activo', ancho: 860, cuerpo: `<div class="form">${form(defs, a)}</div>`,
    botones: [{ t: 'Cancelar' }, ...(!id ? [{ t: 'Guardar y crear otro', fn: (mm) => guardar(mm, true) }] : []), { t: 'Guardar', cls: 'pri', fn: (mm) => guardar(mm, false) }],
  });
  const foto = activarFoto(m.body);
  const leerDiscosForm = activarHardwareForm(m.body, a);
  // la factura es un documento del proveedor elegido
  const selProv = m.body.querySelector('[name=proveedor_id]'), selFac = m.body.querySelector('#fa-fac');
  selProv?.addEventListener('change', () => { selFac.innerHTML = opcionesFacturas(selProv.value, null); });
  activarExtras(m.body);
  async function guardar(mm, otro) {
    const v = leerForm(mm.body, defs); if (!v) return false;
    v.extras = leerExtras(mm.body);
    if (selFac) v.factura_id = +selFac.value || null;
    v.discos = leerDiscosForm();
    const f = await foto.subir();
    if (f !== undefined) v.foto = f; else if (!id && plantilla?.foto) v.foto = plantilla.foto;
    if (id) v.id = id;
    if (!id && v.serial && (D.t.activos || []).some(x => x.serial && x.serial.toLowerCase() === v.serial.toLowerCase())) {
      if (!await confirmar(`Ya hay un activo con el S/N <b>${esc(v.serial)}</b>. ¿Crearlo igualmente?`)) return false;
    }
    const nid = await inv('guardar', { tabla: 'activos', datos: v });
    toast(id ? 'Activo guardado' : 'Activo creado');
    await acc.refrescar();
    alGuardar?.();
    if (otro) { setTimeout(() => formActivo(null, { categoria_id: v.categoria_id, marca: v.marca, modelo: v.modelo, proveedor_id: v.proveedor_id, factura_id: v.factura_id, fecha_compra: v.fecha_compra, precio: v.precio, estado: 'Disponible', fecha_alta: v.fecha_alta, ticket: v.ticket, ubicacion: v.ubicacion, prestamo: v.prestamo, so: v.so, so_version: v.so_version, cpu: v.cpu, ram: v.ram, discos: v.discos }), 50); }
    else if (!id) setTimeout(() => abrirActivo(nid), 50);
  }
}
acc.formActivo = formActivo;

// ================= etiquetas QR =================

export async function etiquetas(ids) {
  const as = ids.map(i => D.ix.activos.get(i)).filter(Boolean);
  const qrs = await Promise.all(as.map(a => inv('qr_svg', { texto: `${a.codigo || ''} | ${a.nombre} | S/N ${a.serial || '-'}` })));
  const empresa = esc(D.cfg.empresa_nombre || '');
  const html = `<style>.etqs{display:grid;grid-template-columns:repeat(3,63mm);gap:4mm;font-family:Segoe UI,Arial}.etq{border:1px solid #999;border-radius:3mm;padding:3mm;display:flex;gap:3mm;align-items:center;height:30mm;page-break-inside:avoid}.etq svg{width:24mm;height:24mm;flex:none}.etq b{font-size:11pt;display:block}.etq div{font-size:8pt;line-height:1.35;overflow:hidden}</style>
    <div class="etqs">${as.map((a, i) => `<div class="etq">${qrs[i]}<div><b>${esc(a.codigo || '')}</b>${esc(a.nombre)}<br>S/N ${esc(a.serial || '-')}<br><span style="color:#666">${empresa} · IT</span></div></div>`).join('')}</div>`;
  modal({
    titulo: `Etiquetas QR (${as.length})`, ancho: 820, cuerpo: `<div style="background:#fff;padding:12px;border:1px solid var(--line);border-radius:10px;overflow:auto">${html}</div><p class="small muted">Al escanear el QR se lee el código, el nombre y el S/N. Pensado para papel adhesivo A4 de 3 columnas.</p>`,
    botones: [{ t: 'Cerrar' }, { t: '🖨️ Imprimir', cls: 'pri', fn: () => { imprimir(html); return false; } }],
  });
}
