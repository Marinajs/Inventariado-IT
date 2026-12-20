// Ayuda: «Acerca de» con las versiones y, para el Súper Admin, las actualizaciones de la app y del servidor.
import { D, inv, $, esc, toast, confirmar, abrirURL } from './core.js';

const REPO = 'https://github.com/Marinajs/Inventariado-IT';
const superadmin = () => D.op?.rol === 'superadmin';
export const autoEquipo = () => localStorage.actAuto !== '0';

/** Aviso discreto cuando sale una versión nueva con la app ya abierta. */
export async function avisarSiHay() {
  if (!autoEquipo()) return;
  try {
    const v = await inv('act_buscar', { rapido: true });
    if (v.nueva) toast(`Hay una versión nueva (${v.version}): se instalará al volver a abrir la app`);
  } catch { /* sin Internet: se reintenta más tarde */ }
}

const posterior = (a, b) => {
  const [x, y] = [a, b].map(v => String(v || '0').split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

export function render(el) {
  el.innerHTML = `<div class="cabecera"><div><h1>Ayuda</h1><div class="sub">Información de la app y manual de uso</div></div></div>
  <div class="charts" style="grid-template-columns:repeat(auto-fill,minmax(480px,1fr))">
    <div class="panel"><div class="ph"><h3>ℹ️ Acerca de</h3></div><div class="pb">
      <div class="row" style="gap:14px;margin-bottom:12px"><img src="logo.png" alt="" style="width:48px;height:48px;border-radius:12px"><div><b>Inventario</b>
        <div class="small muted">App de este equipo: versión ${esc(D.version)}<br>Servidor: versión <span id="v-srv">…</span></div></div></div>
      ${superadmin() ? `<div id="act-res" style="line-height:1.5;margin-bottom:12px"></div>
        <div class="row wrap"><button class="btn" id="act-buscar">🔍 Buscar actualizaciones</button><button class="btn pri hidden" id="act-instalar">⬆️ Instalar</button></div>
        <label class="check" style="margin-top:12px"><input type="checkbox" id="auto-eq" ${autoEquipo() ? 'checked' : ''}> Actualizar automáticamente la app en este equipo</label>
        <label class="check"><input type="checkbox" id="auto-srv" disabled> Actualizar automáticamente el servidor</label>` : ''}
    </div></div>
    <div class="panel"><div class="ph"><h3>📖 Manual</h3></div><div class="pb">
      <p style="margin-top:0;line-height:1.5">Instalación, uso de cada pestaña, permisos, Directorio Activo, copias y actualizaciones.</p>
      <div class="row wrap"><button class="btn" id="manual">Abrir el manual</button><button class="btn" id="cambios">Cambios de cada versión</button></div></div></div>
  </div>`;
  $('#manual', el).onclick = () => abrirURL(REPO + '/blob/main/docs/MANUAL.md');
  $('#cambios', el).onclick = () => abrirURL(REPO + '/blob/main/CHANGELOG.md');

  let vServidor = '';
  const leerServidor = async () => {
    const e = await inv('estado');
    vServidor = e.info?.version || '';
    const s = $('#v-srv', el); if (s) s.textContent = vServidor || 'sin conexión';
  };
  leerServidor().catch(() => {});
  if (!superadmin()) return;

  const res = $('#act-res', el), bBuscar = $('#act-buscar', el), bInst = $('#act-instalar', el), autoSrv = $('#auto-srv', el);
  $('#auto-eq', el).onchange = (e) => (localStorage.actAuto = e.target.checked ? '1' : '0');
  inv('admin', { ruta: 'actualizacion', cuerpo: null }).then(a => { autoSrv.checked = a.auto; autoSrv.disabled = false; }).catch(() => {});
  autoSrv.onchange = async () => {
    try { await inv('admin', { ruta: 'actualizacion/auto', cuerpo: { auto: autoSrv.checked } }); toast('Guardado'); }
    catch (e) { autoSrv.checked = !autoSrv.checked; toast(e.message, 'error'); }
  };

  let v = null;
  const servidorViejo = () => !!vServidor && posterior(v.version, vServidor);
  bBuscar.onclick = async () => {
    bBuscar.disabled = true; bInst.classList.add('hidden'); res.textContent = 'Buscando…';
    try {
      [v] = await Promise.all([inv('act_buscar', { rapido: false }), leerServidor()]);
      if (!v.nueva && !servidorViejo()) { res.textContent = '✔️ La app y el servidor están en la última versión.'; return; }
      res.innerHTML = `<b>Versión ${esc(v.version)}</b> <span class="muted">${esc(v.fecha)}</span><div style="white-space:pre-wrap;margin:6px 0">${esc(v.notas)}</div>
        <div class="small muted">Se actualizará: ${[servidorViejo() && 'el servidor', v.nueva && 'la app de este equipo'].filter(Boolean).join(' y ')}.</div>`;
      bInst.classList.remove('hidden');
    } catch (e) { res.textContent = e.message; }
    finally { bBuscar.disabled = false; }
  };
  bInst.onclick = async () => {
    const srv = servidorViejo();
    if (!await confirmar(srv ? 'El servidor se reiniciará y todas las personas conectadas tendrán que volver a entrar. ¿Instalar ahora?' : 'La app se cerrará y se volverá a abrir. ¿Instalar ahora?', { si: 'Instalar' })) return;
    bInst.disabled = bBuscar.disabled = true;
    try {
      if (srv) {
        res.textContent = 'Enviando la actualización al servidor y esperando a que reinicie…';
        await inv('act_instalar_servidor');
        toast(`Servidor actualizado a ${v.version}`);
      }
      if (v.nueva) {
        res.textContent = 'Instalando en este equipo: la app se cerrará y se volverá a abrir.';
        await inv('act_instalar_cliente');
      } else {
        res.textContent = `✔️ Servidor actualizado a ${v.version}. Vuelve a entrar.`;
        setTimeout(() => location.reload(), 2500);
      }
    } catch (e) { res.textContent = e.message; bInst.disabled = bBuscar.disabled = false; }
  };
}
