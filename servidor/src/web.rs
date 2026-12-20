//! API HTTPS para los clientes y consola web de administración (/admin).
use crate::{actualizar, ad, registro, sspi, tls, Ajustes};
use axum::body::Body;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Path as RutaUrl, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use inventario_core::comun::*;
use inventario_core::db;
use inventario_core::logica::{self, Estado};
use rusqlite::params;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub struct Sesion {
    pub persona: i64,
    pub origen: String,
    pub ip: String,
    pub equipo: String,
    pub desde: String,
    pub ultimo: Instant,
}

pub struct App {
    pub st: Arc<Estado>,
    pub dir: PathBuf,
    pub sesiones: Mutex<HashMap<String, Sesion>>,
    pub sspi: sspi::Sspi,
    pub huella: Mutex<String>,
    pub cert_propio: Mutex<bool>,
    pub reiniciar: tokio::sync::Notify,
    pub fallos: Mutex<HashMap<String, (u32, Instant)>>,
    pub puerto: Mutex<u16>,
    pub act: Mutex<actualizar::Estado>,
    /// Funciona como servicio de Windows (solo así puede actualizarse).
    pub servicio: bool,
}

// ---------- respuestas ----------

struct Error(StatusCode, String);
type Res = Result<Response, Error>;

impl From<Fallo> for Error {
    fn from(f: Fallo) -> Self {
        Error(StatusCode::BAD_REQUEST, f.0)
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}
fn ok(v: Value) -> Res {
    Ok(Json(v).into_response())
}
fn no_autorizado() -> Error {
    Error(StatusCode::UNAUTHORIZED, "La sesión ha caducado: vuelve a entrar".into())
}

fn token_nuevo() -> String {
    let mut b = [0u8; 32];
    let _ = getrandom::getrandom(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn token_de(h: &HeaderMap) -> Option<String> {
    h.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")).map(|s| s.trim().to_string())
}

async fn bloqueo<T: Send + 'static>(f: impl FnOnce() -> R<T> + Send + 'static) -> R<T> {
    tokio::task::spawn_blocking(f).await.map_err(|e| Fallo(e.to_string()))?
}

impl App {
    fn horas_sesion(&self) -> u64 {
        self.st.con(|c| Ok(db::cfg(c, "srv_sesion_horas"))).ok().and_then(|v| v.parse().ok()).unwrap_or(12).clamp(1, 720)
    }

    /// Operador de la sesión, leído de su ficha en cada petición (los cambios de permisos se aplican al momento).
    fn operador(&self, h: &HeaderMap) -> Result<Operador, Error> {
        let t = token_de(h).ok_or_else(no_autorizado)?;
        let max = Duration::from_secs(self.horas_sesion() * 3600);
        let pid = {
            let mut s = self.sesiones.lock().unwrap();
            let Some(x) = s.get_mut(&t) else { return Err(no_autorizado()) };
            if x.ultimo.elapsed() > max {
                s.remove(&t);
                return Err(no_autorizado());
            }
            x.ultimo = Instant::now();
            x.persona
        };
        match logica::operador_por_id(&self.st, pid)? {
            Some(o) => Ok(o),
            None => {
                self.sesiones.lock().unwrap().remove(&t);
                Err(Error(StatusCode::UNAUTHORIZED, "Ya no tienes acceso al inventario".into()))
            }
        }
    }

    fn superadmin(&self, h: &HeaderMap) -> Result<Operador, Error> {
        let o = self.operador(h)?;
        if o.rol != "superadmin" {
            return Err(Error(StatusCode::FORBIDDEN, "La consola del servidor es solo para Súper Admin".into()));
        }
        Ok(o)
    }

    fn abrir_sesion(&self, persona: i64, origen: &str, ip: &str, equipo: &str) -> R<Value> {
        let op = logica::operador_por_id(&self.st, persona)?.ok_or_else(|| Fallo("Sin acceso al inventario".into()))?;
        self.st.con(|c| {
            c.execute("UPDATE personas SET ultimo_acceso=? WHERE id=?", params![ahora(), persona])?;
            Ok(())
        })?;
        let t = token_nuevo();
        self.sesiones.lock().unwrap().insert(
            t.clone(),
            Sesion { persona, origen: origen.into(), ip: ip.into(), equipo: equipo.into(), desde: ahora(), ultimo: Instant::now() },
        );
        registro::info(&format!("Sesión ({origen}) de {} desde {ip} {equipo}", op.login));
        Ok(json!({ "token": t, "operador": op }))
    }

    /// Freno a la fuerza bruta: 8 fallos en 10 minutos desde la misma IP bloquean 10 minutos.
    fn frenado(&self, ip: &str) -> R<()> {
        let f = self.fallos.lock().unwrap();
        if let Some((n, t)) = f.get(ip) {
            if *n >= 8 && t.elapsed() < Duration::from_secs(600) {
                return fallo("Demasiados intentos fallidos: espera unos minutos");
            }
        }
        Ok(())
    }
    fn anotar_fallo(&self, ip: &str) {
        let mut f = self.fallos.lock().unwrap();
        let e = f.entry(ip.to_string()).or_insert((0, Instant::now()));
        if e.1.elapsed() > Duration::from_secs(600) {
            *e = (0, Instant::now());
        }
        e.0 += 1;
        e.1 = Instant::now();
    }
}

pub fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/", get(|| async { Redirect::to("/admin") }))
        .route("/admin", get(|| async { estatico("index.html") }))
        .route("/admin/{archivo}", get(|RutaUrl(a): RutaUrl<String>| async move { estatico(&a) }))
        .route("/api/info", get(info))
        .route("/api/login", post(login))
        .route("/api/sso", post(sso))
        .route("/api/logout", post(logout))
        .route("/api/yo", get(yo))
        .route("/api/cmd/{cmd}", post(comando))
        .route("/api/archivo/{nombre}", get(archivo))
        .route("/api/admin/estado", get(admin_estado))
        .route("/api/admin/primer_admin", post(primer_admin))
        .route("/api/admin/usuarios", get(admin_usuarios))
        .route("/api/admin/usuario_local", post(admin_usuario_local))
        .route("/api/admin/acceso", post(admin_acceso))
        .route("/api/admin/ad", get(admin_ad).post(admin_ad_guardar))
        .route("/api/admin/ad/probar", post(admin_ad_probar))
        .route("/api/admin/ad/sincronizar", post(admin_ad_sincronizar))
        .route("/api/admin/ad/detectar", post(admin_ad_detectar))
        .route("/api/admin/ad/grupos", get(admin_ad_grupos))
        .route("/api/admin/actualizacion", get(admin_act))
        .route("/api/admin/actualizacion/buscar", post(admin_act_buscar))
        .route("/api/admin/actualizacion/instalar", post(admin_act_instalar))
        .route("/api/admin/actualizacion/auto", post(admin_act_auto))
        .route("/api/admin/servidor", post(admin_servidor))
        .route("/api/admin/certificado", post(admin_certificado))
        .route("/api/admin/copias", get(admin_copias).post(admin_copia_ahora))
        .route("/api/admin/copias/{nombre}", get(admin_copia_bajar))
        .route("/api/admin/sesiones/cerrar", post(admin_cerrar_sesion))
        .layer(DefaultBodyLimit::max(100 * 1024 * 1024))
        .with_state(app)
}

fn estatico(a: &str) -> Response {
    let (tipo, cuerpo): (&str, &'static [u8]) = match a {
        "index.html" => ("text/html; charset=utf-8", include_bytes!("../consola/index.html")),
        "consola.js" => ("text/javascript; charset=utf-8", include_bytes!("../consola/consola.js")),
        "consola.css" => ("text/css; charset=utf-8", include_bytes!("../consola/consola.css")),
        "logo.png" => ("image/png", include_bytes!("../../ui/logo.png")),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    ([(header::CONTENT_TYPE, tipo), (header::CACHE_CONTROL, "no-cache")], cuerpo).into_response()
}

// ---------- acceso ----------

async fn info(State(app): State<Arc<App>>) -> Res {
    let cfg = ad::Config::leer(&app.st);
    let empresa = app.st.con(|c| Ok(db::cfg(c, "empresa_nombre"))).unwrap_or_default();
    ok(json!({
        "producto": "Inventario", "version": VERSION, "empresa": empresa,
        "ad": cfg.activo, "sso": cfg.activo && cfg.sso, "dominio": cfg.dominio,
        "equipo": std::env::var("COMPUTERNAME").unwrap_or_default(),
    }))
}

async fn login(State(app): State<Arc<App>>, ConnectInfo(dir): ConnectInfo<SocketAddr>, Json(a): Json<Value>) -> Res {
    let ip = dir.ip().to_string();
    app.frenado(&ip)?;
    let modo: String = logica::opt(&a, "modo")?.unwrap_or_else(|| "local".into());
    let usuario: String = logica::arg(&a, "usuario")?;
    let password: String = logica::opt(&a, "password")?.unwrap_or_default();
    let equipo: String = logica::opt(&a, "equipo")?.unwrap_or_default();
    let usuario = usuario.trim().to_string();
    let r: R<i64> = if modo == "ad" {
        ad::login_password(&app.st, &usuario, &password).await
    } else {
        let st = app.st.clone();
        let u = usuario.clone();
        bloqueo(move || {
            st.con(|c| {
                let f = db::filas(c, "SELECT * FROM personas WHERE login=? COLLATE NOCASE AND COALESCE(origen,'local')<>'ad'", &[rusqlite::types::Value::Text(u)])?;
                let Some(f) = f.into_iter().next() else { return fallo("Usuario o contraseña incorrectos") };
                let h = f.get("pass_hash").and_then(|v| v.as_str()).unwrap_or("");
                if h.is_empty() || !verificar_password(&password, h) {
                    return fallo("Usuario o contraseña incorrectos");
                }
                if f.get("activo").and_then(|v| v.as_i64()) != Some(1) {
                    return fallo("Este usuario está dado de baja");
                }
                logica::operador_de(&f).map(|o| o.id).ok_or_else(|| Fallo("Este usuario no tiene acceso a la app".into()))
            })
        })
        .await
    };
    match r {
        Ok(id) => ok(app.abrir_sesion(id, if modo == "ad" { "AD" } else { "local" }, &ip, &equipo)?),
        Err(e) => {
            app.anotar_fallo(&ip);
            registro::info(&format!("Inicio de sesión rechazado ({modo}) para «{usuario}» desde {ip}: {}", e.0));
            Err(e.into())
        }
    }
}

async fn sso(State(app): State<Arc<App>>, ConnectInfo(dir): ConnectInfo<SocketAddr>, Json(a): Json<Value>) -> Res {
    let ip = dir.ip().to_string();
    app.frenado(&ip)?;
    let id: Option<String> = logica::opt(&a, "id")?;
    let token = B64.decode(logica::arg::<String>(&a, "token")?.trim()).map_err(|e| Fallo(e.to_string()))?;
    let equipo: String = logica::opt(&a, "equipo")?.unwrap_or_default();
    let app2 = app.clone();
    let paso = bloqueo(move || app2.sspi.paso(id, &token)).await;
    match paso {
        Ok(sspi::Paso::Continuar(id, t)) => ok(json!({ "continuar": B64.encode(t), "id": id })),
        Ok(sspi::Paso::Hecho(cuenta)) => match ad::login_windows(&app.st, &cuenta).await {
            Ok(pid) => ok(app.abrir_sesion(pid, "Windows", &ip, &equipo)?),
            Err(e) => {
                registro::info(&format!("SSO rechazado para {cuenta} desde {ip}: {}", e.0));
                Err(e.into())
            }
        },
        Err(e) => {
            app.anotar_fallo(&ip);
            Err(e.into())
        }
    }
}

async fn logout(State(app): State<Arc<App>>, h: HeaderMap) -> Res {
    if let Some(t) = token_de(&h) {
        app.sesiones.lock().unwrap().remove(&t);
    }
    ok(Value::Null)
}

async fn yo(State(app): State<Arc<App>>, h: HeaderMap) -> Res {
    let op = app.operador(&h)?;
    let origen = app.sesiones.lock().unwrap().get(&token_de(&h).unwrap_or_default()).map(|s| s.origen.clone()).unwrap_or_default();
    ok(json!({ "operador": op, "origen": origen, "version": VERSION }))
}

async fn comando(State(app): State<Arc<App>>, h: HeaderMap, RutaUrl(cmd): RutaUrl<String>, cuerpo: Option<Json<Value>>) -> Res {
    let op = app.operador(&h)?;
    let a = cuerpo.map(|j| j.0).unwrap_or(Value::Null);
    let st = app.st.clone();
    let v = bloqueo(move || logica::despachar(&st, &op, &cmd, &a)).await?;
    ok(v)
}

fn tipo_mime(n: &str) -> &'static str {
    match n.rsplit('.').next().unwrap_or("").to_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "pdf" => "application/pdf",
        "html" => "text/html; charset=utf-8",
        _ => "application/octet-stream",
    }
}

