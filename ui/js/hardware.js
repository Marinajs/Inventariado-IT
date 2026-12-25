// Hardware de los equipos: sistema operativo, procesador, memoria y discos.
import { esc, on, form, cat } from './core.js';

export const TIPOS_DISCO = ['SSD', 'M.2 NVMe', 'M.2 SATA', 'HDD', 'eMMC'];
const RAMS = ['4 GB', '8 GB', '16 GB', '32 GB', '64 GB'];
const CAPACIDADES = ['64 GB', '128 GB', '256 GB', '500 GB', '512 GB', '1 TB', '2 TB'];

/** Icono del sistema operativo por su nombre. */
export function icoSO(so) {
  const s = (so || '').toLowerCase();
  if (!s) return '';
  if (/windows/.test(s)) return '🪟';
  if (/mac|os x/.test(s)) return '🍎';
  if (/android/.test(s)) return '🤖';
  if (/ios|ipad|iphone/.test(s)) return '📱';
  if (/linux|ubuntu|debian|red ?hat|fedora/.test(s)) return '🐧';
  if (/chrome/.test(s)) return '🌐';
  return '💿';
}
const icoDisco = (t) => /hdd/i.test(t || '') ? '🗄️' : '💾';

export function discos(a) {
  try { const v = JSON.parse(a?.discos || '[]'); return Array.isArray(v) ? v.filter(d => d && (d.t || d.c)) : []; } catch { return []; }
}
export const textoDiscos = (a) => discos(a).map(d => [d.t, d.c].filter(Boolean).join(' ')).join(' + ');
export const textoSO = (a) => [a?.so, a?.so_version].filter(Boolean).join(' ');
export const tieneHardware = (a) => !!(a && (a.so || a.so_version || a.cpu || a.ram || discos(a).length));
/** Por el tipo: ordenadores, portátiles, móviles, tablets, servidores… (los periféricos no). */
export const llevaHardware = (a) => tieneHardware(a) || /pc|port[aá]til|ordenador|torre|sobremesa|mac|m[oó]vil|tablet|servidor|mini|thin|all.?in.?one|smartphone|pda/i.test(cat(a?.categoria_id).nombre || '');

/** «SSD 512GB + HDD 1 TB» (Excel) → [{t, c}]. */
export function leerDiscos(texto) {
  return String(texto || '').split(/\s*(?:\+|;|,|\/| y )\s*/).map(p => p.trim()).filter(Boolean).map(p => {
    const t = TIPOS_DISCO.find(x => new RegExp(x.replace('.', '\\.').replace(' ', '\\s*'), 'i').test(p)) || (/nvme/i.test(p) ? 'M.2 NVMe' : /m\.?2/i.test(p) ? 'M.2 NVMe' : '');
    const m = p.match(/(\d+(?:[.,]\d+)?)\s*(tb|gb)/i);
    return { t, c: m ? `${m[1].replace('.', ',')} ${m[2].toUpperCase()}` : p.replace(new RegExp(t, 'i'), '').trim() };
  }).filter(d => d.t || d.c);
}

/** Pestaña «Hardware» de la ficha. */
export function hardwareHTML(a, puedeEditar) {
  if (!tieneHardware(a)) return `<div class="vacio" style="padding:24px"><div class="e">🧩</div>Aún no hay datos de hardware.${puedeEditar ? '<div style="margin-top:10px"><button class="btn sm" data-a="editar">✏️ Añadirlos</button></div>' : ''}</div>`;
  const ds = discos(a);
  const caja = (ic, col, k, v) => `<div class="hw" style="--c:${col}"><span class="hw-ic">${ic}</span><div><div class="k">${k}</div><div class="v">${v || '<span class="muted">—</span>'}</div></div></div>`;
  return `<div class="hw-grid">
    ${caja(icoSO(a.so) || '💿', '#2563eb', 'Sistema operativo', esc(textoSO(a)))}
    ${caja('🧠', '#c026d3', 'Procesador (CPU)', esc(a.cpu))}
    ${caja('⚡', '#d97706', 'Memoria RAM', esc(a.ram))}
    ${caja(icoDisco(ds[0]?.t), '#0d9488', ds.length > 1 ? 'Discos' : 'Disco', ds.map(d => `<div>${icoDisco(d.t)} <b>${esc(d.t || '')}</b> ${esc(d.c || '')}</div>`).join(''))}
  </div>`;
}

/** Icono pequeño del sistema junto al nombre, en la lista. */
export const marcaSO = (a) => a.so ? `<span class="so-ic" data-tip="${esc(textoSO(a))}${a.cpu ? ' · ' + esc(a.cpu) : ''}${a.ram ? ' · ' + esc(a.ram) : ''}">${icoSO(a.so)}</span>` : '';

// ---------- formulario ----------

const filaDisco = (d = {}) => `<div class="disco row" style="gap:6px"><select class="d-t" style="width:130px"><option value="">Tipo</option>${TIPOS_DISCO.map(t => `<option ${t === d.t ? 'selected' : ''}>${t}</option>`).join('')}</select><input type="text" class="d-c" list="dl-cap" placeholder="Capacidad (p. ej. 512 GB)" value="${esc(d.c || '')}" style="width:190px"><button type="button" class="btn ico sm" data-quitar-disco title="Quitar">✕</button></div>`;

/** Bloque del formulario del activo; se ve solo en los tipos que llevan hardware. */
export function hardwareForm(a) {
  const ds = discos(a);
  const defs = [
    { n: 'so', l: 'Sistema operativo', t: 'lista', lista: 'so', vacia: '— Sin indicar —' }, { n: 'so_version', l: 'Versión', ph: 'Ej.: 23H2, 14.5, 17.2' },
    { n: 'cpu', l: 'Procesador (CPU)', c: 'c2', ph: 'Ej.: Intel Core i5-1235U' },
    { n: 'ram', l: 'Memoria RAM', dl: RAMS, ph: 'Ej.: 16 GB' },
  ];
  return `<div id="hw-bloque" class="c4"><div class="grupo">🧩 Hardware</div><div class="form">${form(defs, a)}
    <div class="c3"><div class="small" style="font-weight:550;margin-bottom:5px;color:var(--muted)">Disco(s)</div><div id="hw-discos" class="lista" style="gap:6px">${(ds.length ? ds : [{}]).map(filaDisco).join('')}</div>
    <button type="button" class="btn sm" data-anadir-disco style="margin-top:6px">＋ Otro disco</button><datalist id="dl-cap">${CAPACIDADES.map(c => `<option value="${c}">`).join('')}</datalist></div></div></div>`;
}
/** Muestra u oculta el bloque según el tipo elegido; devuelve cómo leer los discos. */
export function activarHardwareForm(root, a) {
  const bloque = root.querySelector('#hw-bloque'); if (!bloque) return () => undefined;
  const selCat = root.querySelector('[name=categoria_id]');
  const ver = () => { bloque.style.display = llevaHardware({ ...a, categoria_id: +selCat?.value || null }) ? '' : 'none'; };
  selCat?.addEventListener('change', ver); ver();
  on(root, '[data-anadir-disco]', 'click', () => root.querySelector('#hw-discos').insertAdjacentHTML('beforeend', filaDisco()));
  on(root, '[data-quitar-disco]', 'click', (e, b) => b.closest('.disco').remove());
  return () => {
    const ds = [...root.querySelectorAll('#hw-discos .disco')].map(f => ({ t: f.querySelector('.d-t').value, c: f.querySelector('.d-c').value.trim() })).filter(d => d.t || d.c);
    return ds.length ? JSON.stringify(ds) : null;
  };
}
