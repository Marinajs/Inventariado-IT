// Pestaña Préstamo de equipos: calendario con barras de colores, alta, devolución y avisos.
import { D, acc, FICHAS, inv, $, esc, on, toast, puede, modal, confirmar, fecha, persona, activo, nomPersona, nomActivo, colorDe, sumarDias, diasEntre, iso8601, opcionesPersonas, cat, avatar, miniatura, badgeEstado, pedir, plegable, fechaHora, dialogo } from './core.js';
import { hojaPrestamo } from './hoja.js';
import { adjuntosDe } from './comunes.js';

let mes = null; // primer día del mes visible (Date)
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const colorPrest = (p) => colorDe('a' + p.activo_id);
const vencido = (p) => p.estado === 'activo' && p.hasta < D.hoy;
const ETQ = { programado: ['Programado', '#d48a00'], activo: ['En curso', '#6a4ce2'], devuelto: ['Devuelto', '#0a9e62'], cancelado: ['Cancelado', '#8b92a3'] };
const etiqueta = (p) => vencido(p) ? ['Vencido', '#d63a3a'] : ETQ[p.estado] || [p.estado, '#888'];
const badgeP = (p) => { const [l, c] = etiqueta(p); return `<span class="badge" style="background:${c}1c;color:${c}">${l}</span>`; };
const corto = (u) => u ? [u.nombre, (u.apellidos || '').trim().split(/\s+/)[0]].filter(Boolean).join(' ') : 'Sin usuario';
const hojasDe = (pid) => adjuntosDe('prestamo', pid);
const fin = (p) => p.estado === 'devuelto' ? (p.devuelto || p.hasta) : (vencido(p) ? D.hoy : p.hasta);