async fn archivo(State(app): State<Arc<App>>, h: HeaderMap, RutaUrl(nombre): RutaUrl<String>) -> Res {
    app.operador(&h)?;
    if !logica::archivo_seguro(&nombre) {
        return Err(Error(StatusCode::NOT_FOUND, "No existe".into()));
    }
    let ruta = app.st.adjuntos().join(&nombre);
    let b = tokio::fs::read(&ruta).await.map_err(|_| Error(StatusCode::NOT_FOUND, "No existe".into()))?;
    Ok(([(header::CONTENT_TYPE, tipo_mime(&nombre)), (header::CACHE_CONTROL, "private, max-age=31536000, immutable")], Body::from(b)).into_response())
}

// ---------- consola ----------

fn es_local(d: &SocketAddr) -> bool {
    d.ip().is_loopback()
}

fn hay_superadmin(st: &Estado) -> bool {
    st.con(|c| logica::contar_superadmins(c)).unwrap_or(0) > 0
}

async fn admin_estado(State(app): State<Arc<App>>, h: HeaderMap, ConnectInfo(d): ConnectInfo<SocketAddr>) -> Res {
    if !hay_superadmin(&app.st) {
        return ok(json!({ "necesita_admin": true, "local": es_local(&d) }));
    }
    let op = app.superadmin(&h)?;
    let sesiones: Vec<Value> = {
        let s = app.sesiones.lock().unwrap();
        s.iter()
            .map(|(t, x)| {
                let nombre = app.st.con(|c| Ok(db::nombre_persona(c, x.persona))).unwrap_or_default();
                json!({ "id": &t[..12], "persona": nombre, "origen": x.origen, "ip": x.ip, "equipo": x.equipo, "desde": x.desde, "inactiva_min": x.ultimo.elapsed().as_secs() / 60, "propia": token_de(&h).as_deref() == Some(t.as_str()) })
            })
            .collect()
    };
    let (n_act, n_per, cfgs) = app.st.con(|c| {
        let a: i64 = c.query_row("SELECT COUNT(*) FROM activos", [], |r| r.get(0))?;
        let p: i64 = c.query_row("SELECT COUNT(*) FROM personas", [], |r| r.get(0))?;
        Ok((a, p, logica::config_todo(c)?))
    })?;
    let g = |k: &str, d: &str| cfgs.get(k).filter(|v| !v.is_empty()).cloned().unwrap_or_else(|| d.to_string());
    let tam = std::fs::metadata(app.dir.join("inventario.db")).map(|m| m.len()).unwrap_or(0);
    ok(json!({
        "necesita_admin": false, "operador": op, "version": VERSION, "datos": app.dir.display().to_string(),
        "equipo": std::env::var("COMPUTERNAME").unwrap_or_default(),
        "puerto": *app.puerto.lock().unwrap(), "huella": *app.huella.lock().unwrap(), "cert_propio": *app.cert_propio.lock().unwrap(),
        "sesiones": sesiones, "activos": n_act, "personas": n_per, "tam_db": tam,
        "sesion_horas": g("srv_sesion_horas", "12"), "copia_hora": g("srv_copia_hora", "02:00"), "copia_conservar": g("srv_copia_conservar", "14"),
        "copia_ultima": g("srv_copia_ultima", ""), "registro": registro::ultimas(60),
    }))
}

