// Consola web del servidor de Inventario (solo Súper Admin).
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let token = sessionStorage.getItem('token') || '';
let vista = 'estado';
let E = null; // estado del servidor

async function api(ruta, cuerpo, metodo) {
  const r = await fetch('/api/' + ruta, {
    method: metodo || (cuerpo === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const t = await r.text();
  const v = t ? JSON.parse(t) : null;
  if (r.status === 401) { token = ''; sessionStorage.removeItem('token'); pintarLogin(v && v.error); throw new Error(v && v.error || 'Sesión caducada'); }
  if (!r.ok) throw new Error((v && v.error) || r.statusText);
  return v;
}

function aviso(m, mal) {
  const a = $('#aviso');
  a.textContent = m; a.className = 'ver' + (mal ? ' mal' : '');
  clearTimeout(a._t); a._t = setTimeout(() => (a.className = ''), mal ? 6000 : 2800);
}
async function accion(boton, f, ok) {
  if (boton) boton.disabled = true;
  try { const r = await f(); if (ok) aviso(typeof ok === 'function' ? ok(r) : ok); return r; }
  catch (e) { aviso(e.message, true); }
  finally { if (boton) boton.disabled = false; }
}
const tam = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const ROLES = { superadmin: 'Súper Admin', admin: 'Admin', personalizado: 'Usuario', sin_acceso: 'Sin acceso' };
const chipRol = (r) => r ? `<span class="chip ${r === 'superadmin' ? 'sa' : r === 'admin' ? 'adm' : r === 'sin_acceso' ? 'off' : ''}">${ROLES[r] || esc(r)}</span>` : '<span class="chip off">Sin acceso</span>';
const cab = (sub) => `<div class="logo"><img src="/admin/logo.png" alt=""><div><h1>Inventario</h1><div class="muted">${sub}</div></div></div>`;

// ---------- arranque ----------

async function iniciar() {
  try {
    E = await api('admin/estado');
  } catch (e) { return; }
  if (E.necesita_admin) return pintarPrimerAdmin();
  pintarMarco();
}

function pintarLogin(error) {
  api('info').then((i) => {
    $('#app').innerHTML = `<div class="caja">${cab('Consola del servidor' + (i.equipo ? ' · ' + esc(i.equipo) : ''))}
      ${error ? `<div class="alerta mal">${esc(error)}</div>` : ''}
      <form id="f">
        ${i.ad ? `<label>Tipo de cuenta</label><select name="modo"><option value="local">Usuario local</option><option value="ad">Directorio Activo${i.dominio ? ' (' + esc(i.dominio) + ')' : ''}</option></select>` : ''}
        <label>Usuario</label><input name="usuario" autocomplete="username" required autofocus>
        <label>Contraseña</label><input name="password" type="password" autocomplete="current-password" required>
        <div class="sep"></div><button class="b" style="width:100%">Entrar</button>
        <p class="muted" style="font-size:12px">Solo pueden entrar los Súper Admin.</p>
      </form></div>`;
    $('#f').onsubmit = async (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      await accion(ev.submitter, async () => {
        const r = await api('login', { modo: d.modo || 'local', usuario: d.usuario, password: d.password, equipo: 'consola web' });
        if (r.operador.rol !== 'superadmin') { token = r.token; await api('logout', {}); token = ''; throw new Error('La consola del servidor es solo para Súper Admin'); }
        token = r.token; sessionStorage.setItem('token', token);
        iniciar();
      });
    };
  });
}

function pintarPrimerAdmin() {
  $('#app').innerHTML = `<div class="caja">${cab('Primera puesta en marcha')}
    ${E.local ? `<p>Crea el primer <b>Súper Admin</b> (usuario local). Después podrás conectar el Directorio Activo y dar acceso a más personas.</p>
    <form id="f"><div class="rejilla" style="grid-template-columns:1fr 1fr">
      <div><label>Nombre</label><input name="nombre" required></div><div><label>Apellidos</label><input name="apellidos"></div></div>
      <label>Correo</label><input name="email" type="email">
      <label>Usuario</label><input name="login" required autocomplete="username">
      <label>Contraseña</label><input name="password" type="password" required minlength="4" autocomplete="new-password">
      <div class="sep"></div><button class="b" style="width:100%">Crear y entrar</button></form>`
      : `<div class="alerta">Todavía no hay ningún Súper Admin. Por seguridad, el primero se crea desde el propio servidor: abre <b>https://localhost:${location.port || 443}/admin</b> en él.</div>`}
  </div>`;
  const f = $('#f');
  if (f) f.onsubmit = async (ev) => {
    ev.preventDefault();
    await accion(ev.submitter, async () => {
      const r = await api('admin/primer_admin', Object.fromEntries(new FormData(f)));
      token = r.token; sessionStorage.setItem('token', token); iniciar();
    }, 'Súper Admin creado');
  };
}

const VISTAS = [
  ['estado', '📊', 'Estado'],
  ['usuarios', '👥', 'Usuarios y permisos'],
  ['ad', '🏢', 'Directorio Activo'],
  ['servidor', '⚙️', 'Servidor y certificado'],
  ['copias', '💾', 'Copias de seguridad'],
  ['actualizacion', '⬆️', 'Actualizaciones'],
  ['registro', '📜', 'Registro'],
];

function pintarMarco() {
  $('#app').innerHTML = `<div class="marco"><nav>${cab('<span style="color:#8c97bd">Consola del servidor</span>')}
    ${VISTAS.map(([k, ic, t]) => `<button data-v="${k}" class="${k === vista ? 'on' : ''}"><span>${ic}</span>${t}</button>`).join('')}
    <div class="pie">${esc(E.operador.nombre)}<br>v${esc(E.version)} · ${esc(E.equipo)}<br><a href="#" id="salir" style="color:#aab4dc">Cerrar sesión</a></div>
  </nav><main id="vista"></main></div>`;
  $('nav').onclick = (ev) => {
    const b = ev.target.closest('button[data-v]'); if (!b) return;
    vista = b.dataset.v; pintarMarco();
  };
  $('#salir').onclick = async (ev) => { ev.preventDefault(); await api('logout', {}).catch(() => {}); token = ''; sessionStorage.removeItem('token'); pintarLogin(); };
  ({ estado: vEstado, usuarios: vUsuarios, ad: vAd, servidor: vServidor, copias: vCopias, actualizacion: vActualizacion, registro: vRegistro })[vista]();
}

async function refrescarEstado() { E = await api('admin/estado'); }

// ---------- estado ----------

async function vEstado() {
  await refrescarEstado();
  const host = location.hostname;
  $('#vista').innerHTML = `<h2>Estado</h2>
    <div class="kpis">
      <div class="kpi"><b class="estado-ok">● En marcha</b><span>Servicio HTTPS en el puerto ${E.puerto}</span></div>
      <div class="kpi"><b>${E.sesiones.length}</b><span>sesiones abiertas</span></div>
      <div class="kpi"><b>${E.activos}</b><span>activos</span></div>
      <div class="kpi"><b>${E.personas}</b><span>fichas de usuario</span></div>
      <div class="kpi"><b>${tam(E.tam_db)}</b><span>base de datos</span></div>
    </div>
    <div class="panel"><h3>Conectar los clientes</h3>
      <p>En la app de escritorio, al arrancar por primera vez, escribe la dirección del servidor:</p>
      <p class="mono" style="font-size:15px">https://${esc(host)}:${E.puerto}</p>
      ${E.cert_propio ? `<p class="muted">El certificado es propio del servidor (autofirmado). La app mostrará esta huella para confirmarla una sola vez:</p>` : '<p class="muted">Huella del certificado instalado:</p>'}
      <p class="mono">${esc(E.huella)}</p>
      <p class="muted">Datos: <span class="mono">${esc(E.datos)}</span> · última copia: ${esc(E.copia_ultima || 'ninguna todavía')}</p>
    </div>
    <div class="panel"><h3>Sesiones abiertas</h3>
      ${E.sesiones.length ? `<table><tr><th>Persona</th><th>Acceso</th><th>Equipo / IP</th><th>Desde</th><th>Inactiva</th><th></th></tr>
      ${E.sesiones.map((s) => `<tr><td>${esc(s.persona)}${s.propia ? ' <span class="chip">tú</span>' : ''}</td><td><span class="chip ${s.origen === 'local' ? 'local' : 'ad'}">${esc(s.origen)}</span></td>
        <td>${esc(s.equipo || '')} <span class="muted">${esc(s.ip)}</span></td><td>${esc(s.desde)}</td><td>${s.inactiva_min} min</td>
        <td>${s.propia ? '' : `<button class="b rojo peq" data-cerrar="${esc(s.id)}">Cerrar</button>`}</td></tr>`).join('')}</table>` : '<p class="muted">Nadie conectado.</p>'}
    </div>`;
  $('#vista').onclick = async (ev) => {
    const b = ev.target.closest('[data-cerrar]'); if (!b) return;
    await accion(b, () => api('admin/sesiones/cerrar', { id: b.dataset.cerrar }), 'Sesión cerrada');
    vEstado();
  };
}

// ---------- usuarios ----------

let U = null;
async function vUsuarios() {
  U = await api('admin/usuarios');
  const filas = U.usuarios;
  $('#vista').innerHTML = `<div class="fila" style="justify-content:space-between"><h2>Usuarios y permisos</h2>
      <button class="b" id="nuevo">＋ Usuario local</button></div>
    <div class="panel">
      <p class="muted" style="margin-top:0">Personas que pueden entrar en la app: usuarios locales (con contraseña del inventario) y cuentas del Directorio Activo.
      A las cuentas del AD se les da el rol según sus grupos en cada inicio de sesión, salvo que aquí se fijen a mano.
      Para dar acceso local a una ficha que ya existe, usa en la app <b>Ajustes → Quién entra en la app → ＋ Dar acceso…</b>.</p>
      <input id="buscar" placeholder="Buscar…" style="max-width:280px;margin-bottom:10px">
      <table id="tabla"><thead><tr><th>Nombre</th><th>Cuenta</th><th>Rol</th><th>Permisos</th><th>Último acceso</th><th></th></tr></thead><tbody></tbody></table>
    </div>`;
  const pintar = () => {
    const q = $('#buscar').value.toLowerCase();
    $('#tabla tbody').innerHTML = filas.filter((u) => !q || `${u.nombre} ${u.apellidos} ${u.login} ${u.ad_sam} ${u.departamento}`.toLowerCase().includes(q)).map((u) => {
      const ad = u.origen === 'ad';
      const rol = u.rol && (ad || u.tiene_pass) ? u.rol : null;
      const ps = rol === 'superadmin' ? 'Todo' : rol ? (JSON.parse(u.permisos || '[]').length + ' de ' + U.permisos.length) : '';
      return `<tr style="${u.activo ? '' : 'opacity:.55'}"><td><b>${esc(u.nombre)} ${esc(u.apellidos || '')}</b><div class="muted" style="font-size:12px">${esc(u.departamento || '')}${u.activo ? '' : ' · de baja'}</div></td>
        <td><span class="chip ${ad ? 'ad' : 'local'}">${ad ? 'AD' : 'Local'}</span> <span class="mono">${esc(ad ? u.ad_sam : u.login || '')}</span></td>
        <td>${chipRol(rol)}${ad ? (u.permisos_manual ? ' <span class="chip">a mano</span>' : ' <span class="chip">por grupos</span>') : ''}</td>
        <td class="muted">${ps}</td><td class="muted">${esc(u.ultimo_acceso || '—')}</td>
        <td><button class="b sec peq" data-id="${u.id}">Editar</button></td></tr>`;
    }).join('') || '<tr><td colspan="6" class="muted">Sin resultados</td></tr>';
  };
  pintar();
  $('#buscar').oninput = pintar;
  $('#tabla').onclick = (ev) => { const b = ev.target.closest('[data-id]'); if (b) editarUsuario(filas.find((u) => u.id == b.dataset.id)); };
  $('#nuevo').onclick = () => editarUsuario(null);
}

function casillas(sel) {
  return `<div class="permisos">${U.permisos.map(([k, n]) => `<label class="check"><input type="checkbox" name="p" value="${k}" ${sel.includes(k) ? 'checked' : ''}>${esc(n)}</label>`).join('')}</div>`;
}

function modal(html, alPintar) {
  const v = document.createElement('div');
  v.className = 'velo'; v.innerHTML = `<div class="modal">${html}</div>`;
  document.body.appendChild(v);
  v.onclick = (ev) => { if (ev.target === v || ev.target.closest('[data-cerrar-modal]')) v.remove(); };
  alPintar(v);
  return v;
}

function editarUsuario(u) {
  const nuevo = !u;
  const ad = u && u.origen === 'ad';
  const permisos = u ? JSON.parse(u.permisos || '[]') : [...U.permisos_admin];
  const rol = u ? (u.rol || 'sin_acceso') : 'admin';
  modal(`<h2>${nuevo ? 'Nuevo usuario local' : esc(u.nombre + ' ' + (u.apellidos || ''))}</h2>
    <form id="fu">
      ${nuevo ? `<div class="rejilla" style="grid-template-columns:1fr 1fr"><div><label>Nombre</label><input name="nombre" required></div><div><label>Apellidos</label><input name="apellidos"></div></div>
        <label>Correo</label><input name="email" type="email">` : ''}
      ${ad ? `<p class="muted">Cuenta del Directorio Activo <span class="mono">${esc(u.ad_sam)}</span>.</p>
        <label class="check"><input type="checkbox" name="manual" ${u.permisos_manual ? 'checked' : ''}> Fijar los permisos a mano (no usar los grupos del AD)</label>`
        : `<label>Usuario de acceso</label><input name="login" value="${esc(u ? u.login || '' : '')}" ${nuevo ? 'required' : ''} autocomplete="off" placeholder="${nuevo ? '' : 'vacío = quitar el acceso'}">
        <label>${nuevo || !u.tiene_pass ? 'Contraseña' : 'Nueva contraseña (vacío = no cambiar)'}</label><input name="password" type="password" ${nuevo ? 'required minlength="4"' : ''} autocomplete="new-password">`}
      <div id="zona-rol">
        <label>Rol</label><select name="rol">${Object.entries(ROLES).filter(([k]) => !nuevo || k !== 'sin_acceso').map(([k, n]) => `<option value="${k}" ${k === rol ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <div id="zona-permisos"><label>Permisos</label>${casillas(permisos)}</div>
      </div>
      <div class="sep"></div><div class="fila fin"><button type="button" class="b sec" data-cerrar-modal>Cancelar</button><button class="b">Guardar</button></div>
    </form>`, (v) => {
    const f = $('#fu', v);
    const ajustar = () => {
      const r = f.rol.value;
      $('#zona-rol', v).style.display = ad && !f.manual.checked ? 'none' : '';
      $('#zona-permisos', v).style.display = r === 'personalizado' || r === 'admin' ? '' : 'none';
      f.querySelectorAll('[name=p]').forEach((c) => { c.disabled = r === 'admin'; if (r === 'admin') c.checked = U.permisos_admin.includes(c.value); });
    };
    f.rol.onchange = ajustar; if (f.manual) f.manual.onchange = ajustar; ajustar();
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      const ps = [...f.querySelectorAll('[name=p]:checked')].map((c) => c.value);
      await accion(ev.submitter, async () => {
        if (nuevo) await api('admin/usuario_local', { ...d, permisos: ps });
        else await api('admin/acceso', { personaId: u.id, login: d.login ?? null, password: d.password || null, rol: d.rol, permisos: ps, manual: ad ? !!f.manual.checked : true });
        v.remove(); vUsuarios();
      }, 'Guardado');
    };
  });
}

// ---------- Directorio Activo ----------

async function vAd() {
  const c = await api('admin/ad');
  const campo = (k, t, extra = '') => `<div><label>${t}</label><input name="${k}" value="${esc(c[k] ?? '')}" ${extra}></div>`;
  $('#vista').innerHTML = `<h2>Directorio Activo</h2>
  <form id="fad">
    <div class="panel"><h3>Conexión</h3>
      <label class="check"><input type="checkbox" name="activo" ${c.activo ? 'checked' : ''}> Permitir el acceso con cuentas del Directorio Activo</label>
      <div class="fila"><input id="dom" value="${esc(c.dns_equipo || '')}" placeholder="empresa.local" style="max-width:260px"><button type="button" class="b sec" id="detectar">🔍 Detectar dominio y controladores</button></div>
      <div id="detectado" style="margin-top:10px"></div>
      <div class="rejilla">
        ${campo('servidor', 'Controladores de dominio (separados por coma)', `placeholder="dc01.${esc((c.dns_equipo || 'empresa.local').toLowerCase())}"`)}
        <div><label>Seguridad</label><select name="seguridad">
          <option value="ninguna" ${c.seguridad === 'ninguna' ? 'selected' : ''}>LDAP sin cifrar (389)</option>
          <option value="starttls" ${c.seguridad === 'starttls' ? 'selected' : ''}>LDAP + StartTLS (389)</option>
          <option value="ldaps" ${c.seguridad === 'ldaps' ? 'selected' : ''}>LDAPS (636)</option></select></div>
        ${campo('puerto', 'Puerto (vacío = el de siempre)', 'inputmode="numeric"')}
        ${campo('base_dn', 'DN base', `placeholder="DC=${esc((c.dns_equipo || 'empresa.local').toLowerCase().split('.').join(',DC='))}"`)}
        ${campo('dominio', 'Dominio NetBIOS (para el acceso con Windows)', `placeholder="${esc(c.dominio_equipo || 'EMPRESA')}"`)}
      </div>
      <label class="check"><input type="checkbox" name="ignorar_cert" ${c.ignorar_cert ? 'checked' : ''}> No comprobar el certificado del controlador (solo si no tiene uno de la CA del dominio)</label>
      <h3 style="margin-top:16px">Cuenta de servicio (solo lectura)</h3>
      <div class="rejilla">
        ${campo('bind_usuario', 'Usuario', 'placeholder="EMPRESA\\svc_inventario o svc_inventario@empresa.local" autocomplete="off"')}
        <div><label>Contraseña ${c.bind_pass_puesta ? '(guardada; vacío = no cambiar)' : ''}</label><input name="bind_pass" type="password" autocomplete="new-password"></div>
      </div>
      <label class="check"><input type="checkbox" name="sso" ${c.sso ? 'checked' : ''}> Acceso automático con la sesión de Windows (sin escribir contraseña)</label>
      <p class="muted" style="font-size:12.5px">Para el acceso automático el servidor debe estar en el dominio. Usa Kerberos si los clientes se conectan por el nombre del servidor y NTLM si no.</p>
    </div>

    <div class="panel"><h3>Grupos del AD → rol en el inventario</h3>
      <p class="muted" style="margin-top:0">Quien no esté en ninguno de estos grupos (directa o indirectamente) no puede entrar, salvo que se le fijen los permisos a mano en «Usuarios y permisos». Elige los grupos de la lista o escribe su nombre o su DN completo.</p>
      <div class="fila" style="margin-bottom:8px"><button type="button" class="b sec" id="ver-grupos">🔍 Detectar grupos de seguridad</button><input id="filtro-grupos" placeholder="Filtrar grupos…" style="max-width:280px;display:none"></div>
      <div id="grupos" style="max-height:320px;overflow:auto;margin-bottom:14px"></div>
      <div id="mapeos"></div>
      <button type="button" class="b sec peq" id="mas">＋ Añadir grupo</button>
    </div>

    <div class="panel"><h3>Sincronización de fichas de usuario</h3>
      <p class="muted" style="margin-top:0">Crea y actualiza las fichas de usuario con los datos del AD (nombre, correo, departamento, cargo y teléfono). Las cuentas deshabilitadas pasan a baja <b>sin tocar sus equipos</b>; si vuelven a habilitarse se reactivan.</p>
      <label class="check"><input type="checkbox" name="sync_activo" ${c.sync_activo ? 'checked' : ''}> Sincronizar automáticamente</label>
      <div class="rejilla">
        ${campo('ou_sync', 'OU de usuarios (vacío = todo el DN base)', 'placeholder="OU=Usuarios,DC=empresa,DC=local"')}
        ${campo('filtro', 'Filtro LDAP adicional (opcional)', 'placeholder="(memberOf=CN=Plantilla,OU=Grupos,DC=empresa,DC=local)"')}
        ${campo('sync_minutos', 'Cada cuántos minutos', 'inputmode="numeric"')}
      </div>
      <label class="check"><input type="checkbox" name="sync_bajas" ${c.sync_bajas ? 'checked' : ''}> Dar de baja las fichas de cuentas deshabilitadas</label>
      <p class="muted">Última sincronización: ${esc(c.sync_ultima || 'nunca')}</p>
    </div>
    <div class="fila fin" style="margin-bottom:18px"><button class="b">Guardar</button></div>
  </form>

  <div class="panel"><h3>Probar</h3>
    <div class="fila"><input id="pusuario" placeholder="Usuario para comprobar sus grupos (opcional)" style="max-width:320px">
      <button class="b sec" id="probar">Probar conexión</button><button class="b sec" id="sinc">Sincronizar ahora</button></div>
    <div id="resultado" style="margin-top:12px"></div>
  </div>`;

  const mapeos = $('#mapeos');
  const filaMapeo = (m = { grupo: '', rol: 'admin', permisos: [] }) => {
    const d = document.createElement('div');
    d.className = 'mapeo';
    d.innerHTML = `<input class="g" value="${esc(m.grupo)}" placeholder="GG_Inventario_Admin">
      <select class="r">${['superadmin', 'admin', 'personalizado'].map((k) => `<option value="${k}" ${k === m.rol ? 'selected' : ''}>${ROLES[k]}</option>`).join('')}</select>
      <button type="button" class="b rojo peq">Quitar</button>
      <div class="ps" style="grid-column:1/-1;display:none;padding:4px 0 10px">${U ? '' : ''}</div>`;
    d._permisos = m.permisos || [];
    const ps = $('.ps', d);
    const ver = () => {
      if ($('.r', d).value === 'personalizado') {
        ps.style.display = '';
        ps.innerHTML = `<div class="permisos">${PERMISOS.map(([k, n]) => `<label class="check"><input type="checkbox" value="${k}" ${d._permisos.includes(k) ? 'checked' : ''}>${esc(n)}</label>`).join('')}</div>`;
      } else ps.style.display = 'none';
    };
    $('.r', d).onchange = ver; ver();
    ps.onchange = () => (d._permisos = [...ps.querySelectorAll('input:checked')].map((x) => x.value));
    $('button', d).onclick = () => d.remove();
    mapeos.appendChild(d);
  };
  const PERMISOS = (U || (U = await api('admin/usuarios'))).permisos;
  c.grupos.forEach((m) => filaMapeo(m));
  $('#mas').onclick = () => filaMapeo();

  // ---- detección del dominio ----
  const fad = $('#fad');
  const conexion = (d) => !d.responde ? '<span class="estado-mal">no responde</span>' : d.cert_valido ? '<span class="estado-ok">cifrada</span>'
    : d.cifrado ? 'cifrada, certificado no válido' : '<span class="estado-mal">solo sin cifrar</span>';
  const detectar = async (boton) => {
    const zona = $('#detectado');
    zona.innerHTML = '<p class="muted">Buscando controladores…</p>';
    const r = await accion(boton, () => api('admin/ad/detectar', { dominio: $('#dom').value, servidores: fad.servidor.value }));
    if (!r) { zona.innerHTML = ''; return; }
    const ya = fad.servidor.value.toLowerCase().split(/[,;\s]+/).filter(Boolean);
    const marcado = (d) => ya.length ? ya.includes(d.nombre) : d.propuesto;
    zona.innerHTML = `<table><tr><th></th><th>Controlador</th><th>Conexión</th></tr>${r.controladores.map((d) => `<tr>
        <td><input type="checkbox" style="width:auto" value="${esc(d.nombre)}" ${marcado(d) ? 'checked' : ''} ${d.responde ? '' : 'disabled'}></td><td class="mono">${esc(d.nombre)}</td><td>${conexion(d)}</td></tr>`).join('')}</table>
      ${r.seguridad === 'ninguna' ? '<div class="alerta mal" style="margin-top:10px">Ningún controlador admite conexión cifrada: las contraseñas viajarían sin cifrar por la red. Instala un certificado en los controladores antes de usarlo en producción.</div>'
        : r.ignorar_cert ? '<div class="alerta" style="margin-top:10px">La conexión va cifrada, pero el certificado del controlador no se puede validar (caducado o de una CA desconocida). Conviene renovarlo y desmarcar «No comprobar el certificado».</div>' : ''}
      <p class="muted">Los controladores sin cifrado no sirven mientras la seguridad sea LDAPS o StartTLS. Repasa los datos de abajo y pulsa <b>Guardar</b>.</p>`;
    const poner = () => (fad.servidor.value = [...zona.querySelectorAll('input:checked')].map((x) => x.value).join(', '));
    zona.onchange = poner; poner();
    fad.base_dn.value = r.base_dn; fad.dominio.value = r.dominio; fad.seguridad.value = r.seguridad;
    fad.ignorar_cert.checked = r.ignorar_cert; fad.puerto.value = '';
  };
  $('#detectar').onclick = (ev) => detectar(ev.target);
  if (!c.servidor && c.dns_equipo) detectar();

  // ---- grupos de seguridad ----
  let grupos = [];
  const pintarGrupos = () => {
    const q = $('#filtro-grupos').value.toLowerCase();
    const enUso = new Set([...mapeos.children].map((x) => $('.g', x).value.trim().toLowerCase()));
    const v = grupos.filter((g) => !q || `${g.nombre} ${g.descripcion} ${g.dn}`.toLowerCase().includes(q));
    $('#grupos').innerHTML = `<table><tr><th>Grupo (${v.length} de ${grupos.length})</th><th>Ámbito</th><th></th></tr>${v.map((g) => `<tr>
      <td title="${esc(g.dn)}"><b>${esc(g.nombre)}</b><div class="muted" style="font-size:12px">${esc(g.descripcion)}</div></td><td class="muted">${esc(g.ambito)}</td>
      <td>${enUso.has(g.dn.toLowerCase()) || enUso.has(g.nombre.toLowerCase()) ? '<span class="chip adm">añadido</span>' : `<button type="button" class="b sec peq" data-dn="${esc(g.dn)}">Dar permisos</button>`}</td></tr>`).join('')}</table>`;
  };
  const cargarGrupos = async (boton) => {
    const r = await accion(boton, () => api('admin/ad/grupos'));
    if (!r || !$('#grupos')) return;
    grupos = r; $('#filtro-grupos').style.display = ''; pintarGrupos();
  };
  $('#ver-grupos').onclick = (ev) => cargarGrupos(ev.target);
  $('#filtro-grupos').oninput = pintarGrupos;
  $('#filtro-grupos').onkeydown = (ev) => { if (ev.key === 'Enter') ev.preventDefault(); };
  $('#grupos').onclick = (ev) => {
    const b = ev.target.closest('[data-dn]'); if (!b) return;
    filaMapeo({ grupo: b.dataset.dn, rol: 'personalizado', permisos: [] }); pintarGrupos();
    aviso('Grupo añadido abajo: elige sus permisos y pulsa Guardar');
  };
  mapeos.addEventListener('click', () => { if (grupos.length) pintarGrupos(); });
  if (c.activo && c.servidor && c.bind_pass_puesta) cargarGrupos();

  $('#fad').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const d = {};
    for (const k of ['servidor', 'puerto', 'seguridad', 'base_dn', 'dominio', 'bind_usuario', 'bind_pass', 'ou_sync', 'filtro', 'sync_minutos']) d[k] = f[k].value;
    for (const k of ['activo', 'ignorar_cert', 'sso', 'sync_activo', 'sync_bajas']) d[k] = f[k].checked;
    d.grupos = [...mapeos.children].map((x) => ({ grupo: $('.g', x).value.trim(), rol: $('.r', x).value, permisos: $('.r', x).value === 'personalizado' ? x._permisos : [] })).filter((m) => m.grupo);
    const g = await accion(ev.submitter, () => api('admin/ad', d), 'Configuración del AD guardada');
    if (g) f.bind_pass.value = '';
  };
  const res = $('#resultado');
  $('#probar').onclick = async (ev) => {
    res.innerHTML = '<p class="muted">Probando…</p>';
    const r = await accion(ev.target, () => api('admin/ad/probar', { usuario: $('#pusuario').value }));
    if (!r) { res.innerHTML = ''; return; }
    let h = `<div class="alerta ok">✔ ${esc(r.conexion)} · ${r.usuarios_sync} cuentas en la OU de sincronización</div>`;
    if (r.usuario) {
      if (r.usuario.error) h += `<div class="alerta mal">${esc(r.usuario.error)}</div>`;
      else {
        const u = r.usuario.datos;
        h += `<div class="panel" style="box-shadow:none"><b>${esc(u.nombre)} ${esc(u.apellidos)}</b> <span class="mono">${esc(u.sam)}</span> ${u.deshabilitado ? '<span class="chip off">deshabilitada</span>' : ''}
          <div class="muted">${esc(u.email)} · ${esc(u.departamento)} · ${esc(u.cargo)}</div>
          <p>Rol resultante: ${r.usuario.rol ? chipRol(r.usuario.rol) : '<span class="estado-mal">ninguno: no podría entrar</span>'}</p>
          <details><summary class="muted">Grupos (${u.grupos.filter((g) => g.includes('=')).length})</summary><div class="mono">${u.grupos.filter((g) => g.includes('=')).map(esc).join('<br>')}</div></details></div>`;
      }
    }
    res.innerHTML = h;
  };
  $('#sinc').onclick = async (ev) => {
    const r = await accion(ev.target, () => api('admin/ad/sincronizar', {}));
    if (r) res.innerHTML = `<div class="alerta ok">✔ ${r.total} cuentas leídas · ${r.altas} altas · ${r.bajas} bajas · ${r.reactivados} reactivadas</div>`;
  };
}

// ---------- servidor ----------

async function vServidor() {
  await refrescarEstado();
  $('#vista').innerHTML = `<h2>Servidor y certificado</h2>
    <div class="panel"><h3>Red y sesiones</h3>
      <form id="fs"><div class="rejilla">
        <div><label>Puerto HTTPS</label><input name="puerto" value="${E.puerto}" inputmode="numeric"></div>
        <div><label>Cerrar sesiones inactivas tras (horas)</label><input name="sesion_horas" value="${esc(E.sesion_horas)}" inputmode="numeric"></div>
      </div>
      <p class="muted" style="font-size:12.5px">Al cambiar el puerto se abre en el cortafuegos de Windows y el servicio vuelve a escuchar en el nuevo. Los clientes tendrán que usar la dirección nueva.</p>
      <div class="fila fin"><button class="b">Guardar</button></div></form>
    </div>
    <div class="panel"><h3>Certificado HTTPS</h3>
      <p>${E.cert_propio ? 'Ahora se usa un <b>certificado propio del servidor</b> (autofirmado). Los clientes lo aceptan confirmando su huella la primera vez.' : 'Ahora se usa un <b>certificado instalado por el administrador</b>.'}</p>
      <p class="mono">${esc(E.huella)}</p>
      <p class="muted">Si tienes un certificado de la CA de la empresa, pega aquí el certificado y su clave privada en formato PEM (sin contraseña). Si cambia la huella, los clientes la volverán a confirmar.</p>
      <form id="fc"><div class="rejilla" style="grid-template-columns:1fr 1fr">
        <div><label>Certificado (PEM, con la cadena)</label><textarea name="cert" placeholder="-----BEGIN CERTIFICATE-----"></textarea></div>
        <div><label>Clave privada (PEM)</label><textarea name="clave" placeholder="-----BEGIN PRIVATE KEY-----"></textarea></div></div>
        <div class="fila fin"><button type="button" class="b sec" id="regen">Generar otro autofirmado</button><button class="b">Instalar certificado</button></div></form>
    </div>`;
  const esperar = (msg) => {
    aviso(msg);
    setTimeout(() => location.reload(), 2500);
  };
  $('#fs').onsubmit = async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(ev.target));
    const r = await accion(ev.submitter, () => api('admin/servidor', d), 'Guardado');
    if (r && r.reinicio) { aviso('Reiniciando en el puerto ' + d.puerto + '…'); setTimeout(() => (location.port = d.puerto), 2500); }
  };
  $('#fc').onsubmit = async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(ev.target));
    const r = await accion(ev.submitter, () => api('admin/certificado', d));
    if (r) esperar('Certificado instalado. Recargando…');
  };
  $('#regen').onclick = async (ev) => {
    if (!confirm('¿Generar un certificado autofirmado nuevo? Todos los clientes tendrán que confirmar la huella otra vez.')) return;
    const r = await accion(ev.target, () => api('admin/certificado', { regenerar: true }));
    if (r) esperar('Certificado nuevo. Recargando…');
  };
}

