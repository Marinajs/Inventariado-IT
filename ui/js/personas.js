// Pestaña Fichas de usuario: listado, ficha con equipos, documentos, historial, acceso/permisos y baja.
import {
  D, acc, FICHAS, inv, $, $$, esc, on, toast, puede, modal, confirmar, form, leerForm, fecha, ESTADOS, badgeEstado, tagCat, cat,
  persona, activo, nomPersona, nomActivo, avatar, miniatura, extras, extrasHTML, activarExtras, leerExtras, fotoPick, activarFoto,
  verImagen, fotoURL, colorDe, norm, opcionesPersonas, ordenar, th, activarOrden, conAcceso, simsDePersona, simsDeActivo, telefono,
} from './core.js';
import { tabAdjuntos, tabHistorial, dialogoAsignar, dialogoEstado, pestañas, adjuntosDe } from './comunes.js';
import { hojaEntrega } from './hoja.js';

const F = { q: '', est: 'activos', dpto: new Set(), vista: localStorage.vistaPersonas || 'tarjetas', orden: { k: 'nombre', dir: 1 } };
const ROL = { superadmin: ['Súper Admin', '#d63a3a'], admin: ['Admin', '#257de0'], personalizado: ['Usuario', '#0a9e62'] }; // «personalizado» = Usuario: empieza sin permisos

const equiposDe = (pid) => (D.t.activos || []).filter(a => a.persona_id === pid);

export function render(el, arg) {
  // desde la búsqueda de arriba: «Ver todas en Fichas de usuario»
  if (arg && 'q' in arg) { F.q = arg.q; F.est = 'todos'; F.dpto.clear(); delete arg.q; }
  const ps = D.t.personas || [];
  el.innerHTML = `<div class="cabecera"><div><h1>Fichas de usuario</h1><div class="sub">${ps.filter(p => p.activo).length} activos · ${ps.filter(p => !p.activo).length} de baja</div></div>
    <div class="right row">
      <button class="btn ${F.vista === 'tabla' ? 'pri' : ''} ico" data-vista="tabla" title="Tabla">☰</button><button class="btn ${F.vista === 'tarjetas' ? 'pri' : ''} ico" data-vista="tarjetas" title="Tarjetas">▦</button>
      ${puede('importar') || puede('exportar') ? '<button class="btn" id="fp-excel" title="Importar o exportar las fichas de usuario en Excel">📊 Excel</button>' : ''}      ${puede('personas_crear') ? '<button class="btn pri" id="nuevo">＋ Nueva ficha</button>' : ''}</div></div>
    <div class="chips" id="fp-est"></div><div class="chips" id="fp-dpto"></div><div id="lista"></div>`;
  on(el, '[data-fq]', 'click', () => { F.q = ''; pintar(el); });
  on(el, '[data-vista]', 'click', (e, b) => { F.vista = b.dataset.vista; localStorage.vistaPersonas = F.vista; acc.repintar(); });
  $('#nuevo', el)?.addEventListener('click', () => formPersona());
  $('#fp-excel', el)?.addEventListener('click', () => modal({ titulo: '📊 Fichas de usuario en Excel', ancho: 460, cuerpo: '<p style="margin-top:0">Importa una lista de usuarios para crear sus fichas de una vez (los que ya existen, por usuario o correo, se actualizan), o saca las fichas a un Excel.</p>', botones: [{ t: 'Cancelar' }, ...(puede('exportar') ? [{ t: '⬇️ Exportar usuarios', fn: () => acc.ir('datos', { sub: 'exportar', ver: 'personas' }) }] : []), ...(puede('importar') ? [{ t: '⬆️ Importar usuarios', cls: 'pri', fn: () => acc.ir('datos', { sub: 'importar', ver: 'personas' }) }] : [])] }));
  on(el, '[data-fest]', 'click', (e, c) => { F.est = c.dataset.fest; pintar(el); });
  on(el, '[data-fd]', 'click', (e, c) => { const d = c.dataset.fd; if (d === '*') F.dpto.clear(); else if (e.ctrlKey) { F.dpto.has(d) ? F.dpto.delete(d) : F.dpto.add(d); } else { const solo = F.dpto.has(d) && F.dpto.size === 1; F.dpto.clear(); if (!solo) F.dpto.add(d); } pintar(el); });
  on(el, '[data-id]', 'click', (e, r) => abrirPersona(+r.dataset.id));
  activarOrden(el, F.orden, () => pintar(el));
  pintar(el);
}

