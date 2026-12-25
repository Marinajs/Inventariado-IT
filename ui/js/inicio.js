// Inicio: resumen del día, avisos y accesos rápidos.
import { D, acc, inv, $, esc, on, puede, fecha, persona, activo, nomPersona, nomActivo, miniatura, avatar, badgeEstado, estado, sumarDias, diasEntre, simLibres, fechaHora } from './core.js';
import { timeline } from './comunes.js';

export function render(el) {
  const as = D.t.activos || [], ps = D.t.personas || [], pr = D.t.prestamos || [];
  const h = D.hoy, en60 = sumarDias(h, 60), en30 = sumarDias(h, 30), manana = sumarDias(h, 1);
  const avisos = [];
  if (puede('prestamos')) {
    pr.filter(p => p.estado === 'activo' && p.hasta < h).forEach(p => avisos.push({ c: '#d63a3a', i: '⏰', t: `<b>${esc(activo(p.activo_id)?.nombre)}</b> debía volver el ${fecha(p.hasta)} (${diasEntre(p.hasta, h)} días de retraso) · ${esc(nomPersona(persona(p.persona_id)))}`, ir: ['prestamo', p.id] }));
    pr.filter(p => p.estado === 'activo' && (p.hasta === h || p.hasta === manana)).forEach(p => avisos.push({ c: '#d48a00', i: '↩️', t: `<b>${esc(activo(p.activo_id)?.nombre)}</b> se devuelve ${p.hasta === h ? 'hoy' : 'mañana'} · ${esc(nomPersona(persona(p.persona_id)))}`, ir: ['prestamo', p.id] }));
    pr.filter(p => p.estado === 'programado' && p.desde <= manana).forEach(p => avisos.push({ c: '#6a4ce2', i: '📦', t: `Préstamo de <b>${esc(activo(p.activo_id)?.nombre)}</b> a ${esc(nomPersona(persona(p.persona_id)))} empieza ${p.desde <= h ? 'hoy' : 'mañana'}${activo(p.activo_id)?.estado !== 'Disponible' ? ' — <b style="color:var(--bad)">el equipo no está Disponible</b>' : ''}`, ir: ['prestamo', p.id] }));
  }
  as.filter(a => a.garantia_hasta && a.garantia_hasta >= h && a.garantia_hasta <= en60 && !['Punto limpio', 'Extraviado'].includes(a.estado)).forEach(a => avisos.push({ c: '#257de0', i: '🛡️', t: `La garantía de <b>${esc(nomActivo(a))}</b> caduca el ${fecha(a.garantia_hasta)}`, ir: ['activo', a.id] }));
  (D.t.licencias || []).filter(l => l.activa && l.renovacion && l.renovacion >= h && l.renovacion <= en30).forEach(l => avisos.push({ c: '#e24d8b', i: '🔐', t: `La licencia <b>${esc(l.nombre)}</b> se renueva el ${fecha(l.renovacion)}`, ir: ['finanzas'] }));
  const st = D.t.sims ? simLibres() : null;
  if (st && st.libres <= 2) avisos.push({ c: st.libres <= 0 ? '#d63a3a' : '#d48a00', i: '📶', t: st.libres < 0 ? `${st.libres === -1 ? 'Hay una línea más' : 'Hay ' + -st.libres + ' líneas más'} que tarjetas SIM indicadas en Ajustes: revisa el número de tarjetas` : st.libres === 0 ? 'No quedan tarjetas SIM libres: pide más al proveedor' : (st.libres === 1 ? 'Solo queda 1 tarjeta SIM libre' : `Solo quedan ${st.libres} tarjetas SIM libres`), ir: ['sims'] });
  // impresoras: las que no responden en la red y los contratos que terminan
  (D.t.impresoras || []).filter(x => x.estado === 'Activa' && x.ip && x.red_ok === 0).forEach(x => avisos.push({ c: '#d63a3a', i: '🖨️', t: `<b>${esc(x.nombre)}</b> no responde en la red${x.departamento ? ' · ' + esc(x.departamento) : ''}${x.red_visto ? ` (respondió por última vez el ${fechaHora(x.red_visto)})` : ''}`, ir: ['impresora', x.id] }));
  (D.t.impresoras || []).filter(x => x.estado !== 'Baja' && x.contrato_fin && x.contrato_fin <= en60).forEach(x => avisos.push({ c: '#0d9488', i: '📝', t: x.contrato_fin < h ? `El contrato de <b>${esc(x.nombre)}</b> terminó el ${fecha(x.contrato_fin)}` : `El contrato${x.renting ? ' de renting' : ''} de <b>${esc(x.nombre)}</b> termina el ${fecha(x.contrato_fin)}`, ir: ['impresora', x.id] }));
  const rotos = as.filter(a => a.estado === 'Estropeado').length, rep = as.filter(a => a.estado === 'Reparación').length;
  if (rotos) avisos.push({ c: estado('Estropeado').c, i: '⚠️', t: `${rotos} equipo(s) estropeados pendientes de decidir (reparar o punto limpio)`, ir: ['activos', { estado: 'Estropeado' }] });
  if (rep) avisos.push({ c: estado('Reparación').c, i: '🔧', t: `${rep} equipo(s) en reparación`, ir: ['activos', { estado: 'Reparación' }] });

  const recientes = as.slice().sort((a, b) => (b.creado || '').localeCompare(a.creado || '')).slice(0, 6);
  const n = (e) => as.filter(a => a.estado === e).length;
  el.innerHTML = `<div class="cabecera"><div><h1 id="saludo"></h1><div class="sub" id="hoy"></div></div></div>
    <div class="kpis">
      <div class="kpi click" style="--k:#2f5bd3" data-ir='["activos",{}]'><div class="l">💻 Activos</div><div class="v">${as.length}</div></div>
      ${['En uso', 'Disponible', 'Préstamo', 'Reparación', 'Estropeado'].map(e => `<div class="kpi click" style="--k:${estado(e).c}" data-ir='${JSON.stringify(['activos', { estado: e }])}'><div class="l">${estado(e).i} ${e}</div><div class="v">${n(e)}</div></div>`).join('')}
      <div class="kpi click" style="--k:#00a888" data-ir='["personas"]'><div class="l">👥 Usuarios activos</div><div class="v">${ps.filter(p => p.activo).length}</div></div>
      ${D.t.sims ? `<div class="kpi click" style="--k:#0ea5e9" data-ir='["sims"]'><div class="l">📶 Líneas SIM</div><div class="v">${D.t.sims.length}</div>${st ? `<div class="s">${st.libres === 1 ? '1 tarjeta libre' : st.libres + ' tarjetas libres'}</div>` : ''}</div>` : ''}
    </div>
    <div style="display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:16px;align-items:start">
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="panel"><div class="ph"><h3>🔔 Avisos</h3><span class="right small muted">${avisos.length}</span></div><div class="pb lista">${avisos.map((a, i) => `<div class="item click" data-av="${i}" style="border-left:4px solid ${a.c}"><span style="font-size:18px">${a.i}</span><div class="grow">${a.t}</div></div>`).join('') || '<div class="muted">Todo en orden. Nada pendiente hoy ✨</div>'}</div></div>
        <div class="panel"><div class="ph"><h3>🆕 Últimos activos dados de alta</h3></div><div class="pb lista">${recientes.map(a => `<div class="item click" data-a="${a.id}">${miniatura(a)}<div class="grow"><b>${esc(a.nombre)}</b><div class="small muted">${esc(a.codigo || '')} · ${fecha(a.fecha_alta)}</div></div>${badgeEstado(a.estado)}</div>`).join('') || '<div class="muted">Aún no hay activos</div>'}</div></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="panel"><div class="ph"><h3>⚡ Accesos rápidos</h3></div><div class="pb" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          ${puede('activos_crear') ? '<button class="btn" data-r="activo">💻 Nuevo activo</button>' : ''}${puede('personas_crear') ? '<button class="btn" data-r="persona">👤 Nueva ficha de usuario</button>' : ''}
          ${puede('prestamos') ? '<button class="btn" data-r="prestamo">🔁 Nuevo préstamo</button>' : ''}${puede('sims') ? '<button class="btn" data-r="sim">📶 Nueva línea SIM</button>' : ''}${puede('asignar') ? '<button class="btn" data-r="hoja">✍️ Hoja de entrega</button>' : ''}
          ${puede('exportar') ? '<button class="btn" data-r="excel">⬇️ Sacar Excel</button>' : ''}${puede('datos') ? '<button class="btn" data-r="graficas">📊 Ver gráficas</button>' : ''}</div></div>
        ${puede('historico') ? '<div class="panel"><div class="ph"><h3>🕘 Últimos movimientos</h3><a class="right small" data-r="hist">Ver todo</a></div><div class="pb" id="ult">…</div></div>' : ''}
      </div></div>`;
  on(el, '[data-ir]', 'click', (e, k) => { const [v, arg] = JSON.parse(k.dataset.ir); acc.ir(v, arg); });
  on(el, '[data-a]', 'click', (e, k) => acc.abrirActivo(+k.dataset.a));
  on(el, '[data-av]', 'click', (e, k) => {
    const [t, x] = avisos[+k.dataset.av].ir;
    if (t === 'prestamo') acc.abrirPrestamo(x); else if (t === 'impresora') acc.abrirImpresora(x); else if (t === 'activo') acc.abrirActivo(x); else acc.ir(t, x);
  });
  on(el, '[data-r]', 'click', async (e, b) => {
    const r = b.dataset.r;
    if (r === 'activo') acc.formActivo();
    if (r === 'persona') acc.formPersona();
    if (r === 'prestamo') acc.nuevoPrestamo({});
    if (r === 'sim') acc.formSim();
    if (r === 'hoja') (await import('./hoja.js')).hojaEntrega({});
    if (r === 'excel' || r === 'graficas') acc.ir('datos');
    if (r === 'hist') acc.ir('historico');
  });
  arrancarReloj(el);
  if (puede('historico')) inv('historico', { limite: 8 }).then(f => { const u = $('#ult', el); if (u) u.innerHTML = timeline(f); }).catch(() => {});
}

/** Buenos días de 6:00 a 12:59, buenas tardes de 13:00 a 19:59 y buenas noches de 20:00 a 5:59. */
export function saludo(d = new Date()) {
  const h = d.getHours();
  return h >= 6 && h < 13 ? ['Buenos días', '☀️'] : h >= 13 && h < 20 ? ['Buenas tardes', '⛅'] : ['Buenas noches', '🌙'];
}
const fechaLarga = (d) => d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const horaCorta = (d) => d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
let reloj = null;
/** Pone la hora al lado de la fecha y cambia el saludo cuando toca, mientras se ve el Inicio. */
function arrancarReloj(el) {
  clearInterval(reloj);
  const pintar = () => {
    const h1 = el.querySelector('#saludo');
    if (!h1 || !h1.isConnected) { clearInterval(reloj); return; }
    const d = new Date(), [s, ic] = saludo(d);
    h1.innerHTML = `${s}, ${esc(D.op.nombre.split(' ')[0])} <span class="saludo-ic">${ic}</span>`;
    el.querySelector('#hoy').innerHTML = `${fechaLarga(d)} <span class="reloj">🕒 ${horaCorta(d)}</span>`;
  };
  pintar();
  reloj = setInterval(pintar, 15000);
}
