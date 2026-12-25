// Arranque, pantallas de acceso, navegación y búsqueda global.
import { D, acc, FICHAS, inv, $, $$, esc, on, toast, puede, recargar, modal, form, leerForm, dialogo, nomPersona, avatar, miniatura, badgeEstado, norm, abrirURL, telefono } from './core.js';
import * as inicio from './inicio.js';
import * as activos from './activos.js';
import * as personas from './personas.js';
import * as prestamos from './prestamos.js';
import * as finanzas from './finanzas.js';
import * as datos from './datos.js';
import * as historico from './historico.js';
import * as ajustes from './ajustes.js';
import * as ayuda from './ayuda.js';
import * as sims from './sims.js';
import * as impresoras from './impresoras.js';

const VISTAS = { inicio, activos, personas, prestamos, sims, impresoras, finanzas, datos, historico, ajustes, ayuda };
const NAVS = [
  { k: 'inicio', l: 'Inicio', i: '🏠', c: '#2f5bd3' },
  { k: 'activos', l: 'Activos', i: '💻', c: '#257de0' },
  { k: 'personas', l: 'Fichas de usuario', i: '👥', c: '#00a888' },
  { k: 'sims', l: 'Tarjetas SIM', i: '📶', c: '#0ea5e9', ok: () => puede('sims') },
  { k: 'prestamos', l: 'Préstamos', i: '🔁', c: '#6a4ce2', ok: () => puede('prestamos') },
  { k: 'impresoras', l: 'Impresoras', i: '🖨️', c: '#0d9488', ok: () => puede('impresoras') },
  { k: 'finanzas', l: 'Gestión financiera', i: '💶', c: '#d28e05', ok: () => puede('finanzas') || puede('licencias') },
  { k: 'datos', l: 'Datos', i: '📊', c: '#f47230', ok: () => puede('datos') || puede('exportar') || puede('importar') },
  { k: 'historico', l: 'Histórico', i: '🕘', c: '#e24d8b', ok: () => puede('historico') },
  { k: 'ajustes', l: 'Ajustes', i: '⚙️', c: '#6b7280', ok: () => puede('ajustes') || puede('desplegables_crear') || puede('desplegables_eliminar') },
  { k: 'ayuda', l: 'Ayuda', i: '❓', c: '#0891b2' },
];
let actual = 'inicio';
let argActual = null;
let estadoApp = null;

// ================= pantallas previas =================

let actBuscada = false;

/** Al abrir la app, si hay versión nueva se instala antes de entrar (así nunca se pierde nada a medias). */
async function actualizarAlAbrir() {
  if (actBuscada || !ayuda.autoEquipo()) return false;
  actBuscada = true;
  const p = $('#pantalla');
  mostrar(p);
  p.innerHTML = `<div class="caja">${cabeceraCaja('Buscando actualizaciones…')}</div>`;
  try {
    const v = await inv('act_buscar', { rapido: true });
    if (!v.automatica) return false;
    p.innerHTML = `<div class="caja">${cabeceraCaja('Actualizando a la versión ' + esc(v.version))}<p style="margin:0;line-height:1.5">La app se cerrará y se volverá a abrir sola en unos segundos.</p></div>`;
    await inv('act_instalar_cliente');
    return true;
  } catch (e) { console.warn('Actualizaciones:', e.message); return false; }
}

async function arrancar() {
  if (await actualizarAlAbrir()) return;
  estadoApp = await inv('estado');
  D.version = estadoApp.version;
  const p = $('#pantalla');
  if (!estadoApp.servidor) return pantallaServidor(p);
  if (estadoApp.huella_nueva) return pantallaHuella(p, estadoApp.servidor, estadoApp.huella_nueva, true);
  if (estadoApp.sesion) return entrar();
  if (!estadoApp.info) return pantallaSinServidor(p);
  pantallaLogin(p);
}

const cabeceraCaja = (sub) => `<div class="logo"><img src="logo.png" alt=""><div><h1>Inventario</h1><div class="muted">${sub}</div></div></div>`;
const mostrar = (p) => { p.classList.remove('hidden'); $('#app').classList.add('hidden'); };