function pintar(el) {
  const ps = D.t.personas || [];
  const t = norm(F.q.trim());
  const base = ps.filter(p => ({ todos: true, activos: !!p.activo, baja: !p.activo, acceso: conAcceso(p) })[F.est]);
  const dptos = new Map();
  base.forEach(p => { const d = p.departamento || 'Sin departamento'; dptos.set(d, (dptos.get(d) || 0) + 1); });
  const cnt = (f) => ps.filter(f).length;
  $('#fp-est', el).innerHTML = (F.q ? `<span class="chip on" data-fq title="Quitar la búsqueda" style="background:var(--primary)">🔎 «${esc(F.q)}» ✕</span>` : '') + [['activos', '🟢 Activos', cnt(p => p.activo)], ['baja', '⚫ De baja', cnt(p => !p.activo)], ['acceso', '🔑 Con acceso a la app', cnt(p => conAcceso(p))], ['todos', 'Todos', ps.length]]
    .map(([k, l, n]) => `<span class="chip ${F.est === k ? 'on' : ''}" data-fest="${k}" style="${F.est === k ? 'background:var(--side)' : ''}">${l} <span class="n">${n}</span></span>`).join('');
  $('#fp-dpto', el).innerHTML = `<span class="chip ${!F.dpto.size ? 'on' : ''}" data-fd="*" style="${!F.dpto.size ? 'background:#5b6272' : ''}">Todos los departamentos</span>` +
    [...dptos.entries()].sort().map(([d, n]) => { const on = F.dpto.has(d), c = colorDe(d); return `<span class="chip ${on ? 'on' : ''}" data-fd="${esc(d)}" style="${on ? `background:${c}` : `border-color:${c}66`}"><span class="dot" style="background:${on ? '#fff' : c}"></span>${esc(d)} <span class="n">${n}</span></span>`; }).join('');
  let vs = base.filter(p => (!F.dpto.size || F.dpto.has(p.departamento || 'Sin departamento')) && (!t || norm([p.nombre, p.apellidos, p.usuario, p.email, p.departamento, p.cargo, p.telefono].join(' ')).includes(t)));
  vs = ordenar(vs, F.orden, { nombre: p => nomPersona(p).toLowerCase(), equipos: p => equiposDe(p.id).length });
  const L = $('#lista', el);
  if (!vs.length) { L.innerHTML = `<div class="vacio"><div class="e">👥</div>${ps.length ? 'Nadie coincide con los filtros' : 'Todavía no hay fichas de usuario'}</div>`; return; }
  if (F.vista === 'tarjetas') {
    L.innerHTML = `<div class="grid-cards">${vs.map(p => {
      const eq = equiposDe(p.id), c = colorDe(p.departamento || '');
      return `<div class="card ${p.activo ? '' : 'baja'}" data-id="${p.id}"><span class="franja" style="background:${c}"></span><div class="cb" style="padding:14px 14px 14px 18px">
        <div class="row">${avatar(p, 'md')}<div class="grow" style="min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(nomPersona(p))}</b><div class="small muted">${esc(p.usuario || p.email || '')}</div></div></div>
        <div class="row wrap">${p.departamento ? `<span class="tag" style="border-color:${c}55;background:${c}14">${esc(p.departamento)}</span>` : ''}${p.activo ? '' : '<span class="tag">Baja</span>'}${conAcceso(p) ? `<span class="tag" title="Tiene acceso a la app">🔑 ${ROL[p.rol]?.[0] || ''}</span>` : ''}</div>
        <div class="row small muted">${eq.length ? eq.slice(0, 6).map(a => `<span title="${esc(nomActivo(a))}">${cat(a.categoria_id).icono || '📦'}</span>`).join('') + ` <span>${eq.length} equipo${eq.length > 1 ? 's' : ''}</span>` : 'Sin equipos'}</div></div></div>`;
    }).join('')}</div>`;
  } else {
    L.innerHTML = `<div class="tabla-wrap"><table class="t"><thead><tr><th class="sin"></th>${th(F.orden, 'nombre', 'Nombre')}${th(F.orden, 'usuario', 'Usuario')}${th(F.orden, 'departamento', 'Departamento')}${th(F.orden, 'cargo', 'Cargo')}${th(F.orden, 'email', 'Correo')}${th(F.orden, 'equipos', 'Equipos', 'num')}${th(F.orden, 'fecha_alta', 'Alta')}</tr></thead><tbody>
      ${vs.map(p => `<tr data-id="${p.id}" style="${p.activo ? '' : 'opacity:.55'}"><td>${avatar(p)}</td><td><b>${esc(nomPersona(p))}</b>${p.activo ? '' : ' <span class="tag">Baja</span>'}</td><td>${esc(p.usuario || '')}</td><td>${p.departamento ? `<span class="row"><span class="dot" style="background:${colorDe(p.departamento)}"></span>${esc(p.departamento)}</span>` : ''}</td><td>${esc(p.cargo || '')}</td><td>${esc(p.email || '')}</td><td class="num">${equiposDe(p.id).length || ''}</td><td class="small muted">${fecha(p.fecha_alta)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
}

// ================= ficha =================

export function abrirPersona(id, tabInicial) {
  const m = modal({ titulo: 'Ficha de usuario', ancho: 1000, alCerrar: () => FICHAS.delete(pintarF) });
  function pintarF() {
    const p = D.ix.personas.get(id);
    if (!p) { m.cerrar(); return; }
    const eq = equiposDe(id);
    const datos = [['Usuario', esc(p.usuario)], ['Correo', p.email && `<a href="mailto:${esc(p.email)}" data-url="mailto:${esc(p.email)}">${esc(p.email)}</a>`], ['Teléfono', esc(p.telefono)], ['Departamento', esc(p.departamento)], ['Cargo', esc(p.cargo)], ['Ubicación', esc(p.ubicacion)], ['Fecha de alta', fecha(p.fecha_alta)], ['Fecha de baja', fecha(p.fecha_baja)],
      ...extras(p.extras).filter(x => x.v).map(x => [esc(x.l || 'Dato'), esc(x.v)])].filter(d => d[1]);
    const prest = (D.t.prestamos || []).filter(x => x.persona_id === id);
    m.body.innerHTML = `<div class="ficha-top">
      <div class="ficha-foto" style="border-radius:50%">${p.foto ? `<img src="${fotoURL(p.foto)}" id="ver-foto">` : `<span class="avatar" style="width:100%;height:100%;font-size:52px;border-radius:0;background:${colorDe(nomPersona(p))}">${esc(((p.nombre || '')[0] || '') + ((p.apellidos || '')[0] || '')).toUpperCase()}</span>`}</div>
      <div class="ficha-tit"><div class="row wrap">${p.activo ? '<span class="badge" style="background:#0a9e621c;color:#0a9e62"><span class="dot" style="background:#0a9e62"></span>Activo</span>' : `<span class="badge" style="background:#6b72801c;color:#6b7280">De baja desde ${fecha(p.fecha_baja)}</span>`}
        ${p.departamento ? `<span class="tag" style="border-color:${colorDe(p.departamento)}55;background:${colorDe(p.departamento)}14">${esc(p.departamento)}</span>` : ''}${conAcceso(p) ? `<span class="badge" style="background:${ROL[p.rol]?.[1]}1c;color:${ROL[p.rol]?.[1]}">🔑 ${ROL[p.rol]?.[0] || ''}</span>` : ''}</div>
        <h2>${esc(nomPersona(p))}</h2><div class="muted">${esc([p.cargo, p.usuario].filter(Boolean).join(' · '))}</div>
        <div class="acciones">
          ${puede('personas_crear') ? '<button class="btn sm" data-a="editar">✏️ Editar</button>' : ''}
          ${puede('asignar') && p.activo ? '<button class="btn sm" data-a="asignar">💻 Asignar equipos</button><button class="btn sm" data-a="hoja">✍️ Hoja de entrega</button>' : ''}
          ${puede('asignar') && eq.length ? '<button class="btn sm" data-a="devol">↩️ Hoja de devolución</button>' : ''}
          ${puede('prestamos') && p.activo ? '<button class="btn sm" data-a="prestar">🔁 Prestarle un equipo</button>' : ''}
          ${puede('asignar') && puede('personas_crear') && p.activo && id !== D.op.id ? '<button class="btn sm peligro" data-a="baja">🚪 Dar de baja</button>' : ''}
          ${puede('personas_crear') && !p.activo ? '<button class="btn sm" data-a="reactivar">↺ Reactivar</button>' : ''}
          ${puede('personas_eliminar') && id !== D.op.id ? '<button class="btn sm peligro" data-a="borrar">🗑 Eliminar</button>' : ''}
        </div></div></div><div id="tabs"></div>`;
    const tabs = [
      { k: 'eq', l: 'Equipos', n: eq.length || '', pintar: (el) => pintarEquipos(el, p, eq) },
      { k: 'datos', l: 'Datos', pintar: (el) => { el.innerHTML = `<div class="datos">${datos.map(d => `<div class="dato"><div class="k">${d[0]}</div><div class="v">${d[1]}</div></div>`).join('')}${p.notas ? `<div class="dato ancho"><div class="k">Notas</div><div class="v" style="white-space:pre-wrap">${esc(p.notas)}</div></div>` : ''}</div>`; } },
      { k: 'adj', l: 'Documentos', n: adjuntosDe('persona', id).length || '', pintar: (el) => tabAdjuntos(el, 'persona', id, pintarF) },
      { k: 'hist', l: 'Historial', pintar: (el) => tabHistorial(el, { personaId: id }) },
    ];
    if (puede('prestamos')) tabs.push({ k: 'prest', l: 'Préstamos', n: prest.length || '', pintar: (el) => { el.innerHTML = prest.length ? `<div class="lista">${prest.map(x => `<div class="item click" data-prest="${x.id}">🔁<div class="grow"><b>${esc(nomActivo(activo(x.activo_id)) || 'Equipo borrado')}</b> · ${fecha(x.desde)} → ${fecha(x.hasta)}<div class="small muted">${esc(x.motivo || '')}</div></div><span class="tag">${esc(x.estado)}</span></div>`).join('')}</div>` : '<div class="vacio" style="padding:24px">Sin préstamos</div>'; } });
    if (puede('ajustes')) tabs.push({ k: 'acceso', l: '🔑 Acceso y permisos', pintar: (el) => pintarAcceso(el, p) });
    pestañas(m.body.querySelector('#tabs'), tabs, m.body.dataset.tab || tabInicial);
    m.body.querySelector('#tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-t]'); if (t) m.body.dataset.tab = t.dataset.t; });
  }
  FICHAS.add(pintarF);
  m.body.addEventListener('click', async (e) => {
    const p = D.ix.personas.get(id);
    if (e.target.id === 'ver-foto') return verImagen(fotoURL(p.foto));
    const sm = e.target.closest('[data-sim]'); if (sm && !e.target.closest('button')) return acc.abrirSim?.(+sm.dataset.sim);
    const ac = e.target.closest('[data-activo]'); if (ac && !e.target.closest('button')) return acc.abrirActivo(+ac.dataset.activo);
    const pr = e.target.closest('[data-prest]'); if (pr) return acc.abrirPrestamo?.(+pr.dataset.prest);
    const q = e.target.closest('[data-q]');
    if (q) { const [k, aid] = q.dataset.q.split(':'); if (k === 'lib') dialogoAsignar([+aid]); if (k === 'est') dialogoEstado([+aid]); return; }
    const k = e.target.closest('[data-a]')?.dataset.a; if (!k) return;
    if (k === 'editar') formPersona(id);
    if (k === 'asignar') elegirEquipos(id);
    if (k === 'hoja') hojaEntrega({ persona_id: id, activos: [] });
    if (k === 'devol') hojaEntrega({ persona_id: id, tipo: 'devolucion' });
    if (k === 'prestar') acc.nuevoPrestamo?.({ persona_id: id });
    if (k === 'baja') asistenteBaja(id);
    if (k === 'reactivar') { await inv('reactivar_usuario', { personaId: id }).catch(x => toast(x.message, 'error')); await acc.refrescar(); }
    if (k === 'borrar') {
      const n = equiposDe(id).length;
      if (!await confirmar(`¿Eliminar la ficha de <b>${esc(nomPersona(p))}</b>?${n ? ` Sus ${n} equipos quedarán Disponibles.` : ''} Normalmente es mejor <b>darla de baja</b>, que conserva su historial.`, { peligro: true, si: 'Eliminar' })) return;
      try { await inv('eliminar', { tabla: 'personas', id }); toast('Ficha eliminada'); m.cerrar(); await acc.refrescar(); } catch (x) { toast(x.message, 'error'); }
    }
  });
  pintarF();
  return m;
}
acc.abrirPersona = abrirPersona;

