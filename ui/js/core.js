// Núcleo: llamadas al programa, datos en memoria, utilidades de interfaz.
const T = window.__TAURI__;

/** Órdenes que resuelve el propio programa (conexión, archivos locales); el resto van al servidor. */
const LOCALES = new Set(['estado', 'conectar', 'aceptar_servidor', 'olvidar_servidor', 'login', 'sso', 'logout', 'abrir_adjunto', 'guardar_adjunto_como', 'copia_seguridad', 'exportar_excel', 'leer_excel', 'abrir_excel', 'abrir_consola', 'admin', 'act_buscar', 'act_instalar_cliente', 'act_instalar_servidor']);

export async function inv(cmd, args = {}) {
  try {
    return LOCALES.has(cmd) ? await T.core.invoke(cmd, args) : await T.core.invoke('api', { cmd, args });
  } catch (e) {
    const m = typeof e === 'string' ? e : (e?.message || String(e));
    // la sesión ha caducado o el servidor la ha cerrado: volver a la pantalla de acceso
    if (m.startsWith('SESION:')) { setTimeout(() => location.reload(), 1500); throw new Error(m.slice(7)); }
    throw new Error(m);
  }
}

export const dialogo = T.dialog;
export const abrirURL = (u) => {
  if (!u) return;
  if (!/^[a-z]+:/i.test(u)) u = 'https://' + u;
  T.opener.openUrl(u).catch(e => toast(String(e), 'error'));
};

/** Datos en memoria: tablas, índices por id, configuración y operador. */
export const D = { t: {}, ix: {}, cfg: {}, op: null, hoy: '', permisos: [], permisosAdmin: [], version: '', listas: [], simProveedor: null };
/** Funciones que se registran unos módulos para otros (abrir fichas, re-pintar...). */
export const acc = {};
/** Fichas abiertas que deben repintarse cuando cambian los datos. */
export const FICHAS = new Set();

export async function recargar() {
  const r = await inv('cargar');
  D.t = r.tablas; D.cfg = r.config; D.op = r.operador; D.hoy = r.hoy;
  D.permisos = r.permisos || []; D.permisosAdmin = r.permisos_admin || [];
  D.listas = r.listas || []; D.simProveedor = r.sim_proveedor || null;
  D.ix = {};
  for (const [k, filas] of Object.entries(D.t)) D.ix[k] = new Map(filas.map(f => [f.id, f]));
}

export const puede = (p) => !!D.op && (D.op.rol === 'superadmin' || (D.op.permisos || []).includes(p));

export const esc = (s) => (s ?? '').toString().replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export function on(root, sel, ev, fn) {
  root.addEventListener(ev, (e) => {
    const t = e.target.closest(sel);
    if (t && root.contains(t)) fn(e, t);
  });
}
export const norm = (s) => (s ?? '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const fecha = (s) => s ? s.slice(0, 10).split('-').reverse().join('/') : '';
export const fechaHora = (s) => s ? `${fecha(s)} ${s.slice(11, 16)}` : '';
const EUR = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
export const euros = (n) => (n === null || n === undefined || n === '') ? '' : EUR.format(+n);
export const sumarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return iso8601(d); };
export const iso8601 = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const diasEntre = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);

// ---------- estados, categorías, personas ----------