async fn primer_admin(State(app): State<Arc<App>>, ConnectInfo(d): ConnectInfo<SocketAddr>, Json(a): Json<Value>) -> Res {
    if hay_superadmin(&app.st) {
        return Err(Error(StatusCode::FORBIDDEN, "Ya hay un Súper Admin".into()));
    }
    if !es_local(&d) {
        return Err(Error(StatusCode::FORBIDDEN, "El primer Súper Admin se crea desde el propio servidor (https://localhost:puerto/admin)".into()));
    }
    let s = |k: &str| a.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let id = logica::crear_usuario_local(&app.st, "Instalación", &s("nombre"), &s("apellidos"), &s("email"), &s("login"), &s("password"), "superadmin", &[])?;
    ok(app.abrir_sesion(id, "local", &d.ip().to_string(), "consola")?)
}

async fn admin_usuarios(State(app): State<Arc<App>>, h: HeaderMap) -> Res {
    app.superadmin(&h)?;
    let v = app.st.con(|c| {
        db::filas(
            c,
            "SELECT id, nombre, apellidos, email, departamento, cargo, activo, login, rol, permisos, COALESCE(origen,'local') AS origen, ad_sam,
                    COALESCE(permisos_manual,0) AS permisos_manual, ultimo_acceso, (pass_hash IS NOT NULL) AS tiene_pass
             FROM personas WHERE login IS NOT NULL OR origen='ad' OR rol IS NOT NULL ORDER BY nombre, apellidos",
            &[],
        )
    })?;
    ok(json!({ "usuarios": v, "permisos": PERMISOS.iter().map(|(a, b)| json!([a, b])).collect::<Vec<_>>(), "permisos_admin": PERMISOS_ADMIN }))
}