function pintarEquipos(el, p, eq) {
  const conLineas = !!D.t.sims;
  const lineaDe = (a) => conLineas ? simsDeActivo(a.id).map(s => `<span class="linea" data-sim="${s.id}" title="Línea SIM de este equipo">📶 ${esc(telefono(s.numero))}</span>`).join('') : '';
  // líneas que tiene la persona sin ir en un equipo suyo
  const sueltas = conLineas ? simsDePersona(p.id).filter(s => !s.activo_id) : [];
  el.innerHTML = (eq.length ? `<div class="lista">${eq.map(a => `<div class="item click deco" data-activo="${a.id}" style="--c:${cat(a.categoria_id).color || '#8b92a3'}">${miniatura(a)}<div class="grow"><b>${esc(a.nombre)}</b> <span class="small muted mono">${esc(a.codigo || '')}</span><div class="small muted">${esc([a.marca, a.modelo].filter(Boolean).join(' '))} ${a.serial ? '· S/N ' + esc(a.serial) : ''}</div></div>${lineaDe(a)}${tagCat(a.categoria_id)} ${badgeEstado(a.estado)}
    ${puede('asignar') ? `<button class="btn sm" data-q="lib:${a.id}" title="Reasignar o liberar">👤</button><button class="btn sm" data-q="est:${a.id}" title="Cambiar estado">🎨</button>` : ''}</div>`).join('')}</div>`
    : `<div class="vacio" style="padding:24px"><div class="e">📭</div>No tiene equipos asignados</div>`) +
    (sueltas.length ? `<h3 style="margin:16px 0 8px">📶 Líneas sin equipo</h3><div class="lista">${sueltas.map(s => `<div class="item click deco" data-sim="${s.id}" style="--c:#0ea5e9"><span class="thumb">📶</span><div class="grow"><b>${esc(telefono(s.numero))}</b><div class="small muted">${s.icc ? 'ICC ' + esc(s.icc) : 'Tarjeta SIM'}</div></div></div>`).join('')}</div>` : '');
}