function pantallaServidor(p, error = '') {
  mostrar(p);
  p.innerHTML = `<div class="caja ancha">${cabeceraCaja('Conectar con el servidor')}
    <p style="margin:0;line-height:1.5">Escribe la dirección del <b>servidor del inventario</b>. La encontrarás en la consola del servidor (pestaña «Estado»); suele ser algo como <span class="mono">https://servidor:8443</span>.</p>
    <label class="f"><span>Dirección del servidor</span><input type="text" id="url" value="${esc(estadoApp.servidor_sugerido || 'https://')}" spellcheck="false"></label>
    <div class="err" id="err">${esc(error)}</div>
    <div class="row"><button class="btn pri grow" id="conectar">Conectar</button></div></div>`;
  const u = $('#url'); u.focus(); u.setSelectionRange(u.value.length, u.value.length);
  const ir = async () => {
    $('#conectar').disabled = true; $('#err').textContent = '';
    try {
      const r = await inv('conectar', { url: u.value });
      if (r.confiable) { await inv('aceptar_servidor', { url: r.url, huella: r.huella }); await arrancar(); }
      else pantallaHuella(p, r.url, r.huella, false, r.info);
    } catch (e) { $('#err').textContent = e.message; }
    finally { const b = $('#conectar'); if (b) b.disabled = false; }
  };
  $('#conectar').onclick = ir;
  u.addEventListener('keydown', (e) => { if (e.key === 'Enter') ir(); });
}

function pantallaHuella(p, url, huella, cambiada, info) {
  mostrar(p);
  p.innerHTML = `<div class="caja ancha">${cabeceraCaja(cambiada ? 'El certificado del servidor ha cambiado' : 'Confirma el servidor')}
    ${cambiada ? '<div class="err">El servidor presenta un certificado distinto del que este puesto conocía. Si el administrador lo ha cambiado, acéptalo; si no, avisa a IT antes de continuar.</div>' : ''}
    <p style="margin:0;line-height:1.5">El servidor <span class="mono">${esc(url)}</span>${info?.equipo ? ` (${esc(info.equipo)})` : ''} usa un certificado propio. Comprueba que esta huella coincide con la que muestra la consola del servidor:</p>
    <div class="mono" style="padding:10px;background:#f3f5fa;border-radius:8px;overflow-wrap:anywhere;font-size:12.5px">${esc(huella)}</div>
    <div class="err" id="err"></div>
    <div class="row"><button class="btn" id="otro">Otro servidor</button><button class="btn pri grow" id="ok">Coincide: confiar en este servidor</button></div></div>`;
  $('#otro').onclick = async () => { await inv('olvidar_servidor').catch(() => {}); estadoApp.servidor_sugerido = url; pantallaServidor(p); };
  $('#ok').onclick = async () => {
    try { await inv('aceptar_servidor', { url, huella }); await arrancar(); } catch (e) { $('#err').textContent = e.message; }
  };
}

function pantallaSinServidor(p) {
  mostrar(p);
  p.innerHTML = `<div class="caja ancha">${cabeceraCaja('Sin conexión con el servidor')}
    <p style="margin:0;line-height:1.5">No se puede conectar con <span class="mono">${esc(estadoApp.servidor)}</span>.</p>
    <div class="err">${esc(estadoApp.error || '')}</div>
    <div class="row"><button class="btn" id="otro">Cambiar de servidor</button><button class="btn pri grow" id="reint">Reintentar</button></div></div>`;
  $('#reint').onclick = () => arrancar().catch(e => toast(e.message, 'error'));
  $('#otro').onclick = async () => { estadoApp.servidor_sugerido = estadoApp.servidor; await inv('olvidar_servidor'); pantallaServidor(p); };
}