export function render(el) {
  if (!mes) { const h = new Date(D.hoy + 'T12:00:00'); mes = new Date(h.getFullYear(), h.getMonth(), 1, 12); }
  const ps = D.t.prestamos || [];
  const venc = ps.filter(vencido), curso = ps.filter(p => p.estado === 'activo' && !vencido(p)), prog = ps.filter(p => p.estado === 'programado');
  const conflicto = (p) => p.estado === 'programado' && p.desde <= D.hoy;
  el.innerHTML = `<div class="cabecera"><div><h1>Préstamo de equipos</h1><div class="sub">Al llegar el día, el equipo pasa solo a «Préstamo»; si no se devuelve a tiempo, se avisa por correo.</div></div>
    <div class="right row"><button class="btn" id="avisos" title="Activa los préstamos de hoy y envía ya los avisos pendientes">✉️ Comprobar y avisar</button><button class="btn pri" id="nuevo">＋ Nuevo préstamo</button></div></div>
    <div class="kpis"><div class="kpi" style="--k:#d63a3a"><div class="l">⏰ Vencidos</div><div class="v">${venc.length}</div></div>
      <div class="kpi" style="--k:#6a4ce2"><div class="l">🔁 En curso</div><div class="v">${curso.length}</div></div>
      <div class="kpi" style="--k:#d48a00"><div class="l">📅 Programados</div><div class="v">${prog.length}</div></div>
      <div class="kpi click" style="--k:#0a9e62" id="k-pre" title="Ver los equipos de préstamo"><div class="l">✅ Disponibles para prestar</div><div class="v">${(D.t.activos || []).filter(a => a.prestamo && a.estado === 'Disponible').length}</div><div class="s">de ${(D.t.activos || []).filter(a => a.prestamo).length} equipos de préstamo</div></div></div>
    <div style="display:grid;grid-template-columns:minmax(0,2.3fr) minmax(280px,1fr);gap:16px;align-items:start">
      <div><div class="row" style="margin-bottom:10px"><button class="btn sm" id="m-ant">‹</button><h2 style="min-width:190px;text-align:center;text-transform:capitalize">${MESES[mes.getMonth()]} ${mes.getFullYear()}</h2><button class="btn sm" id="m-sig">›</button><button class="btn sm" id="m-hoy">Hoy</button>
        <span class="small muted right">Clic en un día para prestar desde esa fecha</span></div><div class="cal" id="cal"></div></div>
      <div class="lista" id="lado"></div>
    </div>`;
  $('#m-ant', el).onclick = () => { mes.setMonth(mes.getMonth() - 1); acc.repintar(); };
  $('#m-sig', el).onclick = () => { mes.setMonth(mes.getMonth() + 1); acc.repintar(); };
  $('#m-hoy', el).onclick = () => { mes = null; acc.repintar(); };
  $('#nuevo', el).onclick = () => nuevoPrestamo();
  $('#k-pre', el).onclick = () => acc.ir('activos', { prestamo: true });
  $('#avisos', el).onclick = async (e) => {
    e.target.disabled = true;
    try { const [a, n] = await inv('procesar_ahora'); toast(`${a} préstamo(s) activados · ${n} aviso(s) enviados`); await acc.refrescar(); }
    catch (x) { toast(x.message, 'error'); } finally { e.target.disabled = false; }
  };
  pintarCalendario($('#cal', el));
  const bloque = (clave, tit, color, lista) => lista.length ? plegable('pre-' + clave, `<span class="dot" style="background:${color}"></span><h3>${tit}</h3>`, `<div class="lista">${lista.map(p => {
    const a = activo(p.activo_id), u = persona(p.persona_id);
    return `<div class="item click" data-p="${p.id}" style="border-left:4px solid ${colorPrest(p)}">${avatar(u)}<div class="grow" style="min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a?.nombre || 'Equipo borrado')}</b><div class="small muted">${esc(nomPersona(u))} · ${fecha(p.desde)} → ${fecha(p.hasta)}${vencido(p) ? ` · <b style="color:var(--bad)">⏰ ${diasEntre(p.hasta, D.hoy)} ${diasEntre(p.hasta, D.hoy) === 1 ? 'día' : 'días'} tarde</b>` : ''}</div>${conflicto(p) ? '<div class="small" style="color:var(--bad)">⚠ El equipo no está Disponible</div>' : ''}</div>${hojasDe(p.id).length ? '<span title="Hoja de préstamo firmada">📝</span>' : ''}</div>`;
  }).join('')}</div>`, { extra: `<span class="small muted">${lista.length}</span>` }) : '';
  const devueltos = ps.filter(p => p.estado === 'devuelto').sort((a, b) => (b.devuelto || '').localeCompare(a.devuelto || '')).slice(0, 6);
  // hojas de préstamo firmadas: se van guardando aquí, la más reciente arriba
  const hojas = (D.t.adjuntos || []).filter(x => x.entidad === 'prestamo' && D.ix.prestamos?.has(x.entidad_id)).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const bHojas = hojas.length ? plegable('pre-hojas', '<span>📝</span><h3>Hojas de préstamo firmadas</h3>', `<div class="lista" style="max-height:290px;overflow:auto">${hojas.map(x => {
    const p = D.ix.prestamos.get(x.entidad_id), a = activo(p.activo_id), u = persona(p.persona_id);
    return `<div class="item click" data-hoja="${x.id}">${avatar(u)}<div class="grow" style="min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(corto(u))} · ${esc(a?.nombre || 'Equipo borrado')}</b><div class="small muted">Firmada el ${fechaHora(x.fecha)} · hasta ${fecha(p.hasta)}</div></div>
      <button class="btn sm" data-hguardar="${x.id}" title="Guardar una copia">💾</button>${puede('adjuntar') ? `<button class="btn sm peligro" data-hquitar="${x.id}" title="Quitar">🗑</button>` : ''}</div>`;
  }).join('')}</div>`, { extra: `<span class="small muted">${hojas.length}</span>` }) : '';
  $('#lado', el).innerHTML = (bHojas + bloque('venc', 'Vencidos', '#d63a3a', venc) + bloque('curso', 'En curso', '#6a4ce2', curso) + bloque('prog', 'Programados', '#d48a00', prog.sort((a, b) => a.desde.localeCompare(b.desde))) + bloque('dev', 'Últimas devoluciones', '#0a9e62', devueltos)) ||
    '<div class="vacio"><div class="e">🔁</div>Sin préstamos todavía</div>';
  on($('#lado', el), '[data-hoja]', 'click', (e, b) => { if (e.target.closest('button')) return; inv('abrir_adjunto', { id: +b.dataset.hoja }).catch(x => toast(x.message, 'error')); });
  on($('#lado', el), '[data-hguardar]', 'click', async (e, b) => {
    const x = D.ix.adjuntos.get(+b.dataset.hguardar);
    const ruta = await dialogo.save({ defaultPath: x.nombre });
    if (ruta) await inv('guardar_adjunto_como', { id: x.id, ruta }).then(() => toast('Copia guardada')).catch(er => toast(er.message, 'error'));
  });
  on($('#lado', el), '[data-hquitar]', 'click', async (e, b) => {
    const x = D.ix.adjuntos.get(+b.dataset.hquitar);
    if (!await confirmar(`¿Quitar «${esc(x.nombre)}» de Préstamos? Sigue en los documentos del usuario y del equipo.`, { peligro: true, si: 'Quitar' })) return;
    await inv('eliminar_adjunto', { id: x.id }).catch(er => toast(er.message, 'error'));
    await acc.refrescar();
  });
  on(el, '[data-p]', 'click', (e, b) => abrirPrestamo(+b.dataset.p));
  on($('#cal', el), '.fondo', 'click', (e, f) => nuevoPrestamo({ desde: f.dataset.d < D.hoy ? D.hoy : f.dataset.d }));
}

function pintarCalendario(cal) {
  const primero = new Date(mes); const dow = (primero.getDay() + 6) % 7;
  let ini = iso8601(new Date(primero.getFullYear(), primero.getMonth(), 1 - dow, 12));
  const mesN = mes.getMonth();
  const ps = (D.t.prestamos || []).filter(p => p.estado !== 'cancelado');
  let html = `<div class="cal-dias">${['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map(d => `<div>${d}</div>`).join('')}</div>`;
  for (let w = 0; w < 6; w++) {
    const ws = sumarDias(ini, w * 7), we = sumarDias(ws, 6);
    if (w >= 4 && new Date(ws + 'T12:00:00').getMonth() !== mesN) break;
    let fila = '';
    for (let i = 0; i < 7; i++) {
      const d = sumarDias(ws, i), fuera = new Date(d + 'T12:00:00').getMonth() !== mesN, hoy = d === D.hoy;
      fila += `<div class="fondo ${fuera ? 'fuera' : ''} ${hoy ? 'hoy' : ''}" data-d="${d}" style="grid-column:${i + 1}"></div><div class="num ${fuera ? 'fuera' : ''} ${hoy ? 'hoy' : ''}" style="grid-column:${i + 1}"><span>${+d.slice(8)}</span></div>`;
    }
    // segmentos de la semana y carriles
    const segs = ps.filter(p => p.desde <= we && fin(p) >= ws).map(p => ({ p, a: p.desde < ws ? ws : p.desde, b: fin(p) > we ? we : fin(p) }))
      .sort((x, y) => x.a.localeCompare(y.a) || y.b.localeCompare(x.b));
    const carriles = [];
    for (const s of segs) {
      let c = carriles.findIndex(fin => fin < s.a);
      if (c < 0) { c = carriles.length; carriles.push(''); }
      carriles[c] = s.b; s.c = c;
    }
    for (const s of segs) {
      const col = diasEntre(ws, s.a) + 1, span = diasEntre(s.a, s.b) + 1, a = activo(s.p.activo_id), u = persona(s.p.persona_id);
      const cls = [s.p.estado, vencido(s.p) ? 'vencido' : '', s.p.desde < ws ? 'cont-izq' : '', fin(s.p) > we ? 'cont-der' : ''].join(' ');
      // si se devuelve (o aún no se ha devuelto) después de lo previsto: verde lo programado, rojo los días de retraso
      const f = fin(s.p), tarde = s.p.hasta < f, retraso = tarde ? diasEntre(s.p.hasta, f) : 0;
      let fondo = colorPrest(s.p), extra = '';
      if (tarde) {
        const ok = s.a <= s.p.hasta ? Math.min(diasEntre(s.a, s.p.hasta) + 1, span) : 0, pc = (ok / span * 100).toFixed(2);
        fondo = ok >= span ? 'var(--ok)' : ok ? `linear-gradient(90deg, var(--ok) 0 ${pc}%, var(--bad) ${pc}% 100%)` : 'var(--bad)';
        if (s.b === f) extra = ` · ⏰ ${retraso} ${retraso === 1 ? 'día' : 'días'} tarde`;
      }
      const tip = `<b>${esc(a?.nombre || 'Equipo borrado')}</b>${a?.serial ? '<br>S/N ' + esc(a.serial) : ''}<br>👤 ${esc(nomPersona(u))}<br>${fecha(s.p.desde)} → ${fecha(s.p.hasta)}<br>${esc(s.p.motivo || '')}<br>${etiqueta(s.p)[0]}${retraso ? `<br><span style="color:#ff8a8a">⏰ ${retraso} ${retraso === 1 ? 'día' : 'días'} de retraso</span>` : ''}`;
      fila += `<div class="barra ${cls}${tarde ? ' tarde' : ''}" data-p="${s.p.id}" data-tip="${esc(tip)}" style="grid-row:${s.c + 2};grid-column:${col} / span ${span};background:${fondo}">${esc(corto(u))} · ${esc(a?.nombre || '¿?')}${extra}</div>`;
    }
    html += `<div class="semana" style="min-height:${Math.max(108, 34 + carriles.length * 26)}px">${fila}</div>`;
  }
  cal.innerHTML = html;
}

// ================= ficha y acciones =================

export function abrirPrestamo(id) {
  const m = modal({ titulo: 'Préstamo', ancho: 640, alCerrar: () => FICHAS.delete(pintar) });
  function pintar() {
    const p = D.ix.prestamos?.get(id);
    if (!p) { m.cerrar(); return; }
    const a = activo(p.activo_id), u = persona(p.persona_id);
    m.body.innerHTML = `<div class="lista" style="margin-bottom:12px">
      <div class="item click" data-act="${p.activo_id}" style="border-left:5px solid ${colorPrest(p)}">${miniatura(a)}<div class="grow"><b>${esc(a?.nombre || 'Equipo borrado')}</b><div class="small muted">${esc(a?.codigo || '')} ${a?.serial ? '· S/N ' + esc(a.serial) : ''}</div></div>${a ? badgeEstado(a.estado) : ''}</div>
      <div class="item click" data-per="${p.persona_id}">${avatar(u)}<div class="grow"><b>${esc(nomPersona(u))}</b><div class="small muted">${esc(u?.departamento || '')} ${u?.email ? '· ' + esc(u.email) : ''}</div></div></div></div>
      <div class="datos"><div class="dato"><div class="k">Estado</div><div class="v">${badgeP(p)}</div></div><div class="dato"><div class="k">Desde</div><div class="v">${fecha(p.desde)}</div></div>
      <div class="dato"><div class="k">Devolución prevista</div><div class="v">${fecha(p.hasta)} <span class="muted small">(${diasEntre(p.desde, p.hasta) + 1} días)</span></div></div>
      ${p.devuelto ? `<div class="dato"><div class="k">Devuelto el</div><div class="v">${fecha(p.devuelto)}</div></div>` : ''}
      ${vencido(p) ? `<div class="dato"><div class="k">Retraso</div><div class="v" style="color:var(--bad)">${diasEntre(p.hasta, D.hoy)} días ${p.aviso_ultimo ? `· último aviso ${fecha(p.aviso_ultimo)}` : ''}</div></div>` : ''}
      <div class="dato ancho"><div class="k">Motivo</div><div class="v">${esc(p.motivo || '—')}</div></div>${p.notas ? `<div class="dato ancho"><div class="k">Notas</div><div class="v">${esc(p.notas)}</div></div>` : ''}
      <div class="dato"><div class="k">Registrado por</div><div class="v small">${esc(p.operador || '')}</div></div></div>
      ${hojasDe(id).length ? `<h3 style="margin:14px 0 6px">📝 Hoja de préstamo</h3><div class="lista">${hojasDe(id).map(x => `<div class="item click" data-hoja="${x.id}"><span style="font-size:20px">📝</span><div class="grow"><b>${esc(x.nombre)}</b><div class="small muted">${esc(x.tipo || '')} · ${fechaHora(x.fecha)} · ${esc(x.operador || '')}</div></div></div>`).join('')}</div>` : ''}
      <div class="acciones" style="margin-top:14px">${['activo', 'programado'].includes(p.estado) ? `<button class="btn" data-x="hoja">✍️ ${hojasDe(id).length ? 'Otra hoja de préstamo' : 'Hoja de préstamo'}</button>` : ''}${p.estado === 'activo' ? '<button class="btn pri" data-x="devolver">↩️ Marcar devuelto</button><button class="btn" data-x="ampliar">📅 Ampliar plazo</button>' : ''}
      ${p.estado === 'programado' ? '<button class="btn" data-x="ampliar">📅 Cambiar fecha fin</button><button class="btn peligro" data-x="cancelar">Cancelar préstamo</button>' : ''}
      ${['devuelto', 'cancelado'].includes(p.estado) ? '<button class="btn peligro" data-x="borrar">🗑 Borrar registro</button>' : ''}</div>`;
  }
  FICHAS.add(pintar);
  m.body.addEventListener('click', async (e) => {
    const p = D.ix.prestamos.get(id);
    const ac = e.target.closest('[data-act]'); if (ac) return acc.abrirActivo(+ac.dataset.act);
    const pe = e.target.closest('[data-per]'); if (pe) return acc.abrirPersona(+pe.dataset.per);
    const hj = e.target.closest('[data-hoja]'); if (hj) return inv('abrir_adjunto', { id: +hj.dataset.hoja }).catch(er => toast(er.message, 'error'));
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'hoja') return hojaPrestamo(id);
    try {
      if (x === 'devolver') {
        const v = await pedir('Devolución del equipo', [{ n: 'estado', l: '¿Cómo vuelve el equipo?', t: 'select', op: [['Disponible', '✅ Bien: Disponible'], ['Reparación', '🔧 Necesita reparación'], ['Estropeado', '⚠️ Estropeado']], c: 'c4' }, { n: 'nota', l: 'Nota (opcional)', c: 'c4' }], {}, { boton: 'Marcar devuelto' });
        if (!v) return;
        await inv('devolver_prestamo', { id, estadoFinal: v.estado, nota: v.nota || null }); toast('Préstamo cerrado');
      }
      if (x === 'ampliar') {
        const v = await pedir('Nueva fecha de devolución', [{ n: 'hasta', l: 'Devolver el', t: 'date', req: true, c: 'c4' }], { hasta: p.hasta > D.hoy ? p.hasta : sumarDias(D.hoy, 7) });
        if (!v) return;
        await inv('ampliar_prestamo', { id, hasta: v.hasta }); toast('Plazo cambiado');
      }
      if (x === 'cancelar') { if (!await confirmar('¿Cancelar este préstamo programado?')) return; await inv('devolver_prestamo', { id, estadoFinal: null, nota: 'cancelado' }); toast('Préstamo cancelado'); }
      if (x === 'borrar') { if (!await confirmar('¿Borrar este registro de préstamo? El histórico del equipo lo conserva.', { peligro: true, si: 'Borrar' })) return; await inv('eliminar', { tabla: 'prestamos', id }); }
      await acc.refrescar();
    } catch (er) { toast(er.message, 'error'); }
  });
  pintar();
}
acc.abrirPrestamo = abrirPrestamo;