/** Elegir varios equipos disponibles y asignárselos a la persona. */
function elegirEquipos(pid) {
  const libres = (D.t.activos || []).filter(a => a.estado === 'Disponible').sort((a, b) => a.nombre.localeCompare(b.nombre));
  const sel = new Set();
  const m = modal({
    titulo: `Asignar equipos a ${esc(nomPersona(persona(pid)))}`, ancho: 720,
    cuerpo: `<input type="search" id="ee-q" placeholder="Filtrar equipos disponibles…" style="margin-bottom:10px"><div class="lista" id="ee-l" style="max-height:52vh;overflow:auto"></div>
      <label class="check" style="margin-top:12px"><input type="checkbox" id="ee-hoja" checked> Abrir después la hoja de entrega para firmar</label>`,
    botones: [{ t: 'Cancelar' }, {
      t: 'Asignar', cls: 'pri', fn: async (mm) => {
        if (!sel.size) { toast('Marca algún equipo', 'error'); return false; }
        await inv('asignar', { destinos: [...sel].map(i => ({ activo_id: i, persona_id: pid, estado: null })), nota: null });
        toast(`${sel.size} equipo(s) asignados`);
        const hoja = mm.body.querySelector('#ee-hoja').checked, ids = [...sel];
        await acc.refrescar();
        if (hoja) setTimeout(() => hojaEntrega({ persona_id: pid, activos: ids }), 50);
      },
    }],
  });
  const pintarL = () => {
    const t = norm(m.body.querySelector('#ee-q').value);
    m.body.querySelector('#ee-l').innerHTML = libres.filter(a => !t || norm([a.nombre, a.serial, a.codigo, a.marca, a.modelo, cat(a.categoria_id).nombre].join(' ')).includes(t))
      .map(a => `<label class="item click"><input type="checkbox" data-s="${a.id}" ${sel.has(a.id) ? 'checked' : ''} style="width:16px;height:16px">${miniatura(a)}<div class="grow"><b>${esc(a.nombre)}</b><div class="small muted">${esc(a.codigo || '')} ${a.serial ? '· S/N ' + esc(a.serial) : ''}</div></div>${tagCat(a.categoria_id)}</label>`).join('') || '<div class="vacio">No hay equipos Disponibles</div>';
  };
  m.body.querySelector('#ee-q').addEventListener('input', pintarL);
  on(m.body, '[data-s]', 'change', (e, c) => c.checked ? sel.add(+c.dataset.s) : sel.delete(+c.dataset.s));
  pintarL();
}