function pantallaLogin(p, error = '') {
  mostrar(p);
  const info = estadoApp.info || {};
  const modos = [
    ...(info.sso ? [['windows', '🪟 Windows']] : []),
    ...(info.ad ? [['ad', '🏢 Directorio Activo']] : []),
    ['local', '👤 Usuario local'],
  ];
  let modo = localStorage.modoAcceso && modos.some(m => m[0] === localStorage.modoAcceso) ? localStorage.modoAcceso : modos[0][0];
  const cuentaWin = estadoApp.usuario_windows || '';
  p.innerHTML = `<div class="caja">${cabeceraCaja('Inicia sesión' + (info.empresa ? ' · ' + esc(info.empresa) : ''))}
    ${modos.length > 1 ? `<div class="chips" id="modos" style="margin-bottom:4px">${modos.map(([k, l]) => `<span class="chip" data-m="${k}">${l}</span>`).join('')}</div>` : ''}
    <div id="zona"></div>
    <div class="err" id="err">${esc(error)}</div>
    <div class="small muted row">Servidor: <span class="mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(estadoApp.servidor)}">${esc(estadoApp.servidor)}</span><a class="right" id="otra">Cambiar</a></div></div>`;
  const pintar = () => {
    $$('[data-m]', p).forEach(c => { const s = c.dataset.m === modo; c.classList.toggle('on', s); c.style.background = s ? '#2f5bd3' : ''; });
    const z = $('#zona');
    if (modo === 'windows') {
      z.innerHTML = `<p style="line-height:1.5;margin:10px 0">Entra con tu sesión de Windows, sin escribir la contraseña.</p>
        <button class="btn pri" id="entrar" style="width:100%">Entrar como ${esc(cuentaWin || 'tu usuario de Windows')}</button>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="auto" ${localStorage.ssoAuto !== '0' ? 'checked' : ''}> Entrar automáticamente al abrir la app</label>`;
      $('#auto').onchange = (e) => (localStorage.ssoAuto = e.target.checked ? '1' : '0');
    } else {
      const ult = modo === 'ad' ? localStorage.ultimoAd : localStorage.ultimoLogin;
      z.innerHTML = `<label class="f"><span>${modo === 'ad' ? `Usuario del dominio${info.dominio ? ' ' + esc(info.dominio) : ''}` : 'Usuario'}</span><input type="text" id="lu" value="${esc(ult || (modo === 'ad' ? cuentaWin.split('\\').pop() : '') || '')}" autocomplete="username"></label>
        <label class="f"><span>Contraseña</span><input type="password" id="lp" autocomplete="current-password"></label>
        <button class="btn pri" id="entrar" style="width:100%;margin-top:10px">Entrar</button>`;
      ($('#lu').value ? $('#lp') : $('#lu')).focus();
    }
    $('#entrar').onclick = ir;
  };
  const ir = async () => {
    const b = $('#entrar'); b.disabled = true; $('#err').textContent = '';
    try {
      if (modo === 'windows') await inv('sso');
      else {
        await inv('login', { modo, usuario: $('#lu').value, password: $('#lp').value });
        if (modo === 'ad') localStorage.ultimoAd = $('#lu').value.trim(); else localStorage.ultimoLogin = $('#lu').value.trim();
      }
      localStorage.modoAcceso = modo;
      sessionStorage.removeItem('salido');
      await entrar();
    } catch (e) { $('#err').textContent = e.message; $('#lp')?.select(); }
    finally { if (b.isConnected) b.disabled = false; }
  };
  on(p, '[data-m]', 'click', (e, c) => { modo = c.dataset.m; $('#err').textContent = ''; pintar(); });
  p.onkeydown = (e) => { if (e.key === 'Enter' && modo !== 'windows') ir(); };
  $('#otra').onclick = async () => { estadoApp.servidor_sugerido = estadoApp.servidor; await inv('olvidar_servidor'); pantallaServidor(p); };
  pintar();
  // acceso directo con Windows al abrir la app
  if (modo === 'windows' && localStorage.ssoAuto !== '0' && !sessionStorage.salido && !error) ir();
}

// ================= aplicación =================

async function entrar() {
  await recargar();
  $('#pantalla').classList.add('hidden');
  $('#pantalla').innerHTML = '';
  $('#app').classList.remove('hidden');
  $('#op-nombre').textContent = D.op.nombre;
  $('#op-rol').textContent = { superadmin: 'Súper Admin', admin: 'Admin' }[D.op.rol] || 'Usuario';
  $('#empresa-side').textContent = D.cfg.empresa_nombre || '';
  ir(localStorage.vista && VISTAS[localStorage.vista] ? localStorage.vista : 'inicio');
}

function pintarNav() {
  const venc = (D.t.prestamos || []).filter(p => p.estado === 'activo' && p.hasta < D.hoy).length;
  $('#navs').innerHTML = NAVS.filter(n => !n.ok || n.ok()).map(n => `<button class="nav ${n.k === actual ? 'on' : ''}" data-k="${n.k}"><span class="ic" style="background:${n.c}">${n.i}</span>${n.l}${n.k === 'prestamos' && venc ? `<span class="cnt" title="Préstamos vencidos">${venc}</span>` : ''}</button>`).join('');
}

export function ir(k, arg = null) {
  const n = NAVS.find(x => x.k === k);
  if (!n || (n.ok && !n.ok())) k = 'inicio';
  actual = k; argActual = arg;
  localStorage.vista = k;
  pintarNav();
  const v = $('#vista');
  v.scrollTop = 0;
  pintarVista();
}
acc.ir = ir;
acc.repintar = () => { const s = $('#vista').scrollTop; pintarVista(); $('#vista').scrollTop = s; };

