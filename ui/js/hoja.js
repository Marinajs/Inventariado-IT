// Hoja de entrega / devolución de material, firmada con el dedo, ratón o lápiz.
import { D, acc, inv, $, $$, esc, on, toast, modal, opciones, persona, activo, nomPersona, cat, opcionesPersonas, comoDataURL, imprimir, fecha, badgeEstado, miniatura, confirmar, simsDeActivo, telefono, diasEntre } from './core.js';

function pad(canvas) {
  const g = canvas.getContext('2d');
  let vacio = true, dib = false, pts = [];
  const ajustar = () => {
    const r = canvas.getBoundingClientRect(), k = devicePixelRatio || 1;
    const prev = vacio ? null : canvas.toDataURL();
    canvas.width = r.width * k; canvas.height = r.height * k;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#13235b'; g.lineWidth = 2.4;
    if (prev) { const i = new Image(); i.onload = () => g.drawImage(i, 0, 0, r.width, r.height); i.src = prev; }
  };
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, e.pressure || 0.5]; };
  canvas.addEventListener('pointerdown', (e) => { dib = true; vacio = false; pts = [pos(e)]; canvas.setPointerCapture(e.pointerId); e.preventDefault(); });
  canvas.addEventListener('pointermove', (e) => {
    if (!dib) return;
    pts.push(pos(e));
    if (pts.length < 3) return;
    const [a, b, c] = pts.slice(-3);
    g.lineWidth = e.pointerType === 'pen' ? 1.2 + b[2] * 2.6 : 2.4;
    g.beginPath();
    g.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    g.quadraticCurveTo(b[0], b[1], (b[0] + c[0]) / 2, (b[1] + c[1]) / 2);
    g.stroke();
  });
  const fin = () => {
    if (dib && pts.length < 3 && pts.length) { const [x, y] = pts[0]; g.beginPath(); g.arc(x, y, 1.4, 0, 7); g.fillStyle = '#13235b'; g.fill(); }
    dib = false;
  };
  canvas.addEventListener('pointerup', fin);
  canvas.addEventListener('pointercancel', fin);
  setTimeout(ajustar, 20);
  return {
    vacio: () => vacio,
    limpiar: () => { g.clearRect(0, 0, canvas.width, canvas.height); vacio = true; },
    png: () => vacio ? '' : canvas.toDataURL('image/png'),
  };
}

/** Cómo vuelve cada equipo en una devolución. */
const VUELTA = {
  bien: { l: 'Bien', i: '✔', c: '#0a9e62' },
  danos: { l: 'Con daños', i: '⚠', c: '#d63a3a' },
  falta: { l: 'Falta algo', i: '◐', c: '#d48a00' },
};

/** Tipo de documento que se propone: entrega (o su anexo si ya tiene alguna) o devolución. */
function documentoPropuesto(tipo, pid) {
  const docs = opciones('documento');
  const busca = (f) => docs.find(f);
  if (tipo === 'devolucion') return busca(d => /devol/i.test(d)) || 'Hoja de devolución';
  const entrega = busca(d => /entrega/i.test(d) && !/anexo|devol/i.test(d));
  const anexo = busca(d => /anexo/i.test(d));
  const yaTiene = pid && (D.t.adjuntos || []).some(a => a.entidad === 'persona' && a.entidad_id === pid && (/entrega/i.test(a.tipo || '') && !/devol/i.test(a.tipo || '')));
  return (yaTiene && anexo) || entrega || 'Hoja de entrega';
}

/**
 * opciones: { persona_id, activos: [ids], tipo: 'entrega'|'devolucion', alGuardar }
 * En la devolución salen todos los equipos que tenía: los que no devuelve quedan tachados.
 */
