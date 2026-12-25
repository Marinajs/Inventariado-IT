// Facturas de compra: son documentos del proveedor; cada activo puede ir ligado a la suya.
import { D, acc, inv, $, $$, esc, on, toast, modal, fecha, norm, proveedor, cat, miniatura, nomPersona, persona } from './core.js';
import { adjuntosDe } from './comunes.js';

export const esFactura = (a) => /factura/i.test(a?.tipo || '');
export const factura = (id) => (id ? D.ix.adjuntos?.get(+id) : null) || null;
/** Equipos ligados a una factura. */
export const equiposDeFactura = (fid) => (D.t.activos || []).filter(a => a.factura_id === fid);

const fechaDoc = (a) => fecha((a.fecha || '').slice(0, 10));

/** <option> de los documentos del proveedor: primero los de tipo Factura. */
export function opcionesFacturas(provId, sel) {
  const docs = provId ? adjuntosDe('proveedor', +provId) : [];
  const fs = docs.filter(esFactura), otros = docs.filter(a => !esFactura(a));
  const op = (a) => { const n = equiposDeFactura(a.id).length; return `<option value="${a.id}" ${a.id === +sel ? 'selected' : ''}>${esc(a.nombre)} · ${fechaDoc(a)}${n ? ` · ${n} equipo${n === 1 ? '' : 's'}` : ''}</option>`; };
  return `<option value="">${!provId ? '— Elige antes el proveedor —' : docs.length ? '— Sin factura —' : '— El proveedor no tiene documentos —'}</option>`
    + (fs.length ? `<optgroup label="Facturas">${fs.map(op).join('')}</optgroup>` : '')
    + (otros.length ? `<optgroup label="Otros documentos">${otros.map(op).join('')}</optgroup>` : '');
}

/** Enlace a la factura de un activo (abre el documento). */
export function enlaceFactura(a) {
  const f = factura(a.factura_id);
  return f ? `<a data-factura="${f.id}" title="Abrir la factura">🧾 ${esc(f.nombre)}</a>` : '';
}
export function abrirFactura(id) { inv('abrir_adjunto', { id: +id }).catch(x => toast(x.message, 'error')); }