function pintarVista() {
  // contenedor nuevo en cada repintado: así no se acumulan los manejadores de eventos
  const viejo = $('#vista'), v = viejo.cloneNode(false);
  viejo.replaceWith(v);
  try { VISTAS[actual].render(v, argActual); } catch (e) { console.error(e); $('#vista').innerHTML = `<div class="vacio">Error al pintar: ${esc(e.message)}</div>`; }
}

/** Vuelve a leer los datos y repinta la vista de fondo (las fichas abiertas se repintan solas). */
acc.refrescar = async () => {
  await recargar();
  pintarNav();
  const scroll = $('#vista').scrollTop;
  pintarVista();
  $('#vista').scrollTop = scroll;
  for (const f of [...FICHAS]) { try { f(); } catch (e) { console.error(e); } }
};

on($('#navs'), '.nav', 'click', (e, b) => ir(b.dataset.k));
$('#salir').onclick = async () => { await inv('logout'); sessionStorage.salido = '1'; location.reload(); };
$('#refrescar').onclick = async () => { await acc.refrescar(); toast('Datos actualizados'); };
$('#mi-cuenta').onclick = () => {
  const defs = [{ n: 'actual', l: 'Contraseña actual', t: 'password', req: true, c: 'c4' }, { n: 'nueva', l: 'Contraseña nueva', t: 'password', req: true, c: 'c2' }, { n: 'repite', l: 'Repítela', t: 'password', req: true, c: 'c2' }];
  modal({
    titulo: 'Cambiar mi contraseña', ancho: 460, cuerpo: `<div class="form">${form(defs)}</div>`,
    botones: [{ t: 'Cancelar' }, {
      t: 'Cambiar', cls: 'pri', fn: async (m) => {
        const v = leerForm(m.body, defs); if (!v) return false;
        if (v.nueva !== v.repite) { toast('Las contraseñas no coinciden', 'error'); return false; }
        await inv('cambiar_password', { actual: v.actual, nueva: v.nueva });
        toast('Contraseña cambiada');
      },
    }],
  });
};

// Enlaces externos (Freshdesk, webs de licencias...)
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-url]');
  if (a) { e.preventDefault(); e.stopPropagation(); abrirURL(a.dataset.url); }
}, true);

// Tooltips de gráficas y botones: data-tip
const tip = $('#tip');
document.addEventListener('mouseover', (e) => {
  const t = e.target.closest('[data-tip]');
  if (!t) { tip.classList.add('hidden'); return; }
  tip.innerHTML = t.dataset.tip;
  tip.classList.remove('hidden');
});
document.addEventListener('mousemove', (e) => {
  if (tip.classList.contains('hidden')) return;
  const w = tip.offsetWidth;
  tip.style.left = Math.min(e.clientX + 14, innerWidth - w - 10) + 'px';
  tip.style.top = (e.clientY + 16) + 'px';
});

// ================= búsqueda global =================