export const ESTADOS = [
  { n: 'Disponible', c: '#0a9e62', i: '✅' },
  { n: 'En uso', c: '#257de0', i: '👤' },
  { n: 'Préstamo', c: '#6a4ce2', i: '🔁' },
  { n: 'Reparación', c: '#d48a00', i: '🔧' },
  { n: 'Estropeado', c: '#d63a3a', i: '⚠️' },
  { n: 'Punto limpio', c: '#6b7280', i: '♻️' },
  { n: 'Extraviado', c: '#b5179e', i: '❓' },
];
export const estado = (n) => ESTADOS.find(e => e.n === n) || { n: n || '—', c: '#8b92a3', i: '•' };
export const badgeEstado = (n) => { const e = estado(n); return `<span class="badge" style="background:${e.c}1c;color:${e.c}"><span class="dot" style="background:${e.c}"></span>${esc(e.n)}</span>`; };
export const cat = (id) => D.ix.categorias?.get(+id) || { nombre: 'Sin categoría', icono: '📦', color: '#8b92a3' };
/** El tipo del equipo admite tarjeta SIM (se marca en Ajustes → Tipos de activo). */
export const admiteSim = (a) => !!(a && cat(a.categoria_id).sim);
export const tagCat = (id) => { const c = cat(id); return `<span class="tag" style="border-color:${c.color}55;background:${c.color}12">${c.icono || ''} ${esc(c.nombre)}</span>`; };
export const persona = (id) => id ? D.ix.personas?.get(+id) : null;
export const activo = (id) => id ? D.ix.activos?.get(+id) : null;
export const proveedor = (id) => id ? D.ix.proveedores?.get(+id) : null;
export const nomPersona = (p) => p ? `${p.nombre || ''} ${p.apellidos || ''}`.trim() : '';
/** ¿Puede entrar en la app? Cuentas locales con usuario, o cuentas del Directorio Activo con rol. */
export const conAcceso = (p) => !!p && !!p.rol && p.rol !== 'sin_acceso' && (p.origen === 'ad' || !!p.login);
export const nomActivo = (a) => a ? `${a.nombre}${a.serial ? ' · S/N ' + a.serial : ''}` : '';
export const fotoURL = (f) => f ? `http://inv.localhost/${encodeURIComponent(f)}` : '';
export const PALETA = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const colorDe = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PALETA[h % PALETA.length]; };
export function avatar(p, cls = '') {
  if (!p) return `<span class="avatar ${cls}" style="background:#c3c8d4">?</span>`;
  if (p.foto) return `<img class="avatar ${cls}" src="${fotoURL(p.foto)}" alt="">`;
  const ini = ((p.nombre || '')[0] || '') + ((p.apellidos || '')[0] || '');
  return `<span class="avatar ${cls}" style="background:${colorDe(nomPersona(p))}">${esc(ini.toUpperCase())}</span>`;
}
export function miniatura(a) {
  return a?.foto ? `<img class="thumb" src="${fotoURL(a.foto)}" alt="">` : `<span class="thumb">${cat(a?.categoria_id).icono || '📦'}</span>`;
}
export const extras = (j) => { try { const v = JSON.parse(j || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

// ---------- desplegables editables (Ajustes → Desplegables) ----------

/** Valores de un desplegable, en su orden. */
export const opciones = (lista) => (D.t.opciones || []).filter(o => o.lista === lista).map(o => o.valor);
/** Opciones de un <select> de lista; el valor actual se conserva aunque ya no esté en la lista. */
export function opcionesLista(lista, sel, vacia = '— Ninguna —') {
  const vs = opciones(lista);
  if (sel && !vs.includes(sel)) vs.push(sel);
  return `<option value="">${vacia}</option>` + vs.map(v => `<option ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');
}

// ---------- líneas SIM ----------

export const sim = (id) => id ? D.ix.sims?.get(+id) : null;
/** Usuario de una línea: el del equipo en el que va o, si no va en ninguno, el suyo. */
export const simPersonaId = (s) => s.activo_id ? (activo(s.activo_id)?.persona_id || null) : (s.persona_id || null);
export const simsDeActivo = (aid) => (D.t.sims || []).filter(s => s.activo_id === aid);
export const simsDePersona = (pid) => (D.t.sims || []).filter(s => simPersonaId(s) === pid);
/** 600123456 → 600 12 34 56; los números con prefijo se dejan como vengan. */
export const telefono = (n) => { const d = String(n || '').replace(/\s/g, ''); return /^\d{9}$/.test(d) ? d.replace(/(\d{3})(\d{2})(\d{2})(\d{2})/, '$1 $2 $3 $4') : String(n || ''); };
/** Tarjetas SIM del proveedor que aún no tienen línea dada de alta. */
export function simLibres() {
  const total = parseInt(D.cfg.sim_total, 10);
  return Number.isFinite(total) ? { total, libres: total - (D.t.sims || []).length } : null;
}

// ---------- iconos ----------

export const ICONOS = [
  ['Equipos', '🖥️ 💻 📺 🗄️ 🖨️ 📠 🖲️ 🕹️ 🎮 📼'],
  ['Periféricos', '⌨️ 🖱️ 🎧 🎙️ 🔈 📷 📹 📽️ 🔌 🔋 💾 💿 📀'],
  ['Móvil y red', '📱 📲 ☎️ 📞 📟 📶 📡 🛰️ 🌐 🔗'],
  ['Oficina', '🗂️ 📁 📦 🧾 📋 🏷️ 🔖 ✏️ 🖊️ 📎 🗃️ 🪪'],
  ['Herramientas', '🧰 🔧 🔨 🪛 ⚙️ 🔩 🧲 🔑 🗝️ 🔒 🛡️ 💡'],
  ['Otros', '🚗 🚲 🪑 🖼️ ⏰ ⌚ 🎒 💼 🧳 ⭐ ❤️ ✅'],
];
/** Panel de iconos junto a un elemento: clic y cambiado. Devuelve el icono o null. */
export function elegirIcono(ancla) {
  // un segundo clic en el mismo botón lo cierra
  const abierto = document.querySelector('.iconos-pop');
  if (abierto) { const mismo = abierto._ancla === ancla; abierto._cerrar(null); if (mismo) return Promise.resolve(null); }
  return new Promise((ok) => {
    const pop = document.createElement('div');
    pop.className = 'iconos-pop';
    pop.innerHTML = ICONOS.map(([g, l]) => `<div class="ig">${g}</div><div class="il">${l.split(' ').map(i => `<button type="button" data-ic="${i}">${i}</button>`).join('')}</div>`).join('');
    document.body.appendChild(pop);
    const r = ancla.getBoundingClientRect();
    pop.style.left = Math.max(10, Math.min(r.left, innerWidth - pop.offsetWidth - 10)) + 'px';
    pop.style.top = (r.bottom + pop.offsetHeight + 6 > innerHeight ? Math.max(10, r.top - pop.offsetHeight - 6) : r.bottom + 6) + 'px';
    const cerrar = (v) => { pop.remove(); document.removeEventListener('mousedown', fuera, true); document.removeEventListener('keydown', esc, true); ok(v); };
    const fuera = (e) => { if (!pop.contains(e.target) && !ancla.contains(e.target)) cerrar(null); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); cerrar(null); } };
    pop._ancla = ancla; pop._cerrar = cerrar;
    pop.addEventListener('click', (e) => { const b = e.target.closest('[data-ic]'); if (b) cerrar(b.dataset.ic); });
    setTimeout(() => { document.addEventListener('mousedown', fuera, true); document.addEventListener('keydown', esc, true); }, 0);
  });
}

export const ticketHTML = (t) => {
  if (!t) return '';
  const dom = (D.cfg.freshdesk_dominio || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const n = String(t).replace(/^#/, '');
  return dom ? `<a data-url="https://${esc(dom)}/a/tickets/${esc(n)}">#${esc(n)} ↗</a>` : `#${esc(n)}`;
};

// ---------- avisos, modales ----------

export function toast(msg, tipo = 'ok') {
  const t = document.createElement('div');
  t.className = 'toast ' + tipo;
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), tipo === 'error' ? 7000 : 3500);
}

export function modal({ titulo, cuerpo = '', ancho = 720, botones = [], alCerrar, cabecera = '' }) {
  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML = `<div class="modal" style="--w:${ancho}px"><div class="mh"><h2>${titulo}</h2>${cabecera}<button class="x" title="Cerrar (Esc)">×</button></div><div class="mb">${cuerpo}</div>${botones.length ? '<div class="mf"></div>' : ''}</div>`;
  document.body.appendChild(capa);
  const m = { el: capa.querySelector('.modal'), body: capa.querySelector('.mb'), capa };
  m.cerrar = () => { capa.remove(); alCerrar?.(); };
  capa.querySelector('.x').onclick = m.cerrar;
  capa.addEventListener('mousedown', (e) => { if (e.target === capa) capa.dataset.fuera = '1'; });
  capa.addEventListener('mouseup', (e) => { if (e.target === capa && capa.dataset.fuera) m.cerrar(); delete capa.dataset.fuera; });
  const pie = capa.querySelector('.mf');
  for (const b of botones) {
    const el = document.createElement('button');
    el.className = 'btn ' + (b.cls || '');
    el.innerHTML = b.t;
    if (b.izq) el.style.marginRight = 'auto';
    el.onclick = async () => {
      if (!b.fn) return m.cerrar();
      el.disabled = true;
      try {
        const r = await b.fn(m);
        if (r !== false) m.cerrar();
      } catch (e) {
        toast(e.message, 'error');
      } finally { el.disabled = false; }
    };
    pie.appendChild(el);
  }
  setTimeout(() => capa.querySelector('input:not([type=checkbox]):not([type=hidden]), select, textarea')?.focus(), 30);
  return m;
}

export function confirmar(msg, { si = 'Sí, continuar', peligro = false, titulo = 'Confirmar' } = {}) {
  return new Promise((ok) => {
    let r = false;
    modal({
      titulo, ancho: 440, cuerpo: `<p style="margin:0;line-height:1.5">${msg}</p>`,
      botones: [{ t: 'Cancelar' }, { t: si, cls: peligro ? 'pri peligro' : 'pri', fn: () => { r = true; } }],
      alCerrar: () => ok(r),
    });
  });
}

export function pedir(titulo, defs, valores = {}, { ancho = 520, boton = 'Aceptar' } = {}) {
  return new Promise((ok) => {
    let r = null;
    modal({
      titulo, ancho, cuerpo: `<div class="form">${form(defs, valores)}</div>`,
      botones: [{ t: 'Cancelar' }, { t: boton, cls: 'pri', fn: (m) => { const v = leerForm(m.body, defs); if (!v) return false; r = v; } }],
      alCerrar: () => ok(r),
    });
  });
}

// ---------- formularios ----------

export function opcionesPersonas(sel, { soloActivas = true, vacia = '— Nadie —' } = {}) {
  const ps = (D.t.personas || []).filter(p => !soloActivas || p.activo === 1 || p.id === +sel)
    .sort((a, b) => nomPersona(a).localeCompare(nomPersona(b)));
  return `<option value="">${vacia}</option>` + ps.map(p => `<option value="${p.id}" ${+sel === p.id ? 'selected' : ''}>${esc(nomPersona(p))}${p.departamento ? ' · ' + esc(p.departamento) : ''}</option>`).join('');
}
export function opcionesCategorias(sel) {
  return `<option value="">— Sin categoría —</option>` + (D.t.categorias || []).map(c => `<option value="${c.id}" ${+sel === c.id ? 'selected' : ''}>${c.icono || ''} ${esc(c.nombre)}</option>`).join('');
}
export function opcionesProveedores(sel) {
  return `<option value="">— Ninguno —</option>` + (D.t.proveedores || []).slice().sort((a, b) => a.nombre.localeCompare(b.nombre)).map(p => `<option value="${p.id}" ${+sel === p.id ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('');
}

/** defs: [{n, l, t, c, req, op, ph, dl}] → HTML de campos */
export function form(defs, v = {}) {
  return defs.map((d) => {
    if (d.t === 'grupo') return `<div class="grupo">${d.l}</div>`;
    if (d.t === 'html') return `<div class="${d.c || 'c4'}">${d.html}</div>`;
    const val = v[d.n] ?? d.def ?? '';
    const cls = `f ${d.c || ''} ${d.req ? 'req' : ''}`;
    const ph = d.ph ? `placeholder="${esc(d.ph)}"` : '';
    let inp;
    switch (d.t) {
      case 'textarea': inp = `<textarea name="${d.n}" ${ph}>${esc(val)}</textarea>`; break;
      case 'select': inp = `<select name="${d.n}" ${d.num ? 'data-num' : ''}>${d.op.map(o => { const [k, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(k)}" ${String(k) === String(val) ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`; break;
      case 'persona': inp = `<select name="${d.n}" data-num>${opcionesPersonas(val, { vacia: d.vacia || '— Nadie —' })}</select>`; break;
      case 'categoria': inp = `<select name="${d.n}" data-num>${opcionesCategorias(val)}</select>`; break;
      case 'proveedor': inp = `<select name="${d.n}" data-num>${opcionesProveedores(val)}</select>`; break;
      case 'lista': inp = `<select name="${d.n}" data-lista="${d.lista}">${opcionesLista(d.lista, val, d.vacia)}${puede('desplegables_crear') ? '<option value="__nueva">＋ Añadir otra…</option>' : ''}</select>`; break;
      case 'check': return `<label class="check ${d.c || ''}"><input type="checkbox" name="${d.n}" ${val === 1 || val === true || val === '1' ? 'checked' : ''}> ${d.l}</label>`;
      case 'number': inp = `<input type="number" step="${d.step || 'any'}" name="${d.n}" value="${esc(val)}" ${ph}>`; break;
      default: inp = `<input type="${d.t || 'text'}" name="${d.n}" value="${esc(val)}" ${ph} ${d.dl ? `list="dl-${d.n}"` : ''}>${d.dl ? `<datalist id="dl-${d.n}">${d.dl.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}`;
    }
    return `<label class="${cls}"><span>${d.l}</span>${inp}</label>`;
  }).join('');
}

export function leerForm(root, defs = []) {
  const o = {};
  for (const el of root.querySelectorAll('[name]')) {
    if (el.closest('.extras')) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked ? 1 : 0;
    else if (el.type === 'number') o[el.name] = el.value === '' ? null : Number(el.value);
    else if (el.dataset.num !== undefined) o[el.name] = el.value === '' ? null : Number(el.value);
    else o[el.name] = el.value.trim();
  }
  for (const d of defs) {
    if (d.req && (o[d.n] === '' || o[d.n] === null || o[d.n] === undefined)) {
      toast(`Falta «${d.l}»`, 'error');
      root.querySelector(`[name="${d.n}"]`)?.focus();
      return null;
    }
  }
  return o;
}

// ---------- campos extra (si están vacíos no salen en la ficha) ----------

export function extrasHTML(json) {
  const v = extras(json);
  if (!v.length) v.push({ l: '', v: '' });
  return `<div class="extras">${v.map(filaExtra).join('')}</div><button type="button" class="btn sm" data-add-extra style="margin-top:6px">＋ Añadir campo</button>`;
}
const filaExtra = (x) => `<div class="extra"><input type="text" class="xl" placeholder="Nombre del campo (p. ej. Nº de teléfono)" value="${esc(x.l)}"><input type="text" class="xv" placeholder="Valor" value="${esc(x.v)}"><button type="button" class="btn ico sm" data-del-extra title="Quitar">✕</button></div>`;
export function activarExtras(root) {
  on(root, '[data-add-extra]', 'click', () => root.querySelector('.extras').insertAdjacentHTML('beforeend', filaExtra({ l: '', v: '' })));
  on(root, '[data-del-extra]', 'click', (e, b) => b.closest('.extra').remove());
}
export function leerExtras(root) {
  const v = $$('.extra', root).map(r => ({ l: r.querySelector('.xl').value.trim(), v: r.querySelector('.xv').value.trim() })).filter(x => x.l || x.v);
  return v.length ? JSON.stringify(v) : null;
}

// ---------- fotos ----------

export function fotoPick(actual, emoji = '📷') {
  return `<div class="foto-pick"><div class="prev" title="Elegir foto">${actual ? `<img src="${fotoURL(actual)}">` : emoji}</div>
    <div class="row wrap"><button type="button" class="btn sm" data-foto-elegir>📷 Elegir foto…</button><button type="button" class="btn sm" data-foto-quitar>Quitar</button>
    <span class="small muted" style="width:100%">Se reduce sola; también puedes pegar una imagen con Ctrl+V.</span></div></div>`;
}
export function activarFoto(root) {
  const st = { cambio: false, datos: null };
  const prev = root.querySelector('.foto-pick .prev');
  const poner = (url) => { prev.innerHTML = `<img src="${url}">`; };
  const cargar = async (file) => {
    if (!file || !file.type.startsWith('image/')) return;
    st.datos = await reducir(file, 900);
    st.cambio = true;
    poner(st.datos);
  };
  const elegir = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => cargar(i.files[0]); i.click(); };
  prev.onclick = elegir;
  root.querySelector('[data-foto-elegir]').onclick = elegir;
  root.querySelector('[data-foto-quitar]').onclick = () => { st.cambio = true; st.datos = null; prev.textContent = '📷'; };
  root.addEventListener('paste', (e) => { const it = [...(e.clipboardData?.items || [])].find(x => x.type.startsWith('image/')); if (it) { e.preventDefault(); cargar(it.getAsFile()); } });
  /** devuelve undefined si no cambió, '' si se quitó, o el nombre del archivo subido */
  st.subir = async () => {
    if (!st.cambio) return undefined;
    if (!st.datos) return '';
    return inv('guardar_imagen', { datos: st.datos, nombre: 'foto.jpg' });
  };
  return st;
}
export function reducir(file, max) {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = ko;
    img.src = URL.createObjectURL(file);
  });
}
export function leerArchivo(file) {
  return new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(file); });
}
export function verImagen(url) {
  modal({ titulo: 'Foto', ancho: 900, cuerpo: `<img src="${url}" style="width:100%;border-radius:10px">` });
}
/** Convierte una imagen del servidor en data: URL (para hojas autónomas). */
export async function comoDataURL(archivo) {
  if (!archivo) return '';
  try {
    const r = await fetch(fotoURL(archivo));
    const b = await r.blob();
    return await new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); });
  } catch { return ''; }
}

// ---------- impresión ----------

export function imprimir(html) {
  const zona = $('#imprimir');
  zona.innerHTML = html;
  const imgs = $$('img', zona).filter(i => !i.complete);
  Promise.all(imgs.map(i => new Promise(r => { i.onload = i.onerror = r; }))).then(() => {
    setTimeout(() => { window.print(); }, 60);
  });
}

// ---------- tablas ordenables ----------

/** Ordena filas por una columna; estado en obj {k, dir}. */
export function ordenar(filas, st, valor) {
  if (!st.k) return filas;
  const f = valor[st.k] || ((x) => x[st.k]);
  return filas.slice().sort((a, b) => {
    let x = f(a), y = f(b);
    if (x == null || x === '') return 1;
    if (y == null || y === '') return -1;
    const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true });
    return st.dir * r;
  });
}
export function th(st, k, l, cls = '') {
  const flecha = st.k === k ? (st.dir > 0 ? ' ▲' : ' ▼') : '';
  return `<th data-ord="${k}" class="${cls}">${l}${flecha}</th>`;
}
export function activarOrden(root, st, repintar) {
  on(root, 'th[data-ord]', 'click', (e, t) => {
    const k = t.dataset.ord;
    if (st.k === k) st.dir = -st.dir; else { st.k = k; st.dir = 1; }
    repintar();
  });
}

// «＋ Añadir otra…» en los desplegables de Ajustes: se crea la opción sin salir del formulario.
document.addEventListener('change', async (e) => {
  const s = e.target;
  if (!(s instanceof HTMLSelectElement) || !s.dataset.lista || s.value !== '__nueva') return;
  const antes = s.dataset.antes || '';
  s.value = antes;
  const v = await pedir('Añadir al desplegable', [{ n: 'valor', l: 'Nombre nuevo', req: true, c: 'c4' }], {}, { boton: 'Añadir' });
  const nuevo = v?.valor?.trim();
  if (!nuevo) return;
  const ya = opciones(s.dataset.lista).find(x => x.toLowerCase() === nuevo.toLowerCase());
  if (!ya) {
    try { await inv('guardar', { tabla: 'opciones', datos: { lista: s.dataset.lista, valor: nuevo } }); (D.t.opciones ||= []).push({ lista: s.dataset.lista, valor: nuevo, orden: 9999 }); }
    catch (er) { toast(er.message, 'error'); return; }
  }
  const val = ya || nuevo;
  if (![...s.options].some(o => o.value === val)) s.querySelector('option[value="__nueva"]').before(new Option(val, val));
  s.value = val; s.dataset.antes = val;
  s.dispatchEvent(new Event('input', { bubbles: true }));
});
document.addEventListener('focusin', (e) => { const s = e.target; if (s instanceof HTMLSelectElement && s.dataset.lista && s.value !== '__nueva') s.dataset.antes = s.value; });

// ---------- secciones plegables (recuerdan si estaban abiertas) ----------
const plegados = () => { try { return JSON.parse(localStorage.plegados || '{}'); } catch { return {}; } };
/** Panel que se abre y se cierra pinchando en el título. clave: para recordarlo; cab: HTML del título; extra: a la derecha. */
export function plegable(clave, cab, cuerpo, { extra = '', cerrado = false, cls = '' } = {}) {
  const p = plegados(), abierto = clave in p ? p[clave] : !cerrado;
  return `<details class="panel plegable ${cls}" data-plegable="${esc(clave)}" ${abierto ? 'open' : ''}><summary class="ph"><span class="flecha">▸</span>${cab}${extra ? `<span class="right row" style="gap:6px">${extra}</span>` : ''}</summary><div class="pb">${cuerpo}</div></details>`;
}
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.dataset.plegable) return;
  const p = plegados(); p[d.dataset.plegable] = d.open; localStorage.plegados = JSON.stringify(p);
}, true);