async fn admin_usuario_local(State(app): State<Arc<App>>, h: HeaderMap, Json(a): Json<Value>) -> Res {
    let op = app.superadmin(&h)?;
    let s = |k: &str| a.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let rol = s("rol");
    let permisos: Vec<String> = match rol.as_str() {
        "admin" => PERMISOS_ADMIN.iter().map(|x| x.to_string()).collect(),
        _ => logica::opt(&a, "permisos")?.unwrap_or_default(),
    };
    let id = logica::crear_usuario_local(&app.st, &op.nombre, &s("nombre"), &s("apellidos"), &s("email"), &s("login"), &s("password"), &rol, &permisos)?;
    ok(json!(id))
}

async fn admin_acceso(State(app): State<Arc<App>>, h: HeaderMap, Json(a): Json<Value>) -> Res {
    let op = app.superadmin(&h)?;
    let st = app.st.clone();
    bloqueo(move || logica::guardar_acceso(&st, &op, &a)).await?;
    ok(Value::Null)
}

async fn admin_ad(State(app): State<Arc<App>>, h: HeaderMap) -> Res {
    app.superadmin(&h)?;
    ok(ad::config_json(&app.st))
}

async fn admin_ad_guardar(State(app): State<Arc<App>>, h: HeaderMap, Json(a): Json<Value>) -> Res {
    let op = app.superadmin(&h)?;
    ad::guardar_config(&app.st, &op.nombre, &a)?;
    registro::info(&format!("Configuración del Directorio Activo cambiada por {}", op.login));
    ok(ad::config_json(&app.st))
}