// ================= baja =================

function asistenteBaja(pid) {
  const p = persona(pid), eq = equiposDe(pid);
  const destinos = ESTADOS.filter(e => !['En uso', 'Préstamo'].includes(e.n)).map(e => `<option value="e:${e.n}">${e.i} ${e.n}</option>`).join('');
  const m = modal({
    titulo: `🚪 Dar de baja a ${esc(nomPersona(p))}`, ancho: 860,
    cuerpo: `<div class="form" style="margin-bottom:12px"><label class="f"><span>Fecha de baja</span><input type="date" id="b-f" value="${D.hoy}"></label><label class="f c3"><span>Motivo / nota (opcional)</span><input type="text" id="b-n" placeholder="Ej.: fin de contrato"></label></div>
      ${eq.length ? `<div class="row" style="margin-bottom:8px"><h3>¿Qué hacemos con sus ${eq.length} equipos?</h3><span class="right small muted">Aplicar a todos:</span><select id="b-todos" style="width:200px"><option value="">—</option>${destinos}<option value="p">👤 Reasignar a…</option></select></div>
      <div class="lista">${eq.map(a => `<div class="item" data-b="${a.id}">${miniatura(a)}<div class="grow"><b>${esc(a.nombre)}</b><div class="small muted">${esc(a.codigo || '')} ${a.serial ? '· S/N ' + esc(a.serial) : ''}</div></div>
        <select class="b-d" style="width:190px">${destinos}<option value="p">👤 Reasignar a…</option></select><select class="b-p hidden" style="width:220px">${opcionesPersonas('', { vacia: '— Elige usuario —' }).replace(`<option value="${pid}"`, `<option disabled value="${pid}"`)}</select></div>`).join('')}</div>
      <label class="check" style="margin-top:12px"><input type="checkbox" id="b-hoja"> Firmar después una hoja de devolución con estos equipos</label>` : '<p class="muted">No tiene equipos asignados.</p>'}
      <p class="small muted">Todo queda registrado en el histórico del usuario y de cada equipo. La ficha se conserva (de baja) y pierde el acceso a la app si lo tenía.</p>`,
    botones: [{ t: 'Cancelar' }, {
      t: 'Dar de baja', cls: 'pri', fn: async (mm) => {
        const ds = [];
        for (const r of $$('[data-b]', mm.body)) {
          const d = r.querySelector('.b-d').value;
          if (d === 'p') {
            const np = r.querySelector('.b-p').value;
            if (!np) { toast('Elige a quién se reasigna cada equipo', 'error'); return false; }
            ds.push({ activo_id: +r.dataset.b, persona_id: +np, estado: null });
          } else ds.push({ activo_id: +r.dataset.b, persona_id: null, estado: d.slice(2) });
        }
        const hoja = mm.body.querySelector('#b-hoja')?.checked;
        await inv('baja_usuario', { personaId: pid, fecha: mm.body.querySelector('#b-f').value || D.hoy, destinos: ds, nota: mm.body.querySelector('#b-n').value });
        toast(`${nomPersona(p)} dado/a de baja`);
        await acc.refrescar();
        if (hoja) setTimeout(() => hojaEntrega({ persona_id: pid, tipo: 'devolucion', activos: eq.map(a => a.id) }), 50);
      },
    }],
  });
  const sync = (r) => r.querySelector('.b-p').classList.toggle('hidden', r.querySelector('.b-d').value !== 'p');
  on(m.body, '.b-d', 'change', (e, s) => sync(s.closest('[data-b]')));
  m.body.querySelector('#b-todos')?.addEventListener('change', (e) => { if (!e.target.value) return; $$('[data-b]', m.body).forEach(r => { r.querySelector('.b-d').value = e.target.value; sync(r); }); });
}