const q = $('#q'), res = $('#resultados');
let sel = 0;
function buscar() {
  const t = norm(q.value.trim());
  if (!t) { res.classList.add('hidden'); return; }
  const as = (D.t.activos || []).filter(a => norm([a.nombre, a.serial, a.codigo, a.marca, a.modelo, a.ticket].join(' ')).includes(t)).slice(0, 8);
  const ps = (D.t.personas || []).filter(p => norm([p.nombre, p.apellidos, p.usuario, p.email, p.departamento].join(' ')).includes(t)).slice(0, 6);
  const cifras = t.replace(/\D/g, '');
  const ss = (D.t.sims || []).filter(s => (cifras.length >= 3 && String(s.numero || '').replace(/\D/g, '').includes(cifras)) || norm(s.icc).includes(t)).slice(0, 5);
  const is = (D.t.impresoras || []).filter(x => norm([x.nombre, x.departamento, x.ip, x.modelo, x.serial, x.cola].join(' ')).includes(t)).slice(0, 5);
  const items = [
    ...ss.map(s => { const a = D.ix.activos.get(s.activo_id), p = D.ix.personas.get(s.activo_id ? a?.persona_id : s.persona_id); return `<div class="res" data-s="${s.id}"><span class="thumb">📶</span><div class="grow"><b>${esc(telefono(s.numero))}</b><div class="small muted">${a ? esc(a.nombre) : 'Sin equipo'}${p ? ' · ' + esc(nomPersona(p)) : ''}</div></div><span class="tag">Línea SIM</span></div>`; }),
    ...as.map(a => `<div class="res" data-a="${a.id}">${miniatura(a)}<div class="grow"><div><b>${esc(a.nombre)}</b> <span class="muted small">${esc(a.codigo || '')}</span></div><div class="small muted">${a.serial ? 'S/N ' + esc(a.serial) : ''} ${a.persona_id ? '· ' + esc(nomPersona(D.ix.personas.get(a.persona_id))) : ''}</div></div>${badgeEstado(a.estado)}</div>`),
    ...ps.map(p => `<div class="res" data-p="${p.id}">${avatar(p)}<div class="grow"><b>${esc(nomPersona(p))}</b><div class="small muted">${esc(p.usuario || '')} ${p.departamento ? '· ' + esc(p.departamento) : ''}</div></div>${p.activo ? '' : '<span class="tag">Baja</span>'}</div>`),
    ...is.map(x => `<div class="res" data-i="${x.id}"><span class="thumb">🖨️</span><div class="grow"><b>${esc(x.nombre)}</b><div class="small muted">${esc([x.departamento, x.ip].filter(Boolean).join(' · '))}</div></div><span class="tag">Impresora</span></div>`),
  ];
  // con varios resultados, la lista completa se ve filtrada en su pestaña
  const verEn = (k, l, i) => `<div class="res" data-ver="${k}" data-q="${esc(q.value.trim())}"><span class="thumb">${i}</span><div class="grow"><b>Ver todo lo que coincide en ${l}</b><div class="small muted">La lista se filtra con «${esc(q.value.trim())}»</div></div></div>`;
  if (as.length > 1) items.push(verEn('activos', 'Activos', '💻'));
  if (ps.length > 1) items.push(verEn('personas', 'Fichas de usuario', '👥'));
  if (ss.length > 1) items.push(verEn('sims', 'Tarjetas SIM', '📶'));
  if (is.length > 1) items.push(verEn('impresoras', 'Impresoras', '🖨️'));
  res.innerHTML = items.length ? items.join('') : '<div class="muted" style="padding:10px">Sin resultados</div>';
  sel = 0; marcar();
  res.classList.remove('hidden');
}
function marcar() { $$('.res', res).forEach((r, i) => r.classList.toggle('sel', i === sel)); }
function elegir(r) {
  if (!r) return;
  res.classList.add('hidden'); q.value = '';
  if (r.dataset.ver) { acc.ir(r.dataset.ver, { q: r.dataset.q }); return; }
  if (r.dataset.a) acc.abrirActivo(+r.dataset.a); else if (r.dataset.i) acc.abrirImpresora(+r.dataset.i); else if (r.dataset.s) acc.abrirSim(+r.dataset.s); else acc.abrirPersona(+r.dataset.p);
}
q.addEventListener('input', buscar);
q.addEventListener('focus', buscar);
q.addEventListener('keydown', (e) => {
  const rs = $$('.res', res);
  if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, rs.length - 1); marcar(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); marcar(); e.preventDefault(); }
  else if (e.key === 'Enter') elegir(rs[sel]);
  else if (e.key === 'Escape') { res.classList.add('hidden'); q.blur(); }
});
on(res, '.res', 'mousedown', (e, r) => { e.preventDefault(); elegir(r); });
q.addEventListener('blur', () => setTimeout(() => res.classList.add('hidden'), 150));
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); q.focus(); q.select(); }
  if (e.key === 'Escape') { const capas = $$('.capa'); if (capas.length) capas[capas.length - 1].querySelector('.x')?.click(); }
});

// Cada minuto, si no hay nada abierto, recoge los cambios de los demás puestos
setInterval(async () => {
  if (!D.op || $$('.capa').length || document.activeElement?.matches('input,textarea,select')) return;
  try {
    await acc.refrescar();
  } catch { /* sin conexión con el servidor: se reintenta (si la sesión caducó, inv recarga) */ }
}, 60000);

// Con la app abierta, busca versiones nuevas cada 6 horas y avisa; se instalan al volver a abrirla
setInterval(() => ayuda.avisarSiHay(), 6 * 3600 * 1000);

arrancar().catch(e => { $('#pantalla').innerHTML = `<div class="caja"><h2>No se pudo arrancar</h2><p>${esc(e.message)}</p></div>`; });