export function nuevoPrestamo(o = {}) {
  const orden = (a, b) => cat(a.categoria_id).nombre.localeCompare(cat(b.categoria_id).nombre) || a.nombre.localeCompare(b.nombre);
  const disponibles = (D.t.activos || []).filter(a => a.estado === 'Disponible' || a.id === o.activo_id).sort(orden);
  // solo los equipos de préstamo, salvo que se pida ver todos (o se venga desde la ficha de otro equipo)
  let todos = !!o.activo_id && !activo(o.activo_id)?.prestamo;
  const opcionesEq = () => {
    const lista = disponibles.filter(a => todos || a.prestamo || a.id === o.activo_id);
    return `<option value="">${lista.length ? '— Elige equipo —' : '— No hay equipos de préstamo disponibles —'}</option>` + lista.map(a => `<option value="${a.id}" ${a.id === o.activo_id ? 'selected' : ''}>${cat(a.categoria_id).icono || ''} ${esc(a.nombre)}${a.serial ? ' · S/N ' + esc(a.serial) : ''}${a.codigo ? ' · ' + esc(a.codigo) : ''}${a.prestamo ? '' : ' (no es de préstamo)'}</option>`).join('');
  };
  const nPre = disponibles.filter(a => a.prestamo).length;
  const desde = o.desde || D.hoy;
  const m = modal({
    titulo: '🔁 Nuevo préstamo', ancho: 600,
    cuerpo: `<div class="form">
      <label class="f c4 req"><span>Equipo de préstamo disponible</span><select id="np-a">${opcionesEq()}</select></label>
      <label class="check c4 small" style="margin-top:-4px"><input type="checkbox" id="np-todos" ${todos ? 'checked' : ''}> Mostrar también los demás equipos Disponibles ${nPre ? '' : '<span class="muted">— aún no hay ninguno marcado «de préstamo»: márcalo en su ficha (Editar)</span>'}</label>
      <label class="f c4 req"><span>¿Quién se lo lleva?</span><select id="np-p">${opcionesPersonas(o.persona_id, { vacia: '— Elige usuario —' })}</select></label>
      <label class="f req"><span>Desde</span><input type="date" id="np-d" value="${desde}" min="${D.hoy}"></label>
      <label class="f"><span>Días</span><input type="number" id="np-n" value="7" min="1"></label>
      <label class="f c2 req"><span>Hasta (devolución)</span><input type="date" id="np-h" value="${sumarDias(desde, 6)}"></label>
      <label class="f c4 req"><span>Motivo</span><input type="text" id="np-m" placeholder="Ej.: viaje a cliente, sustitución temporal mientras se repara su portátil"></label></div>
      <p class="small muted">Si empieza hoy, el equipo pasa ya a «Préstamo». Si no se devuelve el día indicado, se avisa por correo a IT ${D.cfg.avisar_usuario === '1' ? 'y al usuario' : ''} cada día.</p>`,
    botones: [{ t: 'Cancelar' }, {
      t: 'Crear préstamo', cls: 'pri', fn: async (mm) => {
        const g = (s) => mm.body.querySelector(s).value;
        if (!g('#np-a') || !g('#np-p') || !g('#np-d') || !g('#np-h') || !g('#np-m').trim()) { toast('Rellena equipo, usuario, fechas y motivo', 'error'); return false; }
        const nuevo = await inv('crear_prestamo', { activoId: +g('#np-a'), personaId: +g('#np-p'), desde: g('#np-d'), hasta: g('#np-h'), motivo: g('#np-m').trim() });
        toast('Préstamo creado');
        await acc.refrescar();
        if (nuevo && D.ix.prestamos?.has(nuevo)) modal({
          titulo: '✍️ ¿Firmamos la hoja de préstamo?', ancho: 470, cuerpo: '<p style="margin:0">Si el usuario está delante, puede firmar ahora la hoja con el equipo, las fechas y las condiciones. Si no, la tienes luego en la ficha del préstamo.</p>',
          botones: [{ t: 'Más tarde' }, { t: '✍️ Firmar ahora', cls: 'pri', fn: () => { hojaPrestamo(nuevo); } }],
        });
      },
    }],
  });
  m.body.querySelector('#np-todos').addEventListener('change', (e) => {
    const s = m.body.querySelector('#np-a'), antes = s.value;
    todos = e.target.checked; s.innerHTML = opcionesEq();
    if ([...s.options].some(x => x.value === antes)) s.value = antes;
  });
  const d = m.body.querySelector('#np-d'), n = m.body.querySelector('#np-n'), h = m.body.querySelector('#np-h');
  const deDias = () => { if (d.value && +n.value > 0) h.value = sumarDias(d.value, +n.value - 1); };
  d.addEventListener('change', deDias); n.addEventListener('input', deDias);
  h.addEventListener('change', () => { if (d.value && h.value) n.value = diasEntre(d.value, h.value) + 1; });
}
acc.nuevoPrestamo = (o) => puede('prestamos') && nuevoPrestamo(o);