// ================= acceso a la app y permisos (como Snipe-IT) =================

function pintarAcceso(el, p) {
  if (p.origen === 'ad') return pintarAccesoAd(el, p);
  let rol = p.rol || 'admin';
  let perms = new Set(p.login ? (JSON.parse(p.permisos || '[]')) : D.permisosAdmin);
  el.innerHTML = `<p class="muted" style="margin-top:0">Da acceso a la aplicación a esta persona y elige qué puede hacer. El <b>Súper Admin</b> lo puede todo; el <b>Admin</b> empieza con lo básico (crear fichas, asignar, adjuntar, ver gráficas y exportar) y el <b>Usuario</b> sin ningún permiso (solo consulta). En los dos puedes marcar o quitar casillas sin que cambie el rol.</p>
    <div class="form" style="max-width:720px"><label class="f c2"><span>Usuario de acceso</span><input type="text" id="ac-l" value="${esc(p.login || p.usuario || '')}"></label>
    <label class="f c2"><span>${p.login ? 'Nueva contraseña (vacío = no cambiar)' : 'Contraseña inicial'}</span><input type="password" id="ac-p" autocomplete="new-password"></label></div>
    <div class="chips" style="margin:14px 0 8px">${Object.entries(ROL).map(([k, [l, c]]) => `<span class="chip" data-rol="${k}" data-c="${c}">${l}</span>`).join('')}</div>
    <div id="ac-perms" style="display:grid;grid-template-columns:1fr 1fr;gap:6px 18px;max-width:760px"></div>
    <div class="row" style="margin-top:16px"><button class="btn pri" id="ac-ok">${p.login ? 'Guardar permisos' : 'Dar acceso'}</button>${p.login && p.id !== D.op.id ? '<button class="btn peligro" id="ac-quitar">Quitar acceso</button>' : ''}</div>`;
  const pintarPerms = () => {
    $$('[data-rol]', el).forEach(c => { const s = c.dataset.rol === rol; c.classList.toggle('on', s); c.style.background = s ? c.dataset.c : ''; });
    $('#ac-perms', el).innerHTML = D.permisos.map(([k, l]) => `<label class="check" style="${rol === 'superadmin' ? 'opacity:.6' : ''}"><input type="checkbox" data-perm="${k}" ${rol === 'superadmin' || perms.has(k) ? 'checked' : ''} ${rol === 'superadmin' ? 'disabled' : ''}> ${l}</label>`).join('');
  };
  on(el, '[data-rol]', 'click', (e, c) => { rol = c.dataset.rol; if (rol === 'admin') perms = new Set(D.permisosAdmin); if (rol === 'personalizado') perms = new Set(); pintarPerms(); });
  on(el, '[data-perm]', 'change', (e, c) => { c.checked ? perms.add(c.dataset.perm) : perms.delete(c.dataset.perm); });
  $('#ac-ok', el).onclick = async () => {
    try {
      await inv('guardar_acceso', { personaId: p.id, login: $('#ac-l', el).value, password: $('#ac-p', el).value || null, rol, permisos: [...perms] });
      toast('Acceso guardado'); await acc.refrescar();
    } catch (e) { toast(e.message, 'error'); }
  };
  $('#ac-quitar', el)?.addEventListener('click', async () => {
    if (!await confirmar(`¿Quitar el acceso a la app a ${esc(nomPersona(p))}? La ficha se conserva.`, { peligro: true, si: 'Quitar acceso' })) return;
    try { await inv('guardar_acceso', { personaId: p.id, login: null, password: null, rol: 'admin', permisos: [] }); toast('Acceso retirado'); await acc.refrescar(); } catch (e) { toast(e.message, 'error'); }
  });
  pintarPerms();
}