// ---------- copias ----------

async function vCopias() {
  await refrescarEstado();
  const c = await api('admin/copias');
  $('#vista').innerHTML = `<h2>Copias de seguridad</h2>
    <div class="panel"><h3>Copia automática diaria</h3>
      <form id="fcp"><div class="rejilla">
        <div><label>Hora (HH:MM)</label><input name="copia_hora" value="${esc(E.copia_hora)}"></div>
        <div><label>Copias que se conservan</label><input name="copia_conservar" value="${esc(E.copia_conservar)}" inputmode="numeric"></div>
      </div>
      <p class="muted" style="font-size:12.5px">Se guardan en <span class="mono">${esc(c.carpeta)}</span>. Incluyen toda la base de datos; los documentos adjuntos y las fotos están en la carpeta <span class="mono">adjuntos</span> junto a ella: inclúyela en la copia del servidor.</p>
      <div class="fila fin"><button type="button" class="b sec" id="ahora">Hacer una copia ahora</button><button class="b">Guardar</button></div></form>
    </div>
    <div class="panel"><h3>Copias guardadas</h3>
      ${c.copias.length ? `<table><tr><th>Archivo</th><th>Tamaño</th><th></th></tr>${c.copias.map((x) => `<tr><td class="mono">${esc(x.nombre)}</td><td>${tam(x.tam)}</td><td><button class="b sec peq" data-bajar="${esc(x.nombre)}">Descargar</button></td></tr>`).join('')}</table>` : '<p class="muted">Aún no hay copias.</p>'}
      <p class="muted" style="font-size:12.5px">Para restaurar una copia: detén el servicio «Inventario - Servidor», sustituye <span class="mono">inventario.db</span> por la copia (borra los archivos <span class="mono">-wal</span> y <span class="mono">-shm</span>) y vuelve a arrancarlo.</p>
    </div>`;
  $('#fcp').onsubmit = async (ev) => { ev.preventDefault(); await accion(ev.submitter, () => api('admin/servidor', Object.fromEntries(new FormData(ev.target))), 'Guardado'); };
  $('#ahora').onclick = async (ev) => { const r = await accion(ev.target, () => api('admin/copias', {}), (n) => 'Copia ' + n + ' hecha'); if (r) vCopias(); };
  $('#vista').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-bajar]'); if (!b) return;
    await accion(b, async () => {
      const r = await fetch('/api/admin/copias/' + encodeURIComponent(b.dataset.bajar), { headers: { Authorization: 'Bearer ' + token } });
      if (!r.ok) throw new Error('No se pudo descargar');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a'); a.href = url; a.download = b.dataset.bajar; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    });
  });
}

