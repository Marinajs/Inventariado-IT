// Ajustes (Súper Admin): empresa, correo de avisos, categorías, accesos, servidor y copias.
import { panelAd, activarAd } from './ajustes-ad.js';
import { ROL, dialogoAcceso } from './accesos.js';
import { D, acc, inv, $, $$, esc, on, toast, modal, confirmar, pedir, form, leerForm, fotoPick, activarFoto, dialogo, nomPersona, avatar, opcionesPersonas, PALETA, conAcceso, puede, opciones, simLibres, elegirIcono } from './core.js';

export function render(el) {
  // quien solo puede tocar los desplegables ve solo ese apartado
  if (!puede('ajustes')) {
    el.innerHTML = `<div class="cabecera"><div><h1>Ajustes</h1><div class="sub">Se guardan en el servidor: valen para todos los puestos</div></div></div>
      <div class="charts" style="grid-template-columns:repeat(auto-fill,minmax(480px,1fr))">${panelDesplegables()}</div>`;
    activarDesplegables(el);
    return;
  }
  const c = D.cfg;
  const accesos = (D.t.personas || []).filter(p => conAcceso(p)).sort((a, b) => nomPersona(a).localeCompare(nomPersona(b)));

  el.innerHTML = `<div class="cabecera"><div><h1>Ajustes</h1><div class="sub">Se guardan en el servidor: valen para todos los puestos</div></div></div>
  <div class="charts" style="grid-template-columns:repeat(auto-fill,minmax(480px,1fr))">
    <div class="panel"><div class="ph"><h3>🏢 Empresa y hojas de entrega</h3></div><div class="pb"><div class="form" id="f-emp">
      <label class="f c2"><span>Nombre de la empresa</span><input type="text" name="empresa_nombre" value="${esc(c.empresa_nombre)}"></label>
      <div class="c2"><div class="small muted" style="font-weight:550;margin-bottom:5px">Logo para las hojas</div>${fotoPick(c.empresa_logo, '🏢')}</div>
      <label class="f c4"><span>Condiciones que se imprimen en la hoja de entrega</span><textarea name="condiciones_entrega" rows="4">${esc(c.condiciones_entrega)}</textarea></label>
      <label class="f c4"><span>Condiciones que se imprimen en la hoja de préstamo</span><textarea name="condiciones_prestamo" rows="3">${esc(c.condiciones_prestamo)}</textarea></label>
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

    ${panelDesplegables()}

    ${panelSim()}

    ${panelImpresoras()}

    ${D.op.rol === 'superadmin' ? `<div class="panel"><div class="ph"><h3>🔑 Quién entra en la app</h3><button class="btn sm right" id="n-acc">＋ Dar acceso…</button></div><div class="pb lista">
      ${accesos.map(p => { const [rl, rc] = ROL[p.rol] || [p.rol, '#6b7280']; return `<div class="item click" data-p="${p.id}" title="Cambiar su acceso y permisos">${avatar(p)}<div class="grow"><b>${esc(nomPersona(p))}</b><div class="small muted">${p.origen === 'ad' ? `Directorio Activo «${esc(p.ad_sam || '')}»${p.permisos_manual ? ' · permisos a mano' : ' · por grupos'}` : `Usuario local «${esc(p.login)}»`}${p.activo ? '' : ' · de baja (no puede entrar)'}</div></div><span class="badge" style="background:${rc}1c;color:${rc}">${esc(rl)}</span>${p.rol !== 'superadmin' ? `<span class="small muted">${JSON.parse(p.permisos || '[]').length} permisos</span>` : ''}</div>`; }).join('')}
      <p class="small muted">Pulsa en una persona para cambiar su rol, sus permisos o su contraseña. Solo el Súper Admin da y cambia accesos. Se puede dar acceso a mano (usuario local) o por los grupos del Directorio Activo.</p></div></div>` : ''}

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
  activarDesplegables(el);
  activarImpresoras(el);
  $('#g-sim', el).onclick = async () => {
    const v = leerForm($('#f-sim', el));
    if (v.sim_total !== null && (v.sim_total < 0 || !Number.isInteger(v.sim_total))) return toast('El número de tarjetas debe ser un entero', 'error');
    await guardar({ sim_total: v.sim_total ?? '', ...(D.t.proveedores ? { sim_proveedor_id: v.sim_proveedor_id ?? '' } : {}) });
  };
  on(el, '[data-p]', 'click', (e, i) => dialogoAcceso(+i.dataset.p));
  $('#n-acc', el)?.addEventListener('click', () => {
    // solo las fichas activas que aún no entran en la app
    const sin = (D.t.personas || []).filter(p => p.activo && !conAcceso(p)).sort((a, b) => nomPersona(a).localeCompare(nomPersona(b), 'es'));
    modal({
      titulo: 'Dar acceso a la app', ancho: 480, cuerpo: `<label class="f"><span>Ficha de usuario</span><select id="sel-p"><option value="">— Elige —</option>${sin.map(p => `<option value="${p.id}">${esc(nomPersona(p))}${p.departamento ? ' · ' + esc(p.departamento) : ''}</option>`).join('')}</select></label><p class="small muted">Salen las fichas que todavía no entran en la app. Si la persona no tiene ficha, créala antes en «Fichas de usuario».</p>`,
      botones: [{ t: 'Cancelar' }, { t: 'Continuar', cls: 'pri', fn: (m) => { const v = +m.body.querySelector('#sel-p').value; if (!v) return false; setTimeout(() => dialogoAcceso(v), 30); } }],
    });
  });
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
  el.innerHTML = cs.map(c => `<div class="item click" data-cat="${c.id}"><span class="thumb" style="background:${c.color}22;border-color:${c.color}55">${c.icono || '📦'}</span><b class="grow">${esc(c.nombre)}</b>${c.sim ? '<span class="tag" title="Sus equipos pueden llevar una línea SIM">📶 SIM</span>' : ''}<span class="dot" style="background:${c.color}"></span><span class="small muted">${(D.t.activos || []).filter(a => a.categoria_id === c.id).length} activos</span></div>`).join('');
  on(el, '[data-cat]', 'click', (e, i) => formCat(+i.dataset.cat));
}

// ================= tarjetas SIM =================

function panelSim() {
  const c = D.cfg, st = simLibres();
  const provs = D.t.proveedores ? D.t.proveedores.slice().sort((a, b) => a.nombre.localeCompare(b.nombre)) : null;
  return `<div class="panel"><div class="ph"><h3>📶 Tarjetas SIM</h3></div><div class="pb"><div class="form" id="f-sim">
    <label class="f"><span>Tarjetas que nos han dado</span><input type="number" name="sim_total" min="0" step="1" value="${esc(c.sim_total || '')}" placeholder="Ej.: 20"></label>
    <div class="c3 small muted" style="align-self:end;padding-bottom:9px">${st ? `Hay ${(D.t.sims || []).length} líneas dadas de alta: quedan <b>${st.libres}</b> libres.` : 'Las libres son estas menos las líneas dadas de alta.'}</div>
    ${provs ? `<label class="f c4"><span>Proveedor que nos las facilita (su nombre, contacto, correo y web salen en la pestaña Tarjetas SIM)</span><select name="sim_proveedor_id" data-num><option value="">— Ninguno —</option>${provs.map(p => `<option value="${p.id}" ${String(p.id) === String(c.sim_proveedor_id) ? 'selected' : ''}>${esc(p.nombre)}${p.contacto ? ' · ' + esc(p.contacto) : ''}${p.email ? ' · ' + esc(p.email) : ''}</option>`).join('')}</select></label>`
      : '<p class="c4 small muted" style="margin:0">Para elegir el proveedor hace falta el permiso de Gestión financiera.</p>'}
    </div><div class="row" style="margin-top:12px"><button class="btn pri" id="g-sim">Guardar</button><span class="small muted">El contacto se edita en Gestión financiera → Proveedores.</span></div></div></div>`;
}

// ================= desplegables =================

let listaSel = 'documento';
const USOS = {
  documento: (v) => (D.t.adjuntos || []).filter(a => a.tipo === v).length,
  marca: (v) => (D.t.activos || []).filter(a => a.marca === v).length + (D.t.impresoras || []).filter(x => x.marca === v).length,
  ubicacion: (v) => (D.t.activos || []).filter(a => a.ubicacion === v).length + (D.t.personas || []).filter(p => p.ubicacion === v).length,
  departamento: (v) => (D.t.personas || []).filter(p => p.departamento === v).length + (D.t.impresoras || []).filter(x => x.departamento === v).length,
  cargo: (v) => (D.t.personas || []).filter(p => p.cargo === v).length,
  so: (v) => (D.t.activos || []).filter(a => a.so === v).length,
};
/** Valores escritos en las fichas (a mano, del Directorio Activo o de un Excel) que aún no están en la lista. */
const EN_USO = {
  documento: () => (D.t.adjuntos || []).map(a => a.tipo),
  marca: () => [...(D.t.activos || []).map(a => a.marca), ...(D.t.impresoras || []).map(x => x.marca)],
  ubicacion: () => [...(D.t.activos || []).map(a => a.ubicacion), ...(D.t.personas || []).map(p => p.ubicacion)],
  departamento: () => (D.t.personas || []).map(p => p.departamento),
  cargo: () => (D.t.personas || []).map(p => p.cargo),
  so: () => (D.t.activos || []).map(a => a.so),
};
export function fueraDeLista(lista) {
  const hay = new Set(opciones(lista).map(v => v.toLowerCase())), vistos = new Map();
  for (const v of (EN_USO[lista]?.() || [])) { const t = (v || '').trim(); if (t && !hay.has(t.toLowerCase()) && !vistos.has(t.toLowerCase())) vistos.set(t.toLowerCase(), t); }
  return [...vistos.values()].sort((a, b) => a.localeCompare(b, 'es'));
}
/** Añade a los desplegables los valores nuevos (tras importar o al pulsar el botón de Ajustes). Devuelve cuántos. */
export async function añadirALista(lista, valores) {
  let n = 0;
  for (const v of valores) { try { await inv('guardar', { tabla: 'opciones', datos: { lista, valor: v } }); n++; } catch { /* repetido o sin permiso */ } }
  return n;
}
const AYUDA_LISTA = {
  documento: 'Tipo que se elige al adjuntar un documento a un activo, una ficha, un proveedor o una línea.',
  marca: 'Desplegable «Marca» de los activos y de las impresoras. También se puede añadir una nueva desde el propio formulario con «＋ Añadir otra…».',
  so: 'Desplegable «Sistema operativo» de la pestaña Hardware de los activos (ordenadores, móviles, tablets…). El icono sale solo por el nombre: Windows 🪟, macOS 🍎, Android 🤖, iOS 📱, Linux 🐧.',
  ubicacion: 'Desplegable «Ubicación» de los activos y de las fichas de usuario: sedes, plantas, salas…',
  departamento: 'Desplegable «Departamento» de las fichas de usuario. Las cuentas del Directorio Activo traen el suyo: si no está en la lista, se conserva y sale aviso aquí abajo.',
  cargo: 'Desplegable «Cargo» de las fichas de usuario.',
};

function panelDesplegables() {
  if (!(puede('desplegables_crear') || puede('desplegables_eliminar') || puede('ajustes'))) return '';
  return `<div class="panel" id="p-desp"><div class="ph"><h3>📋 Desplegables</h3></div><div class="pb" id="desp"></div></div>`;
}

function activarDesplegables(el) {
  const z = $('#desp', el); if (!z) return;
  const crear = puede('desplegables_crear'), quitar = puede('desplegables_eliminar');
  const filas = () => (D.t.opciones || []).filter(o => o.lista === listaSel);
  const pintar = () => {
    if (!D.listas.some(l => l[0] === listaSel)) listaSel = D.listas[0]?.[0];
    const fs = filas(), fuera = fueraDeLista(listaSel);
    z.innerHTML = `<div class="chips">${D.listas.map(([k, l]) => `<span class="chip ${k === listaSel ? 'on' : ''}" data-lista="${k}" style="${k === listaSel ? 'background:var(--side)' : ''}">${esc(l)} <span class="n">${opciones(k).length}</span></span>`).join('')}</div>
      <p class="small muted" style="margin:0 0 10px">${AYUDA_LISTA[listaSel] || ''}</p>
      ${crear ? `<div class="row" style="margin-bottom:10px"><input type="text" id="op-nueva" placeholder="Nueva opción…"><button class="btn pri" id="op-add">＋ Añadir</button></div>` : ''}
      <div class="lista" style="max-height:330px;overflow:auto">${fs.map((o, i) => { const n = USOS[listaSel]?.(o.valor) || 0; return `<div class="opc" data-op="${o.id}"><span title="${esc(o.valor)}">${esc(o.valor)}</span><span class="n">${n ? `${n} en uso` : ''}</span>
        ${crear ? `<button class="mini" data-mover="-1" ${i ? '' : 'disabled'} title="Subir">▲</button><button class="mini" data-mover="1" ${i < fs.length - 1 ? '' : 'disabled'} title="Bajar">▼</button><button class="mini" data-renombrar title="Cambiar el texto">✏️</button>` : ''}
        ${quitar ? '<button class="mini" data-quitar title="Quitar de la lista">🗑</button>' : ''}</div>`; }).join('') || '<div class="muted small">La lista está vacía.</div>'}</div>
      ${crear && fuera.length ? `<div class="aviso-lista"><span class="grow">${fuera.length === 1 ? 'Hay 1 valor' : `Hay ${fuera.length} valores`} en las fichas que no está${fuera.length === 1 ? '' : 'n'} en la lista (escritos a mano, del Directorio Activo o de un Excel): <i>${fuera.slice(0, 4).map(esc).join(', ')}${fuera.length > 4 ? '…' : ''}</i></span><button class="btn sm" id="op-usados">＋ Añadirlos</button></div>` : ''}
      ${!crear && !quitar ? '<p class="small muted">Para cambiar las listas hace falta el permiso «Desplegables»: lo da el Súper Admin en Ajustes → Quién entra en la app.</p>' : ''}`;
    const inp = $('#op-nueva', z);
    const add = async () => {
      const v = inp.value.trim(); if (!v) return inp.focus();
      try { await inv('guardar', { tabla: 'opciones', datos: { lista: listaSel, valor: v } }); await acc.refrescar(); toast(`«${v}» añadido`); setTimeout(() => $('#op-nueva')?.focus(), 30); }
      catch (e) { toast(e.message, 'error'); }
    };
    $('#op-add', z)?.addEventListener('click', add);
    $('#op-usados', z)?.addEventListener('click', async (e) => { e.target.disabled = true; const n = await añadirALista(listaSel, fuera); await acc.refrescar(); toast(n === 1 ? '1 opción añadida' : `${n} opciones añadidas`); });
    inp?.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  };
  on(z, '[data-lista]', 'click', (e, c) => { listaSel = c.dataset.lista; pintar(); });
  on(z, '[data-mover]', 'click', async (e, b) => {
    const fs = filas(), i = fs.findIndex(o => o.id === +b.closest('[data-op]').dataset.op), j = i + +b.dataset.mover;
    if (i < 0 || j < 0 || j >= fs.length) return;
    [fs[i], fs[j]] = [fs[j], fs[i]];
    try { for (const [k, o] of fs.entries()) if (o.orden !== k) await inv('guardar', { tabla: 'opciones', datos: { id: o.id, orden: k } }); await acc.refrescar(); }
    catch (er) { toast(er.message, 'error'); }
  });
  on(z, '[data-renombrar]', 'click', async (e, b) => {
    const o = D.ix.opciones.get(+b.closest('[data-op]').dataset.op), n = USOS[listaSel]?.(o.valor) || 0;
    const v = await pedir('Cambiar opción', [{ n: 'valor', l: 'Texto', req: true, c: 'c4' }, ...(n ? [{ t: 'html', c: 'c4', html: `<p class="small muted" style="margin:0">Se cambiará también en los ${n} registros que la usan.</p>` }] : [])], { valor: o.valor }, { boton: 'Guardar' });
    if (!v) return;
    try { await inv('guardar', { tabla: 'opciones', datos: { id: o.id, valor: v.valor } }); await acc.refrescar(); toast('Opción cambiada'); } catch (er) { toast(er.message, 'error'); }
  });
  on(z, '[data-quitar]', 'click', async (e, b) => {
    const o = D.ix.opciones.get(+b.closest('[data-op]').dataset.op), n = USOS[listaSel]?.(o.valor) || 0;
    if (!await confirmar(`¿Quitar «${esc(o.valor)}» de la lista?${n ? ` Los ${n} registros que la usan la conservan, pero ya no se podrá elegir.` : ''}`, { peligro: true, si: 'Quitar' })) return;
    try { await inv('eliminar', { tabla: 'opciones', id: o.id }); await acc.refrescar(); toast('Opción quitada'); } catch (er) { toast(er.message, 'error'); }
  });
  pintar();
}

// ================= tipos de activo =================

function formCat(id = null) {
  const c = id ? D.ix.categorias.get(id) : { icono: '📦', color: PALETA[(D.t.categorias || []).length % PALETA.length], orden: (D.t.categorias || []).length };
  const defs = [{ t: 'html', c: '', html: `<label class="f"><span>Icono</span><button type="button" class="icono-btn" id="ic-btn" title="Elegir icono"><span id="ic-ver">${esc(c.icono || '📦')}</span><small>cambiar</small></button><input type="hidden" name="icono" value="${esc(c.icono || '📦')}"></label>` }, { n: 'nombre', l: 'Nombre', req: true, c: 'c2' }, { t: 'html', c: '', html: `<label class="f"><span>Color</span><input type="color" name="color" value="${esc(c.color || '#888888')}" style="height:38px;width:100%;border:1px solid var(--line);border-radius:9px"></label>` }, { n: 'orden', l: 'Orden', t: 'number', step: '1' }, { n: 'sim', l: '📶 Admite tarjeta SIM (móvil, tablet, PDA, Mi-Fi…): sus equipos pueden llevar una línea', t: 'check', c: 'c4' }];
  const m = modal({
    titulo: id ? 'Editar tipo de activo' : 'Nuevo tipo de activo', ancho: 560, cuerpo: `<div class="form">${form(defs, c)}</div><p class="small muted">Pulsa el icono para elegir otro. Si no está el que buscas, escríbelo o pégalo aquí: <input type="text" id="ic-otro" style="width:90px;display:inline-block;padding:3px 8px" placeholder="emoji"></p>`,
    botones: [...(id ? [{ t: '🗑 Eliminar', cls: 'peligro', izq: true, fn: async () => { await inv('eliminar', { tabla: 'categorias', id }); await acc.refrescar(); } }] : []), { t: 'Cancelar' },
      { t: 'Guardar', cls: 'pri', fn: async (m) => { const v = leerForm(m.body, defs); if (!v) return false; if (id) v.id = id; await inv('guardar', { tabla: 'categorias', datos: v }); await acc.refrescar(); } }],
  });
  // clic en el icono: panel de iconos y cambiado
  const poner = (ic) => { if (!ic) return; m.body.querySelector('[name=icono]').value = ic; m.body.querySelector('#ic-ver').textContent = ic; };
  const btn = m.body.querySelector('#ic-btn');
  btn.onclick = async () => poner(await elegirIcono(btn));
  m.body.querySelector('#ic-otro').addEventListener('input', (e) => poner(e.target.value.trim()));
}

// ================= impresoras =================

/** Sedes y el servidor donde están instalados los drivers de sus impresoras. */
function panelImpresoras() {
  let ss = [];
  try { ss = JSON.parse(D.cfg.impresoras_sedes || '[]'); } catch { ss = []; }
  if (!ss.length) ss = [{ sede: '', servidor: '' }];
  const fila = (s) => `<div class="row sede-fila" style="gap:8px;margin-bottom:6px"><input type="text" class="s-sede" placeholder="Sede (p. ej. Oficinas)" value="${esc(s.sede || '')}" style="width:170px"><input type="text" class="s-srv mono grow" placeholder="\\\\servidor-de-impresion" value="${esc(s.servidor || '')}"><button type="button" class="btn ico sm" data-quitar-sede title="Quitar">✕</button></div>`;
  return `<div class="panel"><div class="ph"><h3>🖨️ Impresoras</h3></div><div class="pb">
    <div class="small muted" style="margin-bottom:8px">Sedes y servidor de impresión donde están instalados sus drivers. Sale en la pestaña Impresoras y en cada ficha, con la ruta para copiarla.</div>
    <div id="sedes">${ss.map(fila).join('')}</div>
    <div class="row" style="margin-top:8px"><button type="button" class="btn sm" id="n-sede">＋ Sede</button><button class="btn pri right" id="g-sedes">Guardar</button></div>
    <template id="t-sede">${fila({})}</template></div></div>`;
}
function activarImpresoras(el) {
  const caja = $('#sedes', el); if (!caja) return;
  $('#n-sede', el).onclick = () => caja.insertAdjacentHTML('beforeend', $('#t-sede', el).innerHTML);
  on(el, '[data-quitar-sede]', 'click', (e, b) => b.closest('.sede-fila').remove());
  $('#g-sedes', el).onclick = async () => {
    const ss = $$('.sede-fila', caja).map(f => ({ sede: f.querySelector('.s-sede').value.trim(), servidor: f.querySelector('.s-srv').value.trim() })).filter(s => s.sede || s.servidor);
    if (ss.some(s => !s.sede)) return toast('Pon el nombre de la sede en cada fila', 'error');
    if (new Set(ss.map(s => s.sede.toLowerCase())).size < ss.length) return toast('Hay una sede repetida', 'error');
    await guardar({ impresoras_sedes: JSON.stringify(ss) });
  };
}
