// Piezas compartidas por varias fichas: adjuntos, historial, asignar, cambiar estado.
import { D, acc, inv, esc, on, toast, puede, modal, confirmar, fechaHora, opciones, leerArchivo, dialogo, persona, activo, nomPersona, nomActivo, ESTADOS, estado, opcionesPersonas, badgeEstado, miniatura } from './core.js';

/** Tipos de documento: se editan en Ajustes → Desplegables. */
const tiposAdj = () => { const t = opciones('documento'); return t.length ? t : ['Otro']; };
const ICONO_EXT = { pdf: '📕', doc: '📘', docx: '📘', xls: '📗', xlsx: '📗', jpg: '🖼️', jpeg: '🖼️', png: '🖼️', html: '📝', msg: '✉️', eml: '✉️', zip: '🗜️' };

export function adjuntosDe(entidad, id) {
  return (D.t.adjuntos || []).filter(a => a.entidad === entidad && a.entidad_id === id).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
}

export function tabAdjuntos(el, entidad, id, repintar, tipoInicial = null) {
  const lista = adjuntosDe(entidad, id);
  const tam = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  el.innerHTML = `<div class="row" style="margin-bottom:10px">${puede('adjuntar') ? `<select id="tipo-adj" style="width:220px">${tiposAdj().map(t => `<option ${t === tipoInicial ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select><button class="btn sm pri" data-subir>📎 Adjuntar documento…</button>` : ''}<span class="small muted right">${lista.length} documento(s)</span></div>
    <div class="lista">${lista.map(a => {
      const ext = (a.nombre || '').split('.').pop().toLowerCase();
      return `<div class="item click" data-abrir="${a.id}"><span style="font-size:22px">${ICONO_EXT[ext] || '📄'}</span><div class="grow"><div><b>${esc(a.nombre)}</b></div><div class="small muted">${esc(a.tipo || '')} · ${fechaHora(a.fecha)} · ${esc(a.operador || '')} · ${tam(a.tamano || 0)}</div></div>
      <button class="btn sm" data-guardar="${a.id}" title="Guardar una copia">💾</button>${puede('adjuntar') ? `<button class="btn sm peligro" data-quitar="${a.id}" title="Quitar">🗑</button>` : ''}</div>`;
    }).join('') || '<div class="vacio" style="padding:24px"><div class="e">📂</div>Sin documentos. Adjunta la hoja de entrega firmada, la de alta, facturas…</div>'}</div>`;
  on(el, '[data-subir]', 'click', () => {
    const i = document.createElement('input'); i.type = 'file'; i.multiple = true;
    i.onchange = async () => {
      const tipo = el.querySelector('#tipo-adj').value;
      try {
        for (const f of i.files) {
          if (f.size > 50 * 1048576) { toast(`${f.name}: supera 50 MB`, 'error'); continue; }
          await inv('subir_adjunto', { entidad, entidadId: id, nombre: f.name, tipo, datos: await leerArchivo(f) });
        }
        toast('Documento adjuntado');
        await acc.refrescar(); repintar();
      } catch (e) { toast(e.message, 'error'); }
    };
    i.click();
  });
  on(el, '[data-abrir]', 'click', (e, b) => { if (e.target.closest('button')) return; inv('abrir_adjunto', { id: +b.dataset.abrir }).catch(x => toast(x.message, 'error')); });
  on(el, '[data-guardar]', 'click', async (e, b) => {
    const a = D.ix.adjuntos.get(+b.dataset.guardar);
    const ruta = await dialogo.save({ defaultPath: a.nombre });
    if (ruta) { await inv('guardar_adjunto_como', { id: a.id, ruta }).then(() => toast('Copia guardada')).catch(x => toast(x.message, 'error')); }
  });
  on(el, '[data-quitar]', 'click', async (e, b) => {
    const a = D.ix.adjuntos.get(+b.dataset.quitar);
    if (!await confirmar(`¿Quitar «${esc(a.nombre)}»?`, { peligro: true, si: 'Quitar' })) return;
    await inv('eliminar_adjunto', { id: a.id }).catch(x => toast(x.message, 'error'));
    await acc.refrescar(); repintar();
  });
}

const COLOR_ACCION = { 'Alta': '#0a9e62', 'Asignación': '#257de0', 'Desasignación': '#8b92a3', 'Estado': '#d48a00', 'Baja': '#d63a3a', 'Eliminación': '#d63a3a', 'Préstamo': '#6a4ce2', 'Devolución': '#6a4ce2', 'Hoja firmada': '#00b894', 'Adjunto': '#5b6272', 'Permisos': '#e24d8b', 'Modificación': '#5b6272' };
export const colorAccion = (a) => COLOR_ACCION[a] || '#8b92a3';

export function timeline(filas) {
  if (!filas.length) return '<div class="vacio" style="padding:24px">Sin movimientos todavía</div>';
  return `<div class="timeline">${filas.map(h => `<div class="ev"><span class="bola" style="background:${colorAccion(h.accion)}"></span><div><div><b>${esc(h.accion)}</b> · ${esc(h.detalle)}</div><div class="q">${fechaHora(h.fecha)} · ${esc(h.operador || '')}</div></div></div>`).join('')}</div>`;
}

export async function tabHistorial(el, filtro) {
  el.innerHTML = '<div class="muted">Cargando…</div>';
  try { el.innerHTML = timeline(await inv('historico', filtro)); } catch (e) { el.innerHTML = esc(e.message); }
}

/** Asignar uno o varios equipos a un usuario (o liberarlos). */
export function dialogoAsignar(ids, personaInicial = null) {
  const as = ids.map(activo).filter(Boolean);
  return new Promise((ok) => {
    let hecho = false;
    modal({
      titulo: as.length === 1 ? `Asignar «${esc(as[0].nombre)}»` : `Asignar ${as.length} equipos`, ancho: 560,
      cuerpo: `<div class="lista" style="margin-bottom:12px;max-height:200px;overflow:auto">${as.map(a => `<div class="item">${miniatura(a)}<div class="grow"><b>${esc(a.nombre)}</b><div class="small muted">${a.serial ? 'S/N ' + esc(a.serial) : ''} ${a.persona_id ? '· ahora: ' + esc(nomPersona(persona(a.persona_id))) : ''}</div></div>${badgeEstado(a.estado)}</div>`).join('')}</div>
        <div class="form"><label class="f c4"><span>Asignar a</span><select id="as-p">${opcionesPersonas(personaInicial ?? (as.length === 1 ? as[0].persona_id : ''), { vacia: '— Nadie (dejar Disponible) —' })}</select></label>
        <label class="f c4"><span>Nota para el histórico (opcional)</span><input type="text" id="as-n" placeholder="Ej.: sustituye al portátil averiado, ticket #1234"></label></div>`,
      botones: [{ t: 'Cancelar' }, {
        t: 'Guardar', cls: 'pri', fn: async (m) => {
          const p = m.body.querySelector('#as-p').value;
          await inv('asignar', { destinos: as.map(a => ({ activo_id: a.id, persona_id: p ? +p : null, estado: null })), nota: m.body.querySelector('#as-n').value });
          toast(p ? `Asignado a ${nomPersona(persona(+p))}` : 'Equipos liberados');
          hecho = true;
          await acc.refrescar();
        },
      }],
      alCerrar: () => ok(hecho),
    });
  });
}

export function dialogoEstado(ids) {
  const as = ids.map(activo).filter(Boolean);
  return new Promise((ok) => {
    let hecho = false;
    let elegido = as.length === 1 ? as[0].estado : '';
    const m = modal({
      titulo: 'Cambiar estado', ancho: 520,
      cuerpo: `<p class="muted" style="margin-top:0">${as.length === 1 ? esc(nomActivo(as[0])) : as.length + ' equipos'}</p>
        <div class="chips" id="est">${ESTADOS.map(e => `<span class="chip ${e.n === elegido ? 'on' : ''}" data-e="${e.n}" style="${e.n === elegido ? `background:${e.c}` : ''}">${e.i} ${e.n}</span>`).join('')}</div>
        <label class="check" style="margin:8px 0"><input type="checkbox" id="est-lib"> Quitar también el usuario asignado</label>
        <label class="f"><span>Nota (opcional)</span><input type="text" id="est-n" placeholder="Ej.: pantalla rota, enviado al SAT"></label>`,
      botones: [{ t: 'Cancelar' }, {
        t: 'Guardar', cls: 'pri', fn: async (m) => {
          if (!elegido) { toast('Elige un estado', 'error'); return false; }
          const lib = m.body.querySelector('#est-lib').checked || ['Disponible', 'Punto limpio', 'Extraviado'].includes(elegido);
          await inv('asignar', { destinos: as.map(a => ({ activo_id: a.id, persona_id: lib ? null : a.persona_id, estado: elegido })), nota: m.body.querySelector('#est-n').value });
          toast('Estado cambiado'); hecho = true;
          await acc.refrescar();
        },
      }],
      alCerrar: () => ok(hecho),
    });
    on(m.body, '[data-e]', 'click', (e, c) => {
      elegido = c.dataset.e;
      m.body.querySelectorAll('[data-e]').forEach(x => { const on = x.dataset.e === elegido; x.classList.toggle('on', on); x.style.background = on ? estado(x.dataset.e).c : ''; });
    });
  });
}

/** Rellena las pestañas de una ficha: [{k, l, n, pintar(el)}] */
export function pestañas(el, tabs, inicial) {
  let act = inicial && tabs.find(t => t.k === inicial) ? inicial : tabs[0].k;
  el.innerHTML = `<div class="tabs">${tabs.map(t => `<button class="tab ${t.k === act ? 'on' : ''}" data-t="${t.k}">${t.l}${t.n ? `<span class="n">${t.n}</span>` : ''}</button>`).join('')}</div><div class="tab-body"></div>`;
  const pintar = () => {
    const viejo = el.querySelector('.tab-body'), cuerpo = viejo.cloneNode(false); // sin manejadores acumulados
    viejo.replaceWith(cuerpo);
    tabs.find(t => t.k === act).pintar(cuerpo);
  };
  on(el, '[data-t]', 'click', (e, b) => {
    act = b.dataset.t;
    el.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x.dataset.t === act));
    el.dataset.tab = act;
    pintar();
  });
  el.dataset.tab = act;
  pintar();
}