async fn admin_ad_probar(State(app): State<Arc<App>>, h: HeaderMap, Json(a): Json<Value>) -> Res {
    app.superadmin(&h)?;
    ok(ad::probar(&app.st, logica::opt(&a, "usuario")?).await?)
}

async fn admin_ad_sincronizar(State(app): State<Arc<App>>, h: HeaderMap) -> Res {
    app.superadmin(&h)?;
    ok(ad::sincronizar(&app.st).await?)
}

async fn admin_ad_detectar(State(app): State<Arc<App>>, h: HeaderMap, Json(a): Json<Value>) -> Res {
    app.superadmin(&h)?;
    let s = |k: &str| a.get(k).and_then(|v| v.as_str()).unwrap_or("");
    ok(ad::detectar(s("dominio"), s("servidores")).await?)
}

async fn admin_ad_grupos(State(app): State<Arc<App>>, h: HeaderMap) -> Res {
    app.superadmin(&h)?;
    ok(ad::listar_grupos(&app.st).await?)
}

async fn admin_act(State(app): State<Arc<App>>, h: HeaderMap) -> Res {
    app.superadmin(&h)?;
    ok(actualizar::json_estado(&app))
}

async fn admin_act_buscar(State(app): State<Arc<App>>, h: HeaderMap) -> Res {
    app.superadmin(&h)?;
    actualizar::buscar(&app).await?;
    ok(actualizar::json_estado(&app))
}