/** Cuenta del Directorio Activo: el rol sale de sus grupos, salvo que se fije a mano. */
function pintarAccesoAd(el, p) {
  let manual = !!p.permisos_manual;
  let rol = p.rol && p.rol !== 'sin_acceso' ? p.rol : 'admin';
  let perms = new Set(JSON.parse(p.permisos || '[]'));
  if (!p.rol) perms = new Set(D.permisosAdmin);
  const pintar = () => {
    el.innerHTML = `<p class="muted" style="margin-top:0">Cuenta del <b>Directorio Activo</b> <span class="mono">${esc(p.ad_sam || '')}</span>. Entra con su usuario de Windows y su rol se calcula con los <b>grupos del AD</b> configurados en la consola del servidor cada vez que inicia sesión.</p>
      <p>Ahora: ${p.rol && p.rol !== 'sin_acceso' ? `<b>${ROL[p.rol]?.[0] || p.rol}</b>` : '<b>sin acceso</b>'} · ${manual ? 'fijado a mano' : 'según sus grupos'}${p.ultimo_acceso ? ` · último acceso ${esc(p.ultimo_acceso)}` : ''}</p>
      <label class="check"><input type="checkbox" id="ad-man" ${manual ? 'checked' : ''} ${p.id === D.op.id ? 'disabled' : ''}> Fijar los permisos a mano para esta persona (no usar los grupos)</label>
      <div id="ad-zona" class="${manual ? '' : 'hidden'}">
        <div class="chips" style="margin:14px 0 8px">${Object.entries({ ...ROL, sin_acceso: ['Sin acceso', '#6b7280'] }).map(([k, [l, c]]) => `<span class="chip" data-rol="${k}" data-c="${c}">${l}</span>`).join('')}</div>
        <div id="ac-perms" style="display:grid;grid-template-columns:1fr 1fr;gap:6px 18px;max-width:760px"></div>
      </div>
      <div class="row" style="margin-top:16px"><button class="btn pri" id="ac-ok" ${p.id === D.op.id ? 'disabled' : ''}>Guardar</button></div>`;
    pintarPerms();
  };
  const pintarPerms = () => {
    $$('[data-rol]', el).forEach(c => { const s = c.dataset.rol === rol; c.classList.toggle('on', s); c.style.background = s ? c.dataset.c : ''; });
    const z = $('#ac-perms', el); if (!z) return;
    const fijo = rol === 'superadmin' || rol === 'sin_acceso';
    z.innerHTML = D.permisos.map(([k, l]) => `<label class="check" style="${fijo ? 'opacity:.6' : ''}"><input type="checkbox" data-perm="${k}" ${rol === 'superadmin' || (rol !== 'sin_acceso' && perms.has(k)) ? 'checked' : ''} ${fijo ? 'disabled' : ''}> ${l}</label>`).join('');
  };
  on(el, '#ad-man', 'change', (e, c) => { manual = c.checked; $('#ad-zona', el).classList.toggle('hidden', !manual); });
  on(el, '[data-rol]', 'click', (e, c) => { rol = c.dataset.rol; if (rol === 'admin') perms = new Set(D.permisosAdmin); if (rol === 'personalizado') perms = new Set(); pintarPerms(); });
  on(el, '[data-perm]', 'change', (e, c) => { c.checked ? perms.add(c.dataset.perm) : perms.delete(c.dataset.perm); });
  on(el, '#ac-ok', 'click', async () => {
    try {
      await inv('guardar_acceso', { personaId: p.id, rol, permisos: [...perms], manual });
      toast(manual ? 'Permisos fijados' : 'Se usarán los grupos del AD en su próximo inicio de sesión'); await acc.refrescar();
    } catch (e) { toast(e.message, 'error'); }
  });
  pintar();
}