/** Varios activos seleccionados → elegir proveedor y factura y ligarlos (o quitársela). */
export function dialogoFactura(ids, hecho) {
  const provs = (D.t.proveedores || []).slice().sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
  const ps = new Set(ids.map(i => D.ix.activos.get(i)?.proveedor_id).filter(Boolean));
  const ini = ps.size === 1 ? [...ps][0] : '';
  const m = modal({
    titulo: `🧾 Factura de ${ids.length} equipo${ids.length === 1 ? '' : 's'}`, ancho: 560,
    cuerpo: `<div class="form"><label class="f c4"><span>Proveedor</span><select id="df-p"><option value="">— Elige —</option>${provs.map(p => `<option value="${p.id}" ${p.id === ini ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select></label>
      <label class="f c4"><span>Factura</span><select id="df-f"></select></label></div>
      <p class="small muted">La factura se adjunta en el proveedor (Gestión financiera → Proveedores → Documentos, con el tipo de factura). Los equipos pasan a tener ese proveedor.</p>`,
    botones: [{ t: 'Cancelar' }, { t: 'Quitar la factura', fn: () => ligar(null) }, { t: 'Ligar a esta factura', cls: 'pri', fn: () => { const f = +$('#df-f', m.body).value; if (!f) { toast('Elige la factura', 'error'); return false; } return ligar(f); } }],
  });
  const selP = $('#df-p', m.body), selF = $('#df-f', m.body);
  const pintar = () => { selF.innerHTML = opcionesFacturas(selP.value); };
  selP.onchange = pintar; pintar();
  async function ligar(fid) {
    try {
      const n = await inv('ligar_factura', { facturaId: fid, activos: ids });
      toast(fid ? `${n} equipo${n === 1 ? '' : 's'} ligado${n === 1 ? '' : 's'} a la factura` : 'Factura quitada');
      await acc.refrescar(); hecho?.();
    } catch (e) { toast(e.message, 'error'); return false; }
  }
}

/** Desde el proveedor: marcar qué equipos van con una factura (p. ej. los 60 de una compra). */
export function dialogoEquiposFactura(fid) {
  const f = factura(fid); if (!f) return;
  const prov = proveedor(f.entidad_id);
  const ya = new Set(equiposDeFactura(fid).map(a => a.id));
  const marcados = new Set(ya);
  // primero los ligados, luego los del proveedor sin factura, luego el resto
  const peso = (a) => (ya.has(a.id) ? 0 : a.proveedor_id === f.entidad_id && !a.factura_id ? 1 : a.factura_id ? 3 : 2);
  const todos = (D.t.activos || []).filter(a => !['Punto limpio'].includes(a.estado) || ya.has(a.id))
    .sort((x, y) => peso(x) - peso(y) || (x.codigo || '').localeCompare(y.codigo || '', 'es', { numeric: true }));
  let q = '';
  const m = modal({
    titulo: `🧾 Equipos de la factura «${esc(f.nombre)}»`, ancho: 820,
    cuerpo: `<p class="muted" style="margin-top:0">Marca los equipos que se compraron con esta factura de <b>${esc(prov?.nombre || '')}</b>. Los marcados pasan a tener este proveedor; si alguno tenía otra factura, se cambia por esta.</p>
      <div class="row" style="margin-bottom:8px"><input type="search" id="ef-q" placeholder="Filtrar por nombre, código, S/N, modelo…" class="grow"><button class="btn sm" id="ef-todos">Marcar los visibles</button><button class="btn sm" id="ef-ninguno">Desmarcar los visibles</button></div>
      <div class="small muted" id="ef-n" style="margin-bottom:6px"></div>
      <div class="lista" id="ef-l" style="max-height:52vh;overflow:auto"></div>`,
    botones: [{ t: 'Cancelar' }, { t: 'Guardar', cls: 'pri', fn: guardar }],
  });
  const visibles = () => todos.filter(a => !q || norm([a.nombre, a.codigo, a.serial, a.marca, a.modelo, cat(a.categoria_id).nombre].join(' ')).includes(q));
  const pintar = () => {
    const vs = visibles();
    $('#ef-l', m.body).innerHTML = vs.map(a => {
      const otra = a.factura_id && a.factura_id !== fid ? factura(a.factura_id) : null;
      return `<label class="item click" style="gap:10px"><input type="checkbox" data-ef="${a.id}" ${marcados.has(a.id) ? 'checked' : ''}>${miniatura(a)}<div class="grow"><b>${esc(a.nombre)}</b> <span class="mono small muted">${esc(a.codigo || '')}</span><div class="small muted">${esc([a.marca, a.modelo].filter(Boolean).join(' '))}${a.serial ? ` · S/N ${esc(a.serial)}` : ''}${a.persona_id ? ` · ${esc(nomPersona(persona(a.persona_id)))}` : ''}</div></div>${otra ? `<span class="tag" title="Ahora tiene otra factura">🧾 ${esc(otra.nombre)}</span>` : a.proveedor_id && a.proveedor_id !== f.entidad_id ? `<span class="tag">${esc(proveedor(a.proveedor_id)?.nombre || '')}</span>` : ''}</label>`;
    }).join('') || '<div class="vacio" style="padding:20px">Ningún equipo coincide</div>';
    $('#ef-n', m.body).textContent = `${marcados.size} equipo${marcados.size === 1 ? '' : 's'} marcado${marcados.size === 1 ? '' : 's'}`;
  };
  on(m.body, '[data-ef]', 'change', (e, c) => { c.checked ? marcados.add(+c.dataset.ef) : marcados.delete(+c.dataset.ef); $('#ef-n', m.body).textContent = `${marcados.size} equipo${marcados.size === 1 ? '' : 's'} marcado${marcados.size === 1 ? '' : 's'}`; });
  $('#ef-q', m.body).oninput = (e) => { q = norm(e.target.value.trim()); pintar(); };
  $('#ef-todos', m.body).onclick = () => { visibles().forEach(a => marcados.add(a.id)); pintar(); };
  $('#ef-ninguno', m.body).onclick = () => { visibles().forEach(a => marcados.delete(a.id)); pintar(); };
  pintar();
  async function guardar() {
    const poner = [...marcados].filter(i => !ya.has(i)), quitar = [...ya].filter(i => !marcados.has(i));
    try {
      if (poner.length) await inv('ligar_factura', { facturaId: fid, activos: poner });
      if (quitar.length) await inv('ligar_factura', { facturaId: null, activos: quitar });
      toast(`Factura con ${marcados.size} equipo${marcados.size === 1 ? '' : 's'}`);
      await acc.refrescar();
    } catch (e) { toast(e.message, 'error'); return false; }
  }
}
acc.dialogoEquiposFactura = dialogoEquiposFactura;

// ---------- otros documentos del proveedor (garantía, contrato…) ligados a varios equipos ----------

/** Ids de los equipos de un documento que no es factura. */
export const idsDoc = (d) => { try { return (JSON.parse(d?.equipos || '[]') || []).filter(i => D.ix.activos?.has(i)); } catch { return []; } };
/** Equipos ligados a cualquier documento del proveedor. */
export const equiposDeDoc = (d) => esFactura(d) ? equiposDeFactura(d.id) : idsDoc(d).map(i => D.ix.activos.get(i));
/** Documentos del proveedor (no facturas) en los que está un equipo. */
export const docsDeActivo = (aid) => (D.t.adjuntos || []).filter(d => d.entidad === 'proveedor' && !esFactura(d) && idsDoc(d).includes(aid));

/** «🔗 Equipos…» de un documento: la factura sigue con lo suyo; el resto se liga sin tocar proveedor ni factura. */
export function dialogoEquiposDoc(id) {
  const d = factura(id); if (!d) return;
  if (esFactura(d)) return dialogoEquiposFactura(id);
  const prov = proveedor(d.entidad_id);
  const ya = new Set(idsDoc(d));
  const marcados = new Set(ya);
  const peso = (a) => (ya.has(a.id) ? 0 : a.proveedor_id === d.entidad_id ? 1 : 2);
  const todos = (D.t.activos || []).filter(a => a.estado !== 'Punto limpio' || ya.has(a.id))
    .sort((x, y) => peso(x) - peso(y) || (x.codigo || '').localeCompare(y.codigo || '', 'es', { numeric: true }));
  let q = '';
  const m = modal({
    titulo: `🔗 Equipos de «${esc(d.nombre)}»`, ancho: 820,
    cuerpo: `<p class="muted" style="margin-top:0">Marca los equipos a los que corresponde este documento (${esc(d.tipo || 'documento')}) de <b>${esc(prov?.nombre || '')}</b>. Saldrá en la ficha de cada uno.</p>
      <div class="row" style="margin-bottom:8px"><input type="search" id="ed-q" placeholder="Filtrar por nombre, código, S/N, modelo…" class="grow"><button class="btn sm" id="ed-todos">Marcar los visibles</button><button class="btn sm" id="ed-ninguno">Desmarcar los visibles</button></div>
      <div class="small muted" id="ed-n" style="margin-bottom:6px"></div>
      <div class="lista" id="ed-l" style="max-height:52vh;overflow:auto"></div>`,
    botones: [{ t: 'Cancelar' }, { t: 'Guardar', cls: 'pri', fn: guardar }],
  });
  const cuenta = () => { $('#ed-n', m.body).textContent = `${marcados.size} equipo${marcados.size === 1 ? '' : 's'} marcado${marcados.size === 1 ? '' : 's'}`; };
  const visibles = () => todos.filter(a => !q || norm([a.nombre, a.codigo, a.serial, a.marca, a.modelo, cat(a.categoria_id).nombre].join(' ')).includes(q));
  const pintar = () => {
    $('#ed-l', m.body).innerHTML = visibles().map(a => `<label class="item click" style="gap:10px"><input type="checkbox" data-ed="${a.id}" ${marcados.has(a.id) ? 'checked' : ''}>${miniatura(a)}<div class="grow"><b>${esc(a.nombre)}</b> <span class="mono small muted">${esc(a.codigo || '')}</span><div class="small muted">${esc([a.marca, a.modelo].filter(Boolean).join(' '))}${a.serial ? ` · S/N ${esc(a.serial)}` : ''}${a.persona_id ? ` · ${esc(nomPersona(persona(a.persona_id)))}` : ''}</div></div>${a.proveedor_id && a.proveedor_id !== d.entidad_id ? `<span class="tag">${esc(proveedor(a.proveedor_id)?.nombre || '')}</span>` : ''}</label>`).join('') || '<div class="vacio" style="padding:20px">Ningún equipo coincide</div>';
    cuenta();
  };
  on(m.body, '[data-ed]', 'change', (e, c) => { c.checked ? marcados.add(+c.dataset.ed) : marcados.delete(+c.dataset.ed); cuenta(); });
  $('#ed-q', m.body).oninput = (e) => { q = norm(e.target.value.trim()); pintar(); };
  $('#ed-todos', m.body).onclick = () => { visibles().forEach(a => marcados.add(a.id)); pintar(); };
  $('#ed-ninguno', m.body).onclick = () => { visibles().forEach(a => marcados.delete(a.id)); pintar(); };
  pintar();
  async function guardar() {
    try {
      await inv('ligar_documento', { id, activos: [...marcados] });
      toast(`«${d.nombre}» con ${marcados.size} equipo${marcados.size === 1 ? '' : 's'}`);
      await acc.refrescar();
    } catch (e) { toast(e.message, 'error'); return false; }
  }
}
/** Icono de un documento según su tipo (el mismo en el proveedor y en la ficha del equipo). */
export function iconoDoc(d) {
  const t = norm(d?.tipo || '');
  if (esFactura(d)) return '🧾';
  if (/garant/.test(t)) return '🛡️';
  if (/contrat/.test(t)) return '📝';
  if (/presupuest|oferta/.test(t)) return '💰';
  if (/albar/.test(t)) return '📦';
  if (/entrega|devoluc|prestamo|hoja/.test(t)) return '✍️';
  return '📄';
}
/** Nombre corto del tipo: «DOCUMENTO - Entrega de equipos» → «Entrega de equipos». */
export const tipoCorto = (d) => esFactura(d) ? 'Factura' : (d?.tipo || 'Documento').replace(/^documento\s*-\s*/i, '');
/** Chips de los documentos de un equipo: su factura y lo ligado (garantía, contrato…). Al pasar el ratón, el nombre. */
export function chipsDocs(a) {
  const ds = [factura(a.factura_id), ...docsDeActivo(a.id)].filter(Boolean);
  return ds.map(d => `<a class="doc-chip" data-factura="${d.id}" data-tip="${esc(tipoCorto(d))}: ${esc(d.nombre)}">${iconoDoc(d)} ${esc(tipoCorto(d))}</a>`).join('');
}
