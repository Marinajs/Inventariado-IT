// Acceso a la app y permisos: solo el Súper Admin, desde Ajustes → «Quién entra en la app».
import { D, acc, inv, $, $$, esc, on, toast, modal, confirmar, nomPersona, avatar } from './core.js';

/** «personalizado» = Usuario: empieza sin permisos. */
export const ROL = { superadmin: ['Súper Admin', '#d63a3a'], admin: ['Admin', '#257de0'], personalizado: ['Usuario', '#0a9e62'] };

/** Ventana con el acceso de una ficha: usuario y contraseña (o cuenta del AD), rol y casillas. */
export function dialogoAcceso(pid) {
  const p = D.ix.personas.get(pid);
  if (!p) return;
  const m = modal({ titulo: `🔑 Acceso de ${esc(nomPersona(p))}`, ancho: 820, cuerpo: `<div class="row" style="margin-bottom:12px">${avatar(p)}<div><b>${esc(nomPersona(p))}</b><div class="small muted">${esc([p.cargo, p.departamento].filter(Boolean).join(' · ') || p.usuario || '')}</div></div></div><div id="ac-zona"></div>` });
  const listo = async () => { m.cerrar(); await acc.refrescar(); };
  pintarAcceso(m.body.querySelector('#ac-zona'), p, listo);
}



function pintarAcceso(el, p, listo) {
  if (p.origen === 'ad') return pintarAccesoAd(el, p, listo);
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
      toast('Acceso guardado'); await listo();
    } catch (e) { toast(e.message, 'error'); }
  };
  $('#ac-quitar', el)?.addEventListener('click', async () => {
    if (!await confirmar(`¿Quitar el acceso a la app a ${esc(nomPersona(p))}? La ficha se conserva.`, { peligro: true, si: 'Quitar acceso' })) return;
    try { await inv('guardar_acceso', { personaId: p.id, login: null, password: null, rol: 'admin', permisos: [] }); toast('Acceso retirado'); await listo(); } catch (e) { toast(e.message, 'error'); }
  });
  pintarPerms();
}

/** Cuenta del Directorio Activo: el rol sale de sus grupos, salvo que se fije a mano. */
function pintarAccesoAd(el, p, listo) {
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
      toast(manual ? 'Permisos fijados' : 'Se usarán los grupos del AD en su próximo inicio de sesión'); await listo();
    } catch (e) { toast(e.message, 'error'); }
  });
  pintar();
}