export function hojaEntrega(o = {}) {
  let tipo = o.tipo || 'entrega';
  const marcados = new Set(o.activos || []);
  let extra = new Set(o.activos || []);
  let tocado = false; // la persona ya ha marcado/desmarcado a mano
  let docTocado = false; // ha elegido el tipo de documento a mano
  const vuelta = new Map(); // id → { e: 'bien'|'danos'|'falta', n: nota }
  const v = (id) => { if (!vuelta.has(id)) vuelta.set(id, { e: 'bien', n: '' }); return vuelta.get(id); };
  const m = modal({ titulo: '✍️ Hoja de entrega de material', ancho: 1000 });
  m.body.innerHTML = `
    <div class="row wrap" style="margin-bottom:12px;align-items:flex-end">
      <div class="chips" style="margin:0 0 6px"><span class="chip" data-tipo="entrega">📦 Entrega</span><span class="chip" data-tipo="devolucion">↩️ Devolución</span></div>
      <label class="f" style="width:235px"><span>Usuario</span><select id="h-p">${opcionesPersonas(o.persona_id, { vacia: '— Elige usuario —' })}</select></label>
      <label class="f" style="width:275px"><span>Tipo de documento</span><select id="h-doc"></select></label>
      <label class="f" style="width:165px"><span>Técnico de IT</span><input type="text" id="h-t" value="${esc(D.op.nombre)}"></label>
    </div>
    <div class="row"><h3>Equipos</h3><span class="small muted" id="h-cuenta"></span>
      <select id="h-add" class="right" style="width:340px"></select></div>
    <div class="small muted" id="h-ayuda" style="margin-top:4px"></div>
    <div class="lista" id="h-eq" style="margin:8px 0 6px;max-height:300px;overflow:auto"></div>
    <label class="check small" style="margin-bottom:4px"><input type="checkbox" id="h-asig" checked> <span id="h-asig-t"></span></label>
    <label class="check small hidden" id="h-rep-l" style="margin-bottom:12px"><input type="checkbox" id="h-rep" checked> 🔧 Pasar a «Reparación» los que vuelven con daños (en vez de «Disponible»)</label>
    <div class="form" style="margin:8px 0 12px">
      <label class="f c2"><span id="h-obs-t"></span><textarea id="h-obs"></textarea></label>
      <label class="f c2"><span>Condiciones (se imprimen en la hoja)</span><textarea id="h-cond">${esc(D.cfg.condiciones_entrega || '')}</textarea></label>
    </div>
    <div class="firmas">
      <div class="firma"><div class="fh">Firma del usuario/a<button class="btn sm right" data-limpiar="0">Borrar</button></div><canvas></canvas></div>
      <div class="firma"><div class="fh">Firma del técnico de IT<button class="btn sm right" data-limpiar="1">Borrar</button></div><canvas></canvas></div>
    </div>
    <div class="row" style="margin-top:14px"><button class="btn" id="h-prev">👁 Vista previa / imprimir sin guardar</button>
      <button class="btn pri right" id="h-ok">✔️ Firmar y guardar</button></div>`;
  const pads = $$('canvas', m.body).map(pad);
  on(m.body, '[data-limpiar]', 'click', (e, b) => pads[+b.dataset.limpiar].limpiar());
  const pidSel = () => +$('#h-p', m.body).value || null;
  const devol = () => tipo === 'devolucion';

  const pintarDoc = () => {
    const sel = $('#h-doc', m.body), actual = docTocado ? sel.value : documentoPropuesto(tipo, pidSel());
    const docs = opciones('documento');
    const lista = docs.includes(actual) ? docs : [actual, ...docs];
    sel.innerHTML = lista.map(d => `<option ${d === actual ? 'selected' : ''}>${esc(d)}</option>`).join('');
  };
  $('#h-doc', m.body).onchange = () => { docTocado = true; };

  const pintarTipo = () => {
    $$('[data-tipo]', m.body).forEach(c => { const sel = c.dataset.tipo === tipo; c.classList.toggle('on', sel); c.style.background = sel ? (tipo === 'entrega' ? '#257de0' : '#6a4ce2') : ''; });
    m.el.querySelector('.mh h2').textContent = devol() ? '✍️ Hoja de devolución de material' : '✍️ Hoja de entrega de material';
    $('#h-asig-t', m.body).textContent = devol() ? 'Quitar al usuario los equipos que devuelve (pasan a «Disponible»)' : 'Asignar a este usuario los equipos marcados que todavía no tiene';
    $('#h-rep-l', m.body).classList.toggle('hidden', !devol());
    $('#h-obs-t', m.body).textContent = devol() ? 'Nota general (se imprime en la hoja)' : 'Observaciones (estado del material, accesorios incluidos…)';
    $('#h-obs', m.body).placeholder = devol() ? 'Ej.: entrega el día de su baja. Pendiente de devolver el móvil.' : 'Ej.: incluye cargador y funda. Pequeño arañazo en la tapa.';
    $('#h-ayuda', m.body).textContent = devol() ? 'Salen todos los equipos que tiene. Desmarca los que no devuelve: saldrán tachados en la hoja. De los que devuelve, indica cómo vuelven.' : '';
  };
  on(m.body, '[data-tipo]', 'click', (e, c) => { tipo = c.dataset.tipo; docTocado = false; if (devol() && !tocado) pidSel() && (D.t.activos || []).filter(a => a.persona_id === pidSel()).forEach(a => marcados.add(a.id)); pintarTipo(); pintarDoc(); pintarEquipos(); });

  const cuenta = () => {
    const ids = idsVisibles();
    $('#h-cuenta', m.body).textContent = devol() ? `devuelve ${[...marcados].filter(i => ids.includes(i)).length} de ${ids.length}` : `${marcados.size} marcados`;
  };
  const idsVisibles = () => {
    const pid = pidSel();
    const suyos = (D.t.activos || []).filter(a => pid && a.persona_id === pid).map(a => a.id);
    return [...new Set([...suyos, ...extra])].filter(i => activo(i));
  };
  const pintarEquipos = () => {
    const pid = pidSel();
    const suyos = (D.t.activos || []).filter(a => pid && a.persona_id === pid).map(a => a.id);
    if (!o.activos?.length && !tocado) suyos.forEach(i => marcados.add(i));
    const ids = idsVisibles();
    $('#h-eq', m.body).innerHTML = ids.map(i => {
      const a = activo(i), sel = marcados.has(a.id), x = v(a.id);
      const tachado = devol() && !sel;
      const elegir = devol() && sel ? `<div class="vuelta" data-v="${a.id}">${Object.entries(VUELTA).map(([k, s]) => `<span class="chip ${x.e === k ? 'on' : ''}" data-ve="${k}" style="${x.e === k ? `background:${s.c};border-color:${s.c}` : `border-color:${s.c}66`}">${s.i} ${s.l}</span>`).join('')}
        <input type="text" class="grow" data-vn="${a.id}" value="${esc(x.n)}" placeholder="${x.e === 'bien' ? 'Nota (opcional)' : x.e === 'danos' ? '¿Qué le pasa? Ej.: pantalla rayada' : '¿Qué falta o qué trae de más? Ej.: sin cargador'}"></div>` : '';
      return `<div class="item hoja-eq ${tachado ? 'tachado' : ''}" style="flex-wrap:wrap"><label class="row grow click" style="gap:10px;min-width:0"><input type="checkbox" data-eq="${a.id}" ${sel ? 'checked' : ''} style="width:16px;height:16px" title="${devol() ? 'Lo devuelve' : 'Se entrega'}">${miniatura(a)}<div class="grow nom"><b>${esc(a.nombre)}</b> <span class="small muted mono">${esc(a.codigo || '')}</span><div class="small muted">${cat(a.categoria_id).nombre} · ${esc([a.marca, a.modelo].filter(Boolean).join(' '))} ${a.serial ? '· S/N ' + esc(a.serial) : ''}</div></div></label>${tachado ? '<span class="tag">No lo devuelve</span>' : badgeEstado(a.estado)}${a.persona_id && a.persona_id !== pid ? `<span class="tag" title="Asignado ahora a otra persona">⚠ ${esc(nomPersona(persona(a.persona_id)))}</span>` : ''}${elegir}</div>`;
    }).join('') || `<div class="muted small" style="padding:10px">${devol() ? 'Este usuario no tiene equipos asignados.' : 'Este usuario no tiene equipos asignados: añade los que se le entregan con el desplegable.'}</div>`;
    cuenta();
    const libres = (D.t.activos || []).filter(a => !ids.includes(a.id) && (devol() ? true : a.estado === 'Disponible')).sort((a, b) => a.nombre.localeCompare(b.nombre));
    $('#h-add', m.body).innerHTML = `<option value="">＋ Añadir ${devol() ? 'otro equipo que devuelve' : 'equipo disponible'}…</option>` + libres.map(a => `<option value="${a.id}">${cat(a.categoria_id).icono || ''} ${esc(a.nombre)}${a.serial ? ' · S/N ' + esc(a.serial) : ''}</option>`).join('');
  };
  $('#h-p', m.body).onchange = () => { if (!o.activos?.length) { marcados.clear(); tocado = false; } docTocado = false; pintarDoc(); pintarEquipos(); };
  $('#h-add', m.body).onchange = (e) => { const i = +e.target.value; if (i) { extra.add(i); marcados.add(i); pintarEquipos(); } };
  on(m.body, '[data-eq]', 'change', (e, c) => { tocado = true; c.checked ? marcados.add(+c.dataset.eq) : marcados.delete(+c.dataset.eq); if (devol()) pintarEquipos(); else cuenta(); });
  on(m.body, '[data-ve]', 'click', (e, c) => { const id = +c.closest('[data-v]').dataset.v; v(id).e = c.dataset.ve; pintarEquipos(); m.body.querySelector(`[data-vn="${id}"]`)?.focus(); });
  m.body.addEventListener('input', (e) => { const id = e.target.dataset?.vn; if (id) v(+id).n = e.target.value; });

  const construir = async () => {
    const p = persona(pidSel());
    const logo = await comoDataURL(D.cfg.empresa_logo);
    const ids = idsVisibles();
    const filas = devol()
      ? ids.map(i => ({ a: activo(i), devuelve: marcados.has(i), ...(marcados.has(i) ? v(i) : {}) }))
      : [...marcados].map(activo).filter(Boolean).map(a => ({ a }));
    return hojaHTML({
      tipo, documento: $('#h-doc', m.body).value, p, filas, tecnico: $('#h-t', m.body).value, obs: $('#h-obs', m.body).value,
      cond: $('#h-cond', m.body).value, firmaU: pads[0].png(), firmaT: pads[1].png(), logo,
    });
  };
  $('#h-prev', m.body).onclick = async () => imprimir(await construir());
  $('#h-ok', m.body).onclick = async (ev) => {
    const pid = pidSel();
    if (!pid) return toast('Elige el usuario', 'error');
    if (!marcados.size) return toast(devol() ? 'Marca al menos un equipo que devuelve' : 'Marca al menos un equipo', 'error');
    const sinNota = devol() && [...marcados].find(i => v(i).e !== 'bien' && !v(i).n.trim());
    if (sinNota) { toast(`Cuenta qué le pasa a «${activo(sinNota).nombre}»`, 'error'); m.body.querySelector(`[data-vn="${sinNota}"]`)?.focus(); return; }
    if (pads[0].vacio()) return toast('Falta la firma del usuario', 'error');
    if (pads[1].vacio() && !await confirmar('Falta la firma del técnico. ¿Guardar igualmente?')) return;
    ev.target.disabled = true;
    try {
      const ids = [...marcados];
      if ($('#h-asig', m.body).checked) {
        if (!devol()) {
          const destinos = ids.filter(i => activo(i).persona_id !== pid).map(i => ({ activo_id: i, persona_id: pid, estado: null }));
          if (destinos.length) await inv('asignar', { destinos, nota: 'hoja de entrega firmada' });
        } else {
          // uno a uno, para que la nota de cada equipo quede en su historial
          const rep = $('#h-rep', m.body).checked;
          for (const i of ids) {
            const a = activo(i), x = v(i);
            const mio = a.persona_id === pid, libre = !a.persona_id && a.estado === 'Disponible';
            if (!mio && !(libre && rep && x.e === 'danos')) continue;
            const estado = rep && x.e === 'danos' ? 'Reparación' : 'Disponible';
            const nota = ['hoja de devolución firmada', x.e !== 'bien' ? `${VUELTA[x.e].l}: ${x.n.trim()}` : x.n.trim()].filter(Boolean).join(' · ');
            await inv('asignar', { destinos: [{ activo_id: i, persona_id: null, estado }], nota });
          }
        }
      }
      const html = await construir();
      // la hoja queda también en los equipos que no devuelve (constan como pendientes)
      await inv('guardar_hoja', { personaId: pid, tipo, documento: $('#h-doc', m.body).value, activos: devol() ? idsVisibles() : ids, html });
      toast('Hoja firmada y guardada en las fichas del usuario y de los equipos');
      await acc.refrescar();
      o.alGuardar?.();
      m.cerrar();
      modal({
        titulo: 'Hoja guardada', ancho: 460, cuerpo: '<p style="margin:0">La hoja firmada está en <b>Documentos</b> del usuario y de cada equipo. ¿Quieres imprimirla o guardarla como PDF ahora?</p>',
        botones: [{ t: 'No, gracias' }, { t: '🖨️ Imprimir / PDF', cls: 'pri', fn: () => { imprimir(html); } }],
      });
    } catch (e) { toast(e.message, 'error'); ev.target.disabled = false; }
  };
  pintarTipo();
  pintarDoc();
  pintarEquipos();
  return m;
}