/// Sin cuerpo, el servidor descarga la versión de GitHub; con `sobre` e `instalador` (base64) instala lo que envía la app cliente.
async fn admin_act_instalar(State(app): State<Arc<App>>, h: HeaderMap, Json(a): Json<Value>) -> Res {
    let op = app.superadmin(&h)?;
    let version = match logica::opt::<String>(&a, "sobre")? {
        Some(sobre) => {
            let b = B64.decode(logica::arg::<String>(&a, "instalador")?).map_err(|e| Fallo(e.to_string()))?;
            actualizar::instalar_recibido(&app, &sobre, b, &op.login).await?
        }
        None => actualizar::instalar_de_github(&app, &op.login).await?,
    };
    ok(json!({ "version": version }))
}

async fn admin_act_auto(State(app): State<Arc<App>>, h: HeaderMap, Json(a): Json<Value>) -> Res {
    let op = app.superadmin(&h)?;
    let auto: bool = logica::arg(&a, "auto")?;
    logica::guardar_config(&app.st, &op.nombre, HashMap::from([("srv_act_auto".to_string(), if auto { "1" } else { "0" }.to_string())]))?;
    ok(actualizar::json_estado(&app))
}

async fn admin_servidor(State(app): State<Arc<App>>, h: HeaderMap, Json(a): Json<Value>) -> Res {
    let op = app.superadmin(&h)?;
    let mut valores = HashMap::new();
    for k in ["sesion_horas", "copia_hora", "copia_conservar"] {
        if let Some(v) = a.get(k).and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_i64().map(|n| n.to_string()))) {
            valores.insert(format!("srv_{k}"), v.trim().to_string());
        }
    }
    if let Some(hh) = valores.get("srv_copia_hora") {
        if chrono::NaiveTime::parse_from_str(hh, "%H:%M").is_err() {
            return Err(Fallo("La hora de la copia debe ser HH:MM".into()).into());
        }
    }
    logica::guardar_config(&app.st, &op.nombre, valores)?;
    let mut reinicio = false;
    if let Some(p) = a.get("puerto").and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))) {
        let p = p as u16;
        if p != *app.puerto.lock().unwrap() {
            if p == 0 {
                return Err(Fallo("Puerto no válido".into()).into());
            }
            std::net::TcpListener::bind(("0.0.0.0", p)).map_err(|e| Fallo(format!("El puerto {p} no está libre: {e}")))?;
            let mut aj = Ajustes::leer(&app.dir);
            aj.puerto = p;
            aj.guardar(&app.dir)?;
            crate::abrir_cortafuegos(p);
            registro::info(&format!("Puerto cambiado a {p} por {}", op.login));
            reinicio = true;
        }
    }
    if reinicio {
        let app2 = app.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(800)).await;
            app2.reiniciar.notify_one();
        });
    }
    ok(json!({ "reinicio": reinicio }))
}

