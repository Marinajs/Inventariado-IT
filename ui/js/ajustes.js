// Ajustes (Súper Admin): empresa, correo de avisos, categorías, accesos, servidor y copias.
import { panelAd, activarAd } from './ajustes-ad.js';
import { D, acc, inv, $, $$, esc, on, toast, modal, confirmar, form, leerForm, fotoPick, activarFoto, dialogo, nomPersona, avatar, opcionesPersonas, PALETA, conAcceso } from './core.js';

export function render(el) {
  const c = D.cfg;
  const accesos = (D.t.personas || []).filter(p => conAcceso(p)).sort((a, b) => nomPersona(a).localeCompare(nomPersona(b)));
  const ROL = { superadmin: 'Súper Admin', admin: 'Admin', personalizado: 'Personalizado' };
  el.innerHTML = `<div class="cabecera"><div><h1>Ajustes</h1><div class="sub">Se guardan en el servidor: valen para todos los puestos</div></div></div>
  <div class="charts" style="grid-template-columns:repeat(auto-fill,minmax(480px,1fr))">
    <div class="panel"><div class="ph"><h3>🏢 Empresa y hojas de entrega</h3></div><div class="pb"><div class="form" id="f-emp">
      <label class="f c2"><span>Nombre de la empresa</span><input type="text" name="empresa_nombre" value="${esc(c.empresa_nombre)}"></label>
      <div class="c2"><div class="small muted" style="font-weight:550;margin-bottom:5px">Logo para las hojas</div>${fotoPick(c.empresa_logo, '🏢')}</div>
      <label class="f c4"><span>Condiciones que se imprimen en la hoja de entrega</span><textarea name="condiciones_entrega" rows="4">${esc(c.condiciones_entrega)}</textarea></label>
      <label class="f c2"><span>Prefijo del código interno</span><input type="text" name="prefijo_codigo" value="${esc(c.prefijo_codigo)}" placeholder="INV-"></label>
      <label class="f c2"><span>Dominio de Freshdesk</span><input type="text" name="freshdesk_dominio" value="${esc(c.freshdesk_dominio)}" placeholder="empresa.freshdesk.com"></label>
      </div><button class="btn pri" style="margin-top:12px" id="g-emp">Guardar</button></div></div>

    <div class="panel"><div class="ph"><h3>✉️ Correo de avisos (préstamos vencidos)</h3></div><div class="pb"><div class="form" id="f-smtp">
      <label class="f c2"><span>Servidor SMTP</span><input type="text" name="smtp_host" value="${esc(c.smtp_host)}" placeholder="smtp.office365.com"></label>
      <label class="f"><span>Puerto</span><input type="text" name="smtp_puerto" value="${esc(c.smtp_puerto)}"></label>
      <label class="f"><span>Seguridad</span><select name="smtp_seguridad">${[['starttls', 'STARTTLS (587)'], ['tls', 'SSL/TLS (465)'], ['ninguna', 'Ninguna (25, relay interno)']].map(([k, l]) => `<option value="${k}" ${c.smtp_seguridad === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f c2"><span>Usuario</span><input type="text" name="smtp_usuario" value="${esc(c.smtp_usuario)}" autocomplete="off"></label>
      <label class="f c2"><span>Contraseña ${c.smtp_pass_puesta ? '(guardada; vacío = no cambiar)' : ''}</span><input type="password" name="smtp_pass" autocomplete="new-password"></label>
      <label class="f c2"><span>Remitente</span><input type="text" name="smtp_remitente" value="${esc(c.smtp_remitente)}" placeholder="it@empresa.es"></label>
      <label class="f c2"><span>Avisar a (IT, separados por coma)</span><input type="text" name="aviso_destino" value="${esc(c.aviso_destino)}" placeholder="it@empresa.es"></label>
      <label class="check c2"><input type="checkbox" name="avisar_usuario" ${c.avisar_usuario === '1' ? 'checked' : ''}> Avisar también al usuario que tiene el equipo</label>
      <label class="check c2"><input type="checkbox" name="smtp_invalidos" ${c.smtp_invalidos === '1' ? 'checked' : ''}> Aceptar certificados no válidos</label>
      </div><div class="row" style="margin-top:12px"><button class="btn pri" id="g-smtp">Guardar</button><button class="btn" id="p-smtp">Enviar correo de prueba…</button></div>
      <p class="small muted">Los avisos los envía el servidor (lo revisa cada 10 minutos), como mucho uno al día por préstamo.</p></div></div>

    <div class="panel"><div class="ph"><h3>🏷️ Tipos de activo</h3><button class="btn sm right" id="n-cat">＋ Tipo</button></div><div class="pb lista" id="cats"></div></div>

    <div class="panel"><div class="ph"><h3>🔑 Quién entra en la app</h3><button class="btn sm right" id="n-acc">＋ Dar acceso…</button></div><div class="pb lista">
      ${accesos.map(p => `<div class="item click" data-p="${p.id}">${avatar(p)}<div class="grow"><b>${esc(nomPersona(p))}</b><div class="small muted">${p.origen === 'ad' ? `Directorio Activo «${esc(p.ad_sam || '')}»${p.permisos_manual ? ' · permisos a mano' : ' · por grupos'}` : `Usuario local «${esc(p.login)}»`}${p.activo ? '' : ' · de baja (no puede entrar)'}</div></div><span class="tag">${ROL[p.rol] || p.rol}</span>${p.rol !== 'superadmin' ? `<span class="small muted">${JSON.parse(p.permisos || '[]').length} permisos</span>` : ''}</div>`).join('')}
      <p class="small muted">Los permisos se ponen en la ficha de cada usuario, pestaña «Acceso y permisos». Se puede dar acceso a mano (usuario local) o por los grupos del Directorio Activo.</p></div></div>

    ${D.op.rol === 'superadmin' ? panelAd() : ''}

    <div class="panel"><div class="ph"><h3>💾 Datos</h3></div><div class="pb">
      <div class="small muted">Servidor</div><div class="mono" style="margin:4px 0 12px;overflow-wrap:anywhere" id="carpeta">…</div>
      <div class="row wrap"><button class="btn" id="consola">🖥️ Consola del servidor</button><button class="btn" id="cambiar">🔌 Cambiar de servidor…</button><button class="btn" id="copia">🗄️ Descargar copia de seguridad…</button></div>
      <p class="small muted">En la consola del servidor (solo Súper Admin) se configuran el Directorio Activo, los usuarios, el puerto, el certificado y las copias automáticas. La copia es un único archivo .db con todo menos las fotos y documentos. Versión ${esc(D.version)}.</p></div></div>
  </div>`;

  if (D.op.rol === 'superadmin') activarAd($('#p-ad', el));
  const logo = activarFoto($('#f-emp', el));
  $('#g-emp', el).onclick = async () => {
    const v = leerForm($('#f-emp', el));
    const f = await logo.subir(); if (f !== undefined) v.empresa_logo = f;
    await guardar(v);
    $('#empresa-side').textContent = v.empresa_nombre;
  };
  $('#g-smtp', el).onclick = async () => { const v = leerForm($('#f-smtp', el)); v.avisar_usuario = v.avisar_usuario ? '1' : '0'; v.smtp_invalidos = v.smtp_invalidos ? '1' : '0'; await guardar(v); };
  $('#p-smtp', el).onclick = async () => {
    const para = prompt2();
    const v = await para; if (!v) return;
    const d = leerForm($('#f-smtp', el)); d.avisar_usuario = d.avisar_usuario ? '1' : '0'; d.smtp_invalidos = d.smtp_invalidos ? '1' : '0';
    try { await guardar(d, false); await inv('probar_correo', { para: v }); toast('Correo de prueba enviado ✔️'); } catch (e) { toast(e.message, 'error'); }
  };
  pintarCats($('#cats', el));
  $('#n-cat', el).onclick = () => formCat();
  on(el, '[data-p]', 'click', (e, i) => acc.abrirPersona(+i.dataset.p, 'acceso'));
  $('#n-acc', el).onclick = () => {
    modal({
      titulo: 'Dar acceso a la app', ancho: 480, cuerpo: `<label class="f"><span>Ficha de usuario</span><select id="sel-p">${opcionesPersonas('', { vacia: '— Elige —' })}</select></label><p class="small muted">Si la persona no tiene ficha, créala antes en «Fichas de usuario».</p>`,
      botones: [{ t: 'Cancelar' }, { t: 'Continuar', cls: 'pri', fn: (m) => { const v = +m.body.querySelector('#sel-p').value; if (!v) return false; setTimeout(() => acc.abrirPersona(v, 'acceso'), 30); } }],
    });
  };
  inv('estado').then(e => { const c = $('#carpeta', el); if (c) c.textContent = e.servidor || ''; });
  $('#consola', el).onclick = () => inv('abrir_consola').catch(e => toast(e.message, 'error'));
  $('#cambiar', el).onclick = async () => {
    if (!await confirmar('¿Desconectar este puesto del servidor para conectarlo a otro? Tendrás que volver a entrar.')) return;
    try { await inv('olvidar_servidor'); location.reload(); } catch (e) { toast(e.message, 'error'); }
  };
  $('#copia', el).onclick = async () => {
    const r = await dialogo.save({ defaultPath: `inventario-copia-${D.hoy}.db`, filters: [{ name: 'Base de datos', extensions: ['db'] }] }); if (!r) return;
    try { await inv('copia_seguridad', { ruta: r }); toast('Copia de seguridad guardada'); } catch (e) { toast(e.message, 'error'); }
  };
}

function prompt2() {
  return new Promise(ok => {
    let r = null;
    modal({ titulo: 'Correo de prueba', ancho: 420, cuerpo: `<label class="f"><span>Enviar a</span><input type="email" id="pp" value="${esc(D.ix.personas.get(D.op.id)?.email || '')}"></label>`, botones: [{ t: 'Cancelar' }, { t: 'Enviar', cls: 'pri', fn: (m) => { r = m.body.querySelector('#pp').value.trim(); if (!r) return false; } }], alCerrar: () => ok(r) });
  });
}

async function guardar(v, aviso = true) {
  const valores = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === null || x === undefined ? '' : String(x)]));
  await inv('guardar_config', { valores });
  await acc.refrescar();
  if (aviso) toast('Ajustes guardados');
}

function pintarCats(el) {
  const cs = D.t.categorias || [];
  el.innerHTML = cs.map(c => `<div class="item click" data-cat="${c.id}"><span class="thumb" style="background:${c.color}22;border-color:${c.color}55">${c.icono || '📦'}</span><b class="grow">${esc(c.nombre)}</b><span class="dot" style="background:${c.color}"></span><span class="small muted">${(D.t.activos || []).filter(a => a.categoria_id === c.id).length} activos</span></div>`).join('');
  on(el, '[data-cat]', 'click', (e, i) => formCat(+i.dataset.cat));
}

function formCat(id = null) {
  const c = id ? D.ix.categorias.get(id) : { icono: '📦', color: PALETA[(D.t.categorias || []).length % PALETA.length], orden: (D.t.categorias || []).length };
  const defs = [{ n: 'icono', l: 'Icono (emoji)' }, { n: 'nombre', l: 'Nombre', req: true, c: 'c2' }, { t: 'html', c: '', html: `<label class="f"><span>Color</span><input type="color" name="color" value="${esc(c.color || '#888888')}" style="height:38px;width:100%;border:1px solid var(--line);border-radius:9px"></label>` }, { n: 'orden', l: 'Orden', t: 'number', step: '1' }];
  modal({
    titulo: id ? 'Editar tipo de activo' : 'Nuevo tipo de activo', ancho: 560, cuerpo: `<div class="form">${form(defs, c)}</div><p class="small muted">Ideas de iconos: 🖥️ 💻 🖵 ⌨️ 🖱️ 🎧 📱 📲 🖨️ 🔌 🗄️ 📷 📽️ 🎙️ 🔋 💾 🧰</p>`,
    botones: [...(id ? [{ t: '🗑 Eliminar', cls: 'peligro', izq: true, fn: async () => { await inv('eliminar', { tabla: 'categorias', id }); await acc.refrescar(); } }] : []), { t: 'Cancelar' },
      { t: 'Guardar', cls: 'pri', fn: async (m) => { const v = leerForm(m.body, defs); if (!v) return false; if (id) v.id = id; await inv('guardar', { tabla: 'categorias', datos: v }); await acc.refrescar(); } }],
  });
}