/** filas: [{ a: activo, devuelve?: bool, e?: 'bien'|'danos'|'falta', n?: nota }] */
export function hojaHTML({ tipo, documento, p, filas, tecnico, obs, cond, firmaU, firmaT, logo, prestamo }) {
  const empresa = esc(D.cfg.empresa_nombre || '');
  const dev = tipo === 'devolucion', pre = tipo === 'prestamo';
  const color = dev ? '#6a4ce2' : pre ? '#0b8f86' : '#2f5bd3';
  const tit = (dev ? 'Hoja de devolución de material' : pre ? 'Hoja de préstamo de material' : 'Hoja de entrega de material') + (!dev && /anexo/i.test(documento || '') ? ' (anexo)' : '');
  const hoyTxt = fecha(D.hoy);
  const devueltos = filas.filter(f => f.devuelve).length;
  const celdaVuelta = (f) => {
    if (!f.devuelve) return '<td class="est"><span class="no">No lo devuelve</span></td>';
    const s = VUELTA[f.e || 'bien'];
    return `<td class="est"><span class="ve" style="color:${s.c};border-color:${s.c}55;background:${s.c}12">${s.i} ${s.l}</span>${f.n ? `<div class="nota">${esc(f.n)}</div>` : ''}</td>`;
  };
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(documento || tit)} - ${esc(nomPersona(p))} - ${hoyTxt}</title><style>
  @page{size:A4;margin:14mm}
  .hoja{font-family:"Segoe UI",Arial,sans-serif;color:#1b1f2a;font-size:10.5pt;max-width:180mm;margin:0 auto}
  .hoja .cab{display:flex;align-items:center;gap:14px;border-bottom:3px solid ${color};padding-bottom:10px;margin-bottom:14px}
  .hoja .cab img{max-height:16mm;max-width:45mm}
  .hoja h1{font-size:17pt;margin:0;color:${color}}
  .hoja .meta{margin-left:auto;text-align:right;font-size:9.5pt;color:#555}
  .hoja h2{font-size:11pt;margin:16px 0 6px;color:${color};text-transform:uppercase;letter-spacing:.05em}
  .hoja h2 small{text-transform:none;letter-spacing:0;color:#777;font-weight:400}
  .hoja table{width:100%;border-collapse:collapse}
  .hoja .usr td{padding:3px 10px 3px 0}
  .hoja .usr td:first-child{color:#666;width:30mm}
  .hoja .eq th{background:#eef2fc;text-align:left;font-size:9pt;padding:6px;border-bottom:1px solid #c9d3ee}
  .hoja .eq td{padding:6px;border-bottom:1px solid #e3e6ee;font-size:10pt;vertical-align:top}
  .hoja .eq tr.tach td:not(.est){text-decoration:line-through;color:#9aa0ad}
  .hoja .eq tr.tach td b{color:#9aa0ad}
  .hoja .ve{display:inline-block;border:1px solid;border-radius:10px;padding:1px 8px;font-size:8.5pt;font-weight:600;white-space:nowrap}
  .hoja .no{display:inline-block;border:1px dashed #9aa0ad;border-radius:10px;padding:1px 8px;font-size:8.5pt;color:#6b7280;white-space:nowrap}
  .hoja .nota{font-size:8.5pt;color:#444;margin-top:3px}
  .hoja .cond{font-size:9pt;color:#444;line-height:1.45;text-align:justify}
  .hoja .firmas{display:flex;gap:16mm;margin-top:18px}
  .hoja .firmas>div{flex:1;font-size:9.5pt;text-align:center}
  .hoja .firmas .lin{border-top:1px solid #888;padding-top:4px;margin-top:1mm}
  .hoja .firmas img{height:26mm;display:block;margin:0 auto}
  .hoja .firmas .sin{height:26mm}
  .hoja .pie{margin-top:18px;font-size:8pt;color:#999;text-align:center}
  </style></head><body><div class="hoja">
  <div class="cab">${logo ? `<img src="${logo}">` : ''}<div><h1>${tit}</h1><div>${empresa} · Departamento de IT</div></div><div class="meta">Fecha: <b>${hoyTxt}</b><br>Técnico: ${esc(tecnico)}${documento ? `<br>${esc(documento)}` : ''}</div></div>
  <h2>Usuario/a</h2>
  <table class="usr"><tr><td>Nombre</td><td><b>${esc(nomPersona(p))}</b></td></tr>
  ${p?.usuario ? `<tr><td>Usuario</td><td>${esc(p.usuario)}</td></tr>` : ''}${p?.departamento ? `<tr><td>Departamento</td><td>${esc(p.departamento)}</td></tr>` : ''}${p?.cargo ? `<tr><td>Cargo</td><td>${esc(p.cargo)}</td></tr>` : ''}${p?.email ? `<tr><td>Correo</td><td>${esc(p.email)}</td></tr>` : ''}</table>
  ${pre ? `<h2>Préstamo</h2><table class="usr"><tr><td>Desde</td><td><b>${fecha(prestamo.desde)}</b></td></tr><tr><td>Devolución</td><td><b>${fecha(prestamo.hasta)}</b> <span style="color:#666">(${diasEntre(prestamo.desde, prestamo.hasta) + 1} días)</span></td></tr>${prestamo.motivo ? `<tr><td>Motivo</td><td>${esc(prestamo.motivo)}</td></tr>` : ''}</table>` : ''}
  <h2>Material que ${dev ? 'devuelve' : pre ? 'se lleva prestado' : 'recibe'}${dev && devueltos < filas.length ? ` <small>· devuelve ${devueltos} de ${filas.length}; los tachados quedan pendientes</small>` : ''}</h2>
  <table class="eq"><thead><tr><th>Código</th><th>Tipo</th><th>Equipo</th><th>Nº de serie</th>${dev ? '<th>Cómo vuelve</th>' : ''}</tr></thead><tbody>
  ${filas.map(f => { const a = f.a; return `<tr class="${dev && !f.devuelve ? 'tach' : ''}"><td>${esc(a.codigo || '')}</td><td>${esc(cat(a.categoria_id).nombre)}</td><td><b>${esc(a.nombre)}</b><br><span style="color:#666">${esc([a.marca, a.modelo].filter(Boolean).join(' '))}</span>${simsDeActivo(a.id).map(s => `<br><span style="color:#666">Línea ${esc(telefono(s.numero))}</span>`).join('')}</td><td>${esc(a.serial || '—')}</td>${dev ? celdaVuelta(f) : ''}</tr>`; }).join('')}
  </tbody></table>
  ${obs ? `<h2>${dev ? 'Nota' : 'Observaciones'}</h2><div style="white-space:pre-wrap">${esc(obs)}</div>` : ''}
  ${cond ? `<h2>Condiciones</h2><div class="cond">${esc(cond)}</div>` : ''}
  <div class="firmas"><div>${firmaU ? `<img src="${firmaU}">` : '<div class="sin"></div>'}<div class="lin">Firma del usuario/a<br><b>${esc(nomPersona(p))}</b></div></div>
  <div>${firmaT ? `<img src="${firmaT}">` : '<div class="sin"></div>'}<div class="lin">Firma del técnico de IT<br><b>${esc(tecnico)}</b></div></div></div>
  <div class="pie">Documento generado con Inventario · ${hoyTxt}</div>
  </div></body></html>`;
}

const COND_PRESTAMO = 'El equipo se presta de forma temporal y para uso profesional. El usuario/a se compromete a cuidarlo y a devolverlo en buen estado, con todos sus accesorios, en la fecha indicada. Cualquier incidencia, pérdida o daño se comunicará al departamento de IT.';

/** Hoja de préstamo: la firma quien se lleva el equipo prestado. Se guarda en el préstamo, el usuario y el equipo. */
export function hojaPrestamo(prestamoId, { alGuardar } = {}) {
  const pr = D.ix.prestamos?.get(prestamoId);
  if (!pr) return toast('El préstamo ya no existe', 'error');
  const a = activo(pr.activo_id), p = persona(pr.persona_id);
  const docs = opciones('documento');
  const propuesto = docs.find(d => /pr[ée]stamo/i.test(d)) || 'Documento - Préstamo de equipos';
  const m = modal({ titulo: '✍️ Hoja de préstamo de material', ancho: 900 });
  m.body.innerHTML = `
    <div class="lista" style="margin-bottom:12px">
      <div class="item">${miniatura(a)}<div class="grow"><b>${esc(a?.nombre || 'Equipo borrado')}</b> <span class="small muted mono">${esc(a?.codigo || '')}</span><div class="small muted">${a ? cat(a.categoria_id).nombre : ''} ${a?.serial ? '· S/N ' + esc(a.serial) : ''}</div></div>
      <div class="small" style="text-align:right">👤 <b>${esc(nomPersona(p))}</b><div class="muted">${fecha(pr.desde)} → ${fecha(pr.hasta)}</div></div></div></div>
    <div class="row wrap" style="margin-bottom:10px;align-items:flex-end">
      <label class="f" style="width:300px"><span>Tipo de documento</span><select id="hp-doc">${[...new Set([propuesto, ...docs])].map(d => `<option ${d === propuesto ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
      <label class="f" style="width:200px"><span>Técnico de IT</span><input type="text" id="hp-t" value="${esc(D.op.nombre)}"></label></div>
    <div class="form" style="margin:8px 0 12px">
      <label class="f c2"><span>Observaciones (estado del equipo, accesorios que lleva…)</span><textarea id="hp-obs" placeholder="Ej.: con cargador y funda. Pequeño arañazo en la tapa."></textarea></label>
      <label class="f c2"><span>Condiciones (se imprimen en la hoja)</span><textarea id="hp-cond">${esc(D.cfg.condiciones_prestamo || COND_PRESTAMO)}</textarea></label>
    </div>
    <div class="firmas">
      <div class="firma"><div class="fh">Firma del usuario/a<button class="btn sm right" data-limpiar="0">Borrar</button></div><canvas></canvas></div>
      <div class="firma"><div class="fh">Firma del técnico de IT<button class="btn sm right" data-limpiar="1">Borrar</button></div><canvas></canvas></div>
    </div>
    <div class="row" style="margin-top:14px"><button class="btn" id="hp-prev">👁 Vista previa / imprimir sin guardar</button>
      <button class="btn pri right" id="hp-ok">✔️ Firmar y guardar</button></div>`;
  const pads = $$('canvas', m.body).map(pad);
  on(m.body, '[data-limpiar]', 'click', (e, b) => pads[+b.dataset.limpiar].limpiar());
  const g = (s) => $(s, m.body).value;
  const construir = async () => hojaHTML({
    tipo: 'prestamo', documento: g('#hp-doc'), p, filas: a ? [{ a }] : [], tecnico: g('#hp-t'), obs: g('#hp-obs'), cond: g('#hp-cond'),
    firmaU: pads[0].png(), firmaT: pads[1].png(), logo: await comoDataURL(D.cfg.empresa_logo), prestamo: pr,
  });
  $('#hp-prev', m.body).onclick = async () => imprimir(await construir());
  $('#hp-ok', m.body).onclick = async (ev) => {
    if (pads[0].vacio()) return toast('Falta la firma del usuario', 'error');
    if (pads[1].vacio() && !await confirmar('Falta la firma del técnico. ¿Guardar igualmente?')) return;
    ev.target.disabled = true;
    try {
      const html = await construir();
      await inv('guardar_hoja', { personaId: pr.persona_id, tipo: 'prestamo', prestamoId, documento: g('#hp-doc'), activos: a ? [a.id] : [], html });
      toast('Hoja de préstamo firmada y guardada');
      await acc.refrescar();
      alGuardar?.();
      m.cerrar();
      modal({
        titulo: 'Hoja guardada', ancho: 460, cuerpo: '<p style="margin:0">La hoja firmada está en <b>Préstamos</b> y en los documentos del usuario y del equipo. ¿Quieres imprimirla o guardarla como PDF ahora?</p>',
        botones: [{ t: 'No, gracias' }, { t: '🖨️ Imprimir / PDF', cls: 'pri', fn: () => { imprimir(html); } }],
      });
    } catch (e) { toast(e.message, 'error'); ev.target.disabled = false; }
  };
  return m;
}