// ---------- actualizaciones ----------

async function vActualizacion(a) {
  a = a || await api('admin/actualizacion');
  $('#vista').innerHTML = `<h2>Actualizaciones</h2>
    <div class="panel"><h3>Versión del servidor: ${esc(a.version)}</h3>
      ${a.instalando ? '<div class="alerta">Instalando la actualización: el servicio se reiniciará en unos segundos.</div>'
        : a.nueva ? `<div class="alerta">Hay una versión nueva: <b>${esc(a.publicada.version)}</b> ${esc(a.publicada.fecha)}</div><p style="white-space:pre-wrap">${esc(a.publicada.notas)}</p>`
        : a.publicada ? '<div class="alerta ok">✔ Está en la última versión publicada.</div>' : ''}
      ${a.error ? `<div class="alerta mal">${esc(a.error)}</div>` : ''}
      <p class="muted">Se buscan en <span class="mono">github.com/${esc(a.repo)}</span> cada 6 horas · última comprobación: ${esc(a.comprobado || 'ninguna todavía')}</p>
      <label class="check"><input type="checkbox" id="auto" ${a.auto ? 'checked' : ''}> Instalar automáticamente (cuando no haya nadie conectado, o entre las 3 y las 5 de la mañana)</label>
      <div class="fila fin"><button class="b sec" id="abuscar">Buscar ahora</button>${a.nueva && !a.instalando ? '<button class="b" id="ainstalar">Instalar y reiniciar el servicio</button>' : ''}</div>
      <p class="muted" style="font-size:12.5px">Antes de instalar se comprueba la firma y se hace una copia de la base de datos. Si la versión nueva no arranca, se repone la anterior.</p>
    </div>`;
  $('#auto').onchange = (ev) => accion(ev.target, () => api('admin/actualizacion/auto', { auto: ev.target.checked }), 'Guardado');
  $('#abuscar').onclick = async (ev) => { const r = await accion(ev.target, () => api('admin/actualizacion/buscar', {})); if (r) vActualizacion(r); };
  if ($('#ainstalar')) $('#ainstalar').onclick = async (ev) => {
    if (!confirm('El servicio se reiniciará y se cerrarán todas las sesiones abiertas. ¿Continuar?')) return;
    const r = await accion(ev.target, () => api('admin/actualizacion/instalar', {}));
    if (!r) return;
    ev.target.disabled = true; aviso('Actualizando a ' + r.version + '…');
    const t = setInterval(async () => {
      try { const i = await api('info'); if (i.version === r.version) { clearInterval(t); location.reload(); } } catch { /* reiniciando */ }
    }, 3000);
    setTimeout(() => clearInterval(t), 180000);
  };
}

// ---------- registro ----------

async function vRegistro() {
  await refrescarEstado();
  $('#vista').innerHTML = `<div class="fila" style="justify-content:space-between"><h2>Registro del servidor</h2><button class="b sec" id="rec">⟳ Actualizar</button></div>
    <div class="registro">${E.registro.map(esc).join('\n') || 'Vacío'}</div>
    <p class="muted">Últimas 60 líneas de <span class="mono">${esc(E.datos)}\\servidor.log</span>.</p>`;
  $('#rec').onclick = vRegistro;
}

iniciar();
