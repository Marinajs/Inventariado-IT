// Ajustes → Directorio Activo (Súper Admin): activarlo, detectar el dominio y la cuenta de servicio.
// Los permisos por grupo se asignan en la consola web del servidor.
import { inv, $, $$, esc, toast } from './core.js';

const admin = (ruta, cuerpo = null) => inv('admin', { ruta, cuerpo });

export const panelAd = () => `<div class="panel" id="p-ad"><div class="ph"><h3>🏢 Directorio Activo</h3></div><div class="pb"><div class="muted">Cargando…</div></div></div>`;

const conexion = (d) => !d.responde ? 'no responde' : d.cert_valido ? 'conexión cifrada' : d.cifrado ? 'cifrada, certificado no válido' : 'solo sin cifrar';

export async function activarAd(panel) {
  const pb = $('.pb', panel);
  let c;
  try { c = await admin('ad'); } catch (e) { pb.innerHTML = `<div class="muted">${esc(e.message)}</div>`; return; }
  let propuesta = {}; // lo que propone la detección: se guarda al pulsar Guardar
  pb.innerHTML = `<label class="check"><input type="checkbox" id="ad-on" ${c.activo ? 'checked' : ''}> <b>Gestionar usuarios con el Directorio Activo</b></label>
    <p class="small muted">Los usuarios dados de alta a mano siguen funcionando igual: se pueden usar las dos formas a la vez.</p>
    <div id="ad-zona"><div class="form">
      <label class="f c2"><span>Dominio</span><input type="text" id="ad-dom" value="${esc(c.dns_equipo)}" placeholder="empresa.local"></label>
      <div class="c2" style="align-self:end"><button class="btn" id="ad-det">🔍 Detectar controladores</button></div>
      <label class="f c4"><span>Controladores (separados por coma; también se pueden escribir a mano)</span><input type="text" id="ad-srv" value="${esc(c.servidor)}" placeholder="dc01.empresa.local, dc02.empresa.local"></label>
      <div class="c4 small" id="ad-info"></div>
      <label class="f c2"><span>Cuenta de servicio (solo lectura)</span><input type="text" id="ad-usr" value="${esc(c.bind_usuario)}" placeholder="svc_inventario@empresa.local" autocomplete="off"></label>
      <label class="f c2"><span>Contraseña ${c.bind_pass_puesta ? '(guardada; vacío = no cambiar)' : ''}</span><input type="password" id="ad-pass" autocomplete="new-password"></label>
      <label class="check c2"><input type="checkbox" id="ad-sync" ${c.sync_activo ? 'checked' : ''}> Crear y actualizar las fichas desde el dominio</label>
      <label class="check c2"><input type="checkbox" id="ad-sso" ${c.sso ? 'checked' : ''}> Entrar con la sesión de Windows</label>
    </div></div>
    <div class="row wrap" style="margin-top:12px"><button class="btn pri" id="ad-g">Guardar y probar</button><button class="btn" id="ad-con">🔑 Permisos por grupos…</button></div>
    <div class="small" id="ad-res" style="margin-top:10px;line-height:1.5"></div>`;
  const on = $('#ad-on', pb), srv = $('#ad-srv', pb), info = $('#ad-info', pb), res = $('#ad-res', pb);

  const detectar = async () => {
    const b = $('#ad-det', pb); b.disabled = true; info.textContent = 'Buscando controladores…';
    try {
      const r = await admin('ad/detectar', { dominio: $('#ad-dom', pb).value, servidores: srv.value });
      propuesta = { base_dn: r.base_dn, dominio: r.dominio, seguridad: r.seguridad, ignorar_cert: r.ignorar_cert, puerto: '' };
      const ya = srv.value.toLowerCase().split(/[,;\s]+/).filter(Boolean);
      const marcado = (d) => ya.length ? ya.includes(d.nombre) : d.propuesto;
      info.innerHTML = r.controladores.map(d => `<label class="check"><input type="checkbox" value="${esc(d.nombre)}" ${marcado(d) ? 'checked' : ''} ${d.responde ? '' : 'disabled'}> ${esc(d.nombre)} <span class="muted">· ${conexion(d)}</span></label>`).join('')
        + (r.seguridad === 'ninguna'
          ? '<div style="color:var(--bad)">Ningún controlador admite conexión cifrada: las contraseñas viajarían sin cifrar por la red.</div>'
          : '<div class="muted">Se usará conexión cifrada: los controladores que solo funcionan sin cifrar no servirán.</div>');
      const poner = () => (srv.value = $$('input:checked', info).map(x => x.value).join(', '));
      info.onchange = poner; poner();
    } catch (e) { info.textContent = e.message; }
    finally { b.disabled = false; }
  };
  const ver = () => $('#ad-zona', pb).classList.toggle('hidden', !on.checked);
  ver();
  on.onchange = () => { ver(); if (on.checked && !srv.value) detectar(); };
  $('#ad-det', pb).onclick = detectar;
  $('#ad-con', pb).onclick = () => inv('abrir_consola').catch(e => toast(e.message, 'error'));
  $('#ad-g', pb).onclick = async (ev) => {
    const b = ev.currentTarget; b.disabled = true; res.textContent = '';
    try {
      // controladores escritos a mano sin detectar: hay que averiguar el DN base antes de guardar
      if (on.checked && !c.base_dn && !propuesta.base_dn) await detectar();
      c = await admin('ad', {
        ...propuesta, activo: on.checked, servidor: srv.value, bind_usuario: $('#ad-usr', pb).value, bind_pass: $('#ad-pass', pb).value,
        sync_activo: $('#ad-sync', pb).checked, sso: $('#ad-sso', pb).checked,
      });
      $('#ad-pass', pb).value = '';
      toast('Directorio Activo guardado');
      if (!on.checked) return;
      const r = await admin('ad/probar', {});
      res.textContent = `✔️ ${r.conexion}. ${r.usuarios_sync} cuentas.` + (c.grupos.length ? '' : ' Falta elegir qué grupos tienen permisos: pulsa «Permisos por grupos…».');
    } catch (e) { res.textContent = e.message; }
    finally { b.disabled = false; }
  };
}
