// Hoja de entrega / devolución de material, firmada con el dedo, ratón o lápiz.
import { D, acc, inv, $, $$, esc, on, toast, modal, persona, activo, nomPersona, cat, opcionesPersonas, comoDataURL, imprimir, fecha, badgeEstado, miniatura, confirmar, simsDeActivo, telefono } from './core.js';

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

/**
 * opciones: { persona_id, activos: [ids], tipo: 'entrega'|'devolucion', alGuardar }
 */
export function hojaEntrega(o = {}) {
  let tipo = o.tipo || 'entrega';
  const marcados = new Set(o.activos || []);
  let extra = new Set(o.activos || []);
  let tocado = false; // la persona ya ha marcado/desmarcado a mano
  const m = modal({ titulo: '✍️ Hoja de entrega de material', ancho: 1000 });
  m.body.innerHTML = `
    <div class="row wrap" style="margin-bottom:12px">
      <div class="chips" style="margin:0"><span class="chip" data-tipo="entrega">📦 Entrega</span><span class="chip" data-tipo="devolucion">↩️ Devolución</span></div>
      <label class="f" style="width:300px"><span>Usuario</span><select id="h-p">${opcionesPersonas(o.persona_id, { vacia: '— Elige usuario —' })}</select></label>
      <label class="f" style="width:240px"><span>Técnico de IT que entrega</span><input type="text" id="h-t" value="${esc(D.op.nombre)}"></label>
    </div>
    <div class="row"><h3>Equipos</h3><span class="small muted" id="h-cuenta"></span>
      <select id="h-add" class="right" style="width:340px"></select></div>
    <div class="lista" id="h-eq" style="margin:8px 0 6px;max-height:230px;overflow:auto"></div>
    <label class="check small" style="margin-bottom:12px"><input type="checkbox" id="h-asig" checked> <span id="h-asig-t"></span></label>
    <div class="form" style="margin-bottom:12px">
      <label class="f c2"><span>Observaciones (estado del material, accesorios incluidos…)</span><textarea id="h-obs" placeholder="Ej.: incluye cargador y funda. Pequeño arañazo en la tapa."></textarea></label>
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

  const pintarTipo = () => {
    $$('[data-tipo]', m.body).forEach(c => { const sel = c.dataset.tipo === tipo; c.classList.toggle('on', sel); c.style.background = sel ? (tipo === 'entrega' ? '#257de0' : '#6a4ce2') : ''; });
    m.el.querySelector('.mh h2').textContent = tipo === 'entrega' ? '✍️ Hoja de entrega de material' : '✍️ Hoja de devolución de material';
    $('#h-asig-t', m.body).textContent = tipo === 'entrega' ? 'Asignar a este usuario los equipos marcados que todavía no tiene' : 'Dejar como «Disponible» los equipos devueltos (se quitan del usuario)';
  };
  on(m.body, '[data-tipo]', 'click', (e, c) => { tipo = c.dataset.tipo; pintarTipo(); pintarEquipos(); });

  const pintarEquipos = () => {
    const pid = +$('#h-p', m.body).value || null;
    const suyos = (D.t.activos || []).filter(a => pid && a.persona_id === pid).map(a => a.id);
    if (!o.activos?.length && !tocado) suyos.forEach(i => marcados.add(i));
    const ids = [...new Set([...suyos, ...extra])];
    $('#h-eq', m.body).innerHTML = ids.map(i => {
      const a = activo(i); if (!a) return '';
      return `<label class="item click"><input type="checkbox" data-eq="${a.id}" ${marcados.has(a.id) ? 'checked' : ''} style="width:16px;height:16px">${miniatura(a)}<div class="grow"><b>${esc(a.nombre)}</b> <span class="small muted mono">${esc(a.codigo || '')}</span><div class="small muted">${cat(a.categoria_id).nombre} · ${esc([a.marca, a.modelo].filter(Boolean).join(' '))} ${a.serial ? '· S/N ' + esc(a.serial) : ''}</div></div>${badgeEstado(a.estado)}${a.persona_id && a.persona_id !== pid ? `<span class="tag" title="Asignado ahora a otra persona">⚠ ${esc(nomPersona(persona(a.persona_id)))}</span>` : ''}</label>`;
    }).join('') || '<div class="muted small" style="padding:10px">Este usuario no tiene equipos asignados: añade los que se le entregan con el desplegable.</div>';
    $('#h-cuenta', m.body).textContent = `${marcados.size} marcados`;
    const libres = (D.t.activos || []).filter(a => !ids.includes(a.id) && a.estado === 'Disponible').sort((a, b) => a.nombre.localeCompare(b.nombre));
    $('#h-add', m.body).innerHTML = `<option value="">＋ Añadir equipo disponible…</option>` + libres.map(a => `<option value="${a.id}">${cat(a.categoria_id).icono || ''} ${esc(a.nombre)}${a.serial ? ' · S/N ' + esc(a.serial) : ''}</option>`).join('');
  };
  $('#h-p', m.body).onchange = () => { if (!o.activos?.length) { marcados.clear(); tocado = false; } pintarEquipos(); };
  $('#h-add', m.body).onchange = (e) => { const i = +e.target.value; if (i) { extra.add(i); marcados.add(i); pintarEquipos(); } };
  on(m.body, '[data-eq]', 'change', (e, c) => { tocado = true; c.checked ? marcados.add(+c.dataset.eq) : marcados.delete(+c.dataset.eq); $('#h-cuenta', m.body).textContent = `${marcados.size} marcados`; });

  const construir = async () => {
    const p = persona(+$('#h-p', m.body).value);
    const logo = await comoDataURL(D.cfg.empresa_logo);
    return hojaHTML({
      tipo, p, activos: [...marcados].map(activo).filter(Boolean), tecnico: $('#h-t', m.body).value, obs: $('#h-obs', m.body).value,
      cond: $('#h-cond', m.body).value, firmaU: pads[0].png(), firmaT: pads[1].png(), logo,
    });
  };
  $('#h-prev', m.body).onclick = async () => imprimir(await construir());
  $('#h-ok', m.body).onclick = async (ev) => {
    const pid = +$('#h-p', m.body).value;
    if (!pid) return toast('Elige el usuario', 'error');
    if (!marcados.size) return toast('Marca al menos un equipo', 'error');
    if (pads[0].vacio()) return toast('Falta la firma del usuario', 'error');
    if (pads[1].vacio() && !await confirmar('Falta la firma del técnico. ¿Guardar igualmente?')) return;
    ev.target.disabled = true;
    try {
      const ids = [...marcados];
      if ($('#h-asig', m.body).checked) {
        const destinos = tipo === 'entrega'
          ? ids.filter(i => activo(i).persona_id !== pid).map(i => ({ activo_id: i, persona_id: pid, estado: null }))
          : ids.filter(i => activo(i).persona_id === pid).map(i => ({ activo_id: i, persona_id: null, estado: 'Disponible' }));
        if (destinos.length) await inv('asignar', { destinos, nota: tipo === 'entrega' ? 'hoja de entrega firmada' : 'hoja de devolución firmada' });
      }
      const html = await construir();
      await inv('guardar_hoja', { personaId: pid, tipo, activos: ids, html });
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
  pintarEquipos();
  return m;
}

export function hojaHTML({ tipo, p, activos, tecnico, obs, cond, firmaU, firmaT, logo }) {
  const empresa = esc(D.cfg.empresa_nombre || '');
  const tit = tipo === 'devolucion' ? 'Hoja de devolución de material' : 'Hoja de entrega de material';
  const hoyTxt = fecha(D.hoy);
  const verbo = tipo === 'devolucion' ? 'devuelve' : 'recibe';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${tit} - ${esc(nomPersona(p))} - ${hoyTxt}</title><style>
  @page{size:A4;margin:14mm}
  .hoja{font-family:"Segoe UI",Arial,sans-serif;color:#1b1f2a;font-size:10.5pt;max-width:180mm;margin:0 auto}
  .hoja .cab{display:flex;align-items:center;gap:14px;border-bottom:3px solid #2f5bd3;padding-bottom:10px;margin-bottom:14px}
  .hoja .cab img{max-height:16mm;max-width:45mm}
  .hoja h1{font-size:17pt;margin:0;color:#2f5bd3}
  .hoja .meta{margin-left:auto;text-align:right;font-size:9.5pt;color:#555}
  .hoja h2{font-size:11pt;margin:16px 0 6px;color:#2f5bd3;text-transform:uppercase;letter-spacing:.05em}
  .hoja table{width:100%;border-collapse:collapse}
  .hoja .usr td{padding:3px 10px 3px 0}
  .hoja .usr td:first-child{color:#666;width:30mm}
  .hoja .eq th{background:#eef2fc;text-align:left;font-size:9pt;padding:6px;border-bottom:1px solid #c9d3ee}
  .hoja .eq td{padding:6px;border-bottom:1px solid #e3e6ee;font-size:10pt}
  .hoja .cond{font-size:9pt;color:#444;line-height:1.45;text-align:justify}
  .hoja .firmas{display:flex;gap:16mm;margin-top:18px}
  .hoja .firmas>div{flex:1;font-size:9.5pt;text-align:center}
  .hoja .firmas .lin{border-top:1px solid #888;padding-top:4px;margin-top:1mm}
  .hoja .firmas img{height:26mm;display:block;margin:0 auto}
  .hoja .firmas .sin{height:26mm}
  .hoja .pie{margin-top:18px;font-size:8pt;color:#999;text-align:center}
  </style></head><body><div class="hoja">
  <div class="cab">${logo ? `<img src="${logo}">` : ''}<div><h1>${tit}</h1><div>${empresa} · Departamento de IT</div></div><div class="meta">Fecha: <b>${hoyTxt}</b><br>Técnico: ${esc(tecnico)}</div></div>
  <h2>Usuario/a</h2>
  <table class="usr"><tr><td>Nombre</td><td><b>${esc(nomPersona(p))}</b></td></tr>
  ${p?.usuario ? `<tr><td>Usuario</td><td>${esc(p.usuario)}</td></tr>` : ''}${p?.departamento ? `<tr><td>Departamento</td><td>${esc(p.departamento)}</td></tr>` : ''}${p?.cargo ? `<tr><td>Cargo</td><td>${esc(p.cargo)}</td></tr>` : ''}${p?.email ? `<tr><td>Correo</td><td>${esc(p.email)}</td></tr>` : ''}</table>
  <h2>Material que ${verbo}</h2>
  <table class="eq"><thead><tr><th>Código</th><th>Tipo</th><th>Equipo</th><th>Nº de serie</th></tr></thead><tbody>
  ${activos.map(a => `<tr><td>${esc(a.codigo || '')}</td><td>${esc(cat(a.categoria_id).nombre)}</td><td><b>${esc(a.nombre)}</b><br><span style="color:#666">${esc([a.marca, a.modelo].filter(Boolean).join(' '))}</span>${simsDeActivo(a.id).map(s => `<br><span style="color:#666">Línea ${esc(telefono(s.numero))}</span>`).join('')}</td><td>${esc(a.serial || '—')}</td></tr>`).join('')}
  </tbody></table>
  ${obs ? `<h2>Observaciones</h2><div style="white-space:pre-wrap">${esc(obs)}</div>` : ''}
  ${cond ? `<h2>Condiciones</h2><div class="cond">${esc(cond)}</div>` : ''}
  <div class="firmas"><div>${firmaU ? `<img src="${firmaU}">` : '<div class="sin"></div>'}<div class="lin">Firma del usuario/a<br><b>${esc(nomPersona(p))}</b></div></div>
  <div>${firmaT ? `<img src="${firmaT}">` : '<div class="sin"></div>'}<div class="lin">Firma del técnico de IT<br><b>${esc(tecnico)}</b></div></div></div>
  <div class="pie">Documento generado con Inventario · ${hoyTxt}</div>
  </div></body></html>`;
}