async fn admin_certificado(State(app): State<Arc<App>>, h: HeaderMap, Json(a): Json<Value>) -> Res {
    let op = app.superadmin(&h)?;
    let regenerar = a.get("regenerar").and_then(|v| v.as_bool()).unwrap_or(false);
    let huella = if regenerar {
        tls::generar(&app.dir)?.huella
    } else {
        let cert: String = logica::arg(&a, "cert")?;
        let clave: String = logica::arg(&a, "clave")?;
        tls::instalar_externo(&app.dir, &cert, &clave)?
    };
    registro::info(&format!("Certificado HTTPS cambiado por {} (huella {huella})", op.login));
    let app2 = app.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(800)).await;
        app2.reiniciar.notify_one();
    });
    ok(json!({ "huella": huella }))
}

pub fn hacer_copia(app: &App, motivo: &str) -> R<String> {
    let d = app.dir.join("copias");
    std::fs::create_dir_all(&d)?;
    let b = logica::copia_bytes(&app.st)?;
    let nombre = format!("inventario-{}.db", chrono::Local::now().format("%Y%m%d-%H%M%S"));
    std::fs::write(d.join(&nombre), b)?;
    let conservar: usize = app.st.con(|c| Ok(db::cfg(c, "srv_copia_conservar"))).ok().and_then(|v| v.parse().ok()).unwrap_or(14).max(1);
    let mut todas: Vec<_> = std::fs::read_dir(&d)?.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().to_string()).filter(|n| n.starts_with("inventario-") && n.ends_with(".db")).collect();
    todas.sort();
    while todas.len() > conservar {
        let _ = std::fs::remove_file(d.join(todas.remove(0)));
    }
    app.st.con(|c| {
        c.execute("INSERT OR REPLACE INTO config(clave,valor) VALUES('srv_copia_ultima',?)", [format!("{} ({motivo})", ahora())])?;
        Ok(())
    })?;
    registro::info(&format!("Copia de seguridad {nombre} ({motivo})"));
    Ok(nombre)
}

async fn admin_copias(State(app): State<Arc<App>>, h: HeaderMap) -> Res {
    app.superadmin(&h)?;
    let d = app.dir.join("copias");
    let mut v: Vec<Value> = std::fs::read_dir(&d)
        .map(|r| {
            r.filter_map(|e| e.ok())
                .filter(|e| e.file_name().to_string_lossy().ends_with(".db"))
                .map(|e| json!({ "nombre": e.file_name().to_string_lossy(), "tam": e.metadata().map(|m| m.len()).unwrap_or(0) }))
                .collect()
        })
        .unwrap_or_default();
    v.sort_by(|a, b| b["nombre"].as_str().cmp(&a["nombre"].as_str()));
    ok(json!({ "copias": v, "carpeta": d.display().to_string() }))
}

async fn admin_copia_ahora(State(app): State<Arc<App>>, h: HeaderMap) -> Res {
    let op = app.superadmin(&h)?;
    let app2 = app.clone();
    let n = bloqueo(move || hacer_copia(&app2, &format!("manual, {}", op.login))).await?;
    ok(json!(n))
}

async fn admin_copia_bajar(State(app): State<Arc<App>>, h: HeaderMap, RutaUrl(nombre): RutaUrl<String>) -> Res {
    app.superadmin(&h)?;
    if !logica::archivo_seguro(&nombre) || !nombre.ends_with(".db") {
        return Err(Error(StatusCode::NOT_FOUND, "No existe".into()));
    }
    let b = tokio::fs::read(app.dir.join("copias").join(&nombre)).await.map_err(|_| Error(StatusCode::NOT_FOUND, "No existe".into()))?;
    Ok((
        [(header::CONTENT_TYPE, "application/octet-stream".to_string()), (header::CONTENT_DISPOSITION, format!("attachment; filename=\"{nombre}\""))],
        Body::from(b),
    )
        .into_response())
}

async fn admin_cerrar_sesion(State(app): State<Arc<App>>, h: HeaderMap, Json(a): Json<Value>) -> Res {
    app.superadmin(&h)?;
    let id: String = logica::arg(&a, "id")?;
    app.sesiones.lock().unwrap().retain(|t, _| !t.starts_with(&id));
    ok(Value::Null)
}