// ================= alta / edición =================

export function formPersona(id = null) {
  const p = id ? D.ix.personas.get(id) : { fecha_alta: D.hoy, activo: 1 };
  // sugerencias de los desplegables de Ajustes; se puede escribir otro (las cuentas del AD traen el suyo)
  const defs = [
    { t: 'html', c: 'c4', html: fotoPick(p.foto, '👤') },
    { n: 'nombre', l: 'Nombre', req: true, c: 'c2' }, { n: 'apellidos', l: 'Apellidos', c: 'c2' },
    { n: 'usuario', l: 'Nombre de usuario (dominio)', ph: 'Ej.: ana.garcia' }, { n: 'email', l: 'Correo', t: 'email', c: 'c2' }, { n: 'telefono', l: 'Teléfono / extensión' },
    { n: 'departamento', l: 'Departamento', t: 'lista', lista: 'departamento', vacia: '— Sin departamento —' }, { n: 'cargo', l: 'Cargo', t: 'lista', lista: 'cargo', vacia: '— Sin cargo —' }, { n: 'ubicacion', l: 'Ubicación / sede', t: 'lista', lista: 'ubicacion', vacia: '— Sin ubicación —' }, { n: 'fecha_alta', l: 'Fecha de alta', t: 'date' },
    { n: 'notas', l: 'Notas', t: 'textarea', c: 'c4' },
    { t: 'grupo', l: 'Campos extra <span style="text-transform:none;font-weight:400;letter-spacing:0">— si se dejan vacíos no aparecen en la ficha</span>' },
    { t: 'html', html: extrasHTML(p.extras) },
  ];
  const m = modal({
    titulo: id ? 'Editar ficha de usuario' : 'Nueva ficha de usuario', ancho: 820, cuerpo: `<div class="form">${form(defs, p)}</div>`,
    botones: [{ t: 'Cancelar' }, {
      t: 'Guardar', cls: 'pri', fn: async (mm) => {
        const v = leerForm(mm.body, defs); if (!v) return false;
        v.extras = leerExtras(mm.body);
        const f = await foto.subir(); if (f !== undefined) v.foto = f;
        if (id) v.id = id;
        const nid = await inv('guardar', { tabla: 'personas', datos: v });
        toast(id ? 'Ficha guardada' : 'Ficha creada');
        await acc.refrescar();
        if (!id) setTimeout(() => abrirPersona(nid), 50);
      },
    }],
  });
  const foto = activarFoto(m.body);
  activarExtras(m.body);
}
acc.formPersona = formPersona;
