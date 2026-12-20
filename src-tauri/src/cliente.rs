//! Conexión con el servidor: HTTPS con el certificado fijado por su huella (o válido para Windows),
//! sesión con token y órdenes que trabajan con archivos de este equipo.
use crate::sspi;
use crate::{fallo, Fallo, R};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{DigitallySignedStruct, SignatureScheme};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct CfgLocal {
    pub servidor: Option<String>,
    pub huella: Option<String>,
}

pub struct AppState {
    pub cfg_ruta: PathBuf,
    pub cache: PathBuf,
    pub cfg: Mutex<CfgLocal>,
    pub token: Mutex<Option<String>>,
    pub http: Mutex<Option<reqwest::Client>>,
}

pub fn huella_der(der: &[u8]) -> String {
    Sha256::digest(der).iter().map(|b| format!("{b:02X}")).collect::<Vec<_>>().join(":")
}

fn proveedor() -> Arc<rustls::crypto::CryptoProvider> {
    #[allow(deprecated)]
    Arc::new(rustls::crypto::ring::default_provider())
}

/// Acepta el certificado si su huella es la confirmada o si es válido para los certificados de Windows
/// (CA de la empresa). Anota siempre la huella vista para poder enseñársela al usuario.
#[derive(Debug)]
struct Verificador {
    huella: Option<String>,
    sistema: Option<Arc<rustls::client::WebPkiServerVerifier>>,
    vista: Arc<Mutex<Option<(String, bool)>>>,
    prov: Arc<rustls::crypto::CryptoProvider>,
}

impl ServerCertVerifier for Verificador {
    fn verify_server_cert(&self, cert: &CertificateDer<'_>, inter: &[CertificateDer<'_>], nombre: &ServerName<'_>, ocsp: &[u8], ahora: UnixTime) -> Result<ServerCertVerified, rustls::Error> {
        let h = huella_der(cert.as_ref());
        let valido_ca = self.sistema.as_ref().is_some_and(|v| v.verify_server_cert(cert, inter, nombre, ocsp, ahora).is_ok());
        *self.vista.lock().unwrap() = Some((h.clone(), valido_ca));
        if valido_ca || self.huella.as_deref() == Some(h.as_str()) {
            Ok(ServerCertVerified::assertion())
        } else {
            Err(rustls::Error::General(format!("HUELLA:{h}")))
        }
    }
    fn verify_tls12_signature(&self, m: &[u8], c: &CertificateDer<'_>, d: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(m, c, d, &self.prov.signature_verification_algorithms)
    }
    fn verify_tls13_signature(&self, m: &[u8], c: &CertificateDer<'_>, d: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(m, c, d, &self.prov.signature_verification_algorithms)
    }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.prov.signature_verification_algorithms.supported_schemes()
    }
}

fn verificador_sistema(prov: &Arc<rustls::crypto::CryptoProvider>) -> Option<Arc<rustls::client::WebPkiServerVerifier>> {
    let mut raices = rustls::RootCertStore::empty();
    for c in rustls_native_certs::load_native_certs().certs {
        let _ = raices.add(c);
    }
    if raices.is_empty() {
        return None;
    }
    rustls::client::WebPkiServerVerifier::builder_with_provider(Arc::new(raices), prov.clone()).build().ok()
}

fn cliente_http(huella: Option<String>, vista: Arc<Mutex<Option<(String, bool)>>>) -> R<reqwest::Client> {
    let prov = proveedor();
    let v = Verificador { huella, sistema: verificador_sistema(&prov), vista, prov: prov.clone() };
    let tls = rustls::ClientConfig::builder_with_provider(prov)
        .with_safe_default_protocol_versions()?
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(v))
        .with_no_client_auth();
    Ok(reqwest::Client::builder()
        .use_preconfigured_tls(tls)
        .no_proxy() // el servidor está en la red interna; el proxy de Windows solo se usa para GitHub
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(300))
        .user_agent(concat!("Inventario/", env!("CARGO_PKG_VERSION")))
        .build()?)
}

/// Normaliza lo que escribe el usuario: «servidor» → https://servidor:8443
fn normalizar(url: &str) -> R<String> {
    let mut u = url.trim().trim_end_matches('/').to_string();
    if u.is_empty() || u == "https:" {
        return fallo("Escribe la dirección del servidor");
    }
    if u.starts_with("http://") {
        u = u.replacen("http://", "https://", 1);
    }
    if !u.starts_with("https://") {
        u = format!("https://{u}");
    }
    let resto = &u["https://".len()..];
    let host = resto.split('/').next().unwrap_or("");
    if !host.contains(':') || host.starts_with('[') && !host.contains("]:") {
        u = format!("https://{host}:8443");
    } else {
        u = format!("https://{host}");
    }
    Ok(u)
}

fn texto_error(e: &reqwest::Error) -> String {
    let mut s = e.to_string();
    let mut f: Option<&dyn std::error::Error> = std::error::Error::source(e);
    while let Some(x) = f {
        s = format!("{s}: {x}");
        f = x.source();
    }
    s
}

fn huella_en_error(m: &str) -> Option<String> {
    m.split("HUELLA:").nth(1).map(|r| r.chars().take_while(|c| c.is_ascii_hexdigit() || *c == ':').collect())
}

impl AppState {
    fn guardar_cfg(&self) -> R<()> {
        if let Some(p) = self.cfg_ruta.parent() {
            let _ = std::fs::create_dir_all(p);
        }
        std::fs::write(&self.cfg_ruta, serde_json::to_string_pretty(&*self.cfg.lock().unwrap())?)?;
        Ok(())
    }

    fn base(&self) -> R<String> {
        self.cfg.lock().unwrap().servidor.clone().ok_or_else(|| Fallo("No hay servidor configurado".into()))
    }

    fn http(&self) -> R<reqwest::Client> {
        let mut g = self.http.lock().unwrap();
        if g.is_none() {
            *g = Some(cliente_http(self.cfg.lock().unwrap().huella.clone(), Default::default())?);
        }
        Ok(g.clone().unwrap())
    }

    fn token(&self) -> Option<String> {
        self.token.lock().unwrap().clone()
    }

    /// Petición al servidor. Los errores de la API llegan como {"error": "..."}; 401 → «SESION:».
    pub async fn pedir(&self, metodo: reqwest::Method, ruta: &str, cuerpo: Option<&Value>) -> R<Value> {
        let url = format!("{}/api/{ruta}", self.base()?);
        let mut rq = self.http()?.request(metodo, &url);
        if let Some(t) = self.token() {
            rq = rq.bearer_auth(t);
        }
        if let Some(c) = cuerpo {
            rq = rq.json(c);
        }
        let r = rq.send().await.map_err(|e| {
            let m = texto_error(&e);
            if let Some(h) = huella_en_error(&m) {
                Fallo(format!("HUELLA:{h}"))
            } else if e.is_connect() || e.is_timeout() {
                Fallo(format!("No se puede conectar con el servidor ({m})"))
            } else {
                Fallo(m)
            }
        })?;
        let estado = r.status();
        let v: Value = r.json().await.unwrap_or(Value::Null);
        if estado.is_success() {
            return Ok(v);
        }
        let msg = v.get("error").and_then(|e| e.as_str()).unwrap_or(estado.canonical_reason().unwrap_or("Error")).to_string();
        if estado == reqwest::StatusCode::UNAUTHORIZED && (ruta.starts_with("cmd/") || ruta.starts_with("admin/")) {
            *self.token.lock().unwrap() = None;
            return fallo(format!("SESION:{msg}"));
        }
        fallo(msg)
    }

    pub async fn cmd(&self, cmd: &str, args: Value) -> R<Value> {
        self.pedir(reqwest::Method::POST, &format!("cmd/{cmd}"), Some(&args)).await
    }

    /// Órdenes de administración del servidor (solo las acepta de un Súper Admin). Sin cuerpo es una consulta.
    pub async fn admin(&self, ruta: &str, cuerpo: Option<Value>) -> R<Value> {
        let metodo = if cuerpo.is_some() { reqwest::Method::POST } else { reqwest::Method::GET };
        self.pedir(metodo, &format!("admin/{ruta}"), cuerpo.as_ref()).await.map_err(|e| {
            if e.0 == "Not Found" {
                Fallo("El servidor es de una versión anterior a la 2.1.0: instala la nueva a mano una vez".into())
            } else {
                e
            }
        })
    }

    /// Archivo de adjuntos, con caché local (los nombres son únicos y no cambian).
    pub async fn archivo(&self, nombre: &str) -> R<Vec<u8>> {
        if nombre.is_empty() || nombre.contains(['/', '\\', ':']) || nombre.contains("..") {
            return fallo("Nombre no válido");
        }
        let local = self.cache.join(nombre);
        if let Ok(b) = std::fs::read(&local) {
            return Ok(b);
        }
        let url = format!("{}/api/archivo/{}", self.base()?, urlencoding::encode(nombre));
        let t = self.token().ok_or_else(|| Fallo("Sin sesión".into()))?;
        let r = self.http()?.get(&url).bearer_auth(t).send().await.map_err(|e| Fallo(texto_error(&e)))?;
        if !r.status().is_success() {
            return fallo("El archivo no está en el servidor");
        }
        let b = r.bytes().await?.to_vec();
        let _ = std::fs::create_dir_all(&self.cache);
        let _ = std::fs::write(&local, &b);
        Ok(b)
    }
}

pub fn cargar_cfg(ruta: &PathBuf) -> CfgLocal {
    std::fs::read_to_string(ruta).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

// ================= órdenes para la interfaz =================

#[tauri::command]
pub async fn estado(app: AppHandle, st: State<'_, AppState>) -> R<Value> {
    let cfg = st.cfg.lock().unwrap().clone();
    let mut out = json!({
        "version": app.package_info().version.to_string(),
        "servidor": cfg.servidor, "usuario_windows": sspi::usuario_actual(),
        "sesion": Value::Null, "info": Value::Null, "error": Value::Null, "huella_nueva": Value::Null,
    });
    if cfg.servidor.is_none() {
        return Ok(out);
    }
    match st.pedir(reqwest::Method::GET, "info", None).await {
        Ok(i) => out["info"] = i,
        Err(e) => {
            if let Some(h) = e.0.strip_prefix("HUELLA:") {
                out["huella_nueva"] = json!(h);
            } else {
                out["error"] = json!(e.0);
            }
            return Ok(out);
        }
    }
    if st.token().is_some() {
        match st.pedir(reqwest::Method::GET, "yo", None).await {
            Ok(v) => out["sesion"] = v["operador"].clone(),
            Err(_) => *st.token.lock().unwrap() = None,
        }
    }
    Ok(out)
}

/// Primer contacto con un servidor: devuelve su huella y si el certificado es de confianza para Windows.
#[tauri::command]
pub async fn conectar(url: String) -> R<Value> {
    let url = normalizar(&url)?;
    let vista: Arc<Mutex<Option<(String, bool)>>> = Default::default();
    // huella imposible: así siempre se anota la real sin rechazar por ella
    let c = cliente_http(None, vista.clone())?;
    let r = c.get(format!("{url}/api/info")).send().await;
    let (huella, valido) = vista.lock().unwrap().clone().unwrap_or_default();
    if huella.is_empty() {
        let m = r.err().map(|e| texto_error(&e)).unwrap_or_default();
        return fallo(format!("No se puede conectar con {url}. Comprueba la dirección y que el servicio esté en marcha. ({m})"));
    }
    // reintentar aceptando esa huella para leer /api/info
    let c = cliente_http(Some(huella.clone()), Default::default())?;
    let info: Value = c
        .get(format!("{url}/api/info"))
        .send()
        .await
        .map_err(|e| Fallo(format!("El servidor no responde: {}", texto_error(&e))))?
        .json()
        .await
        .map_err(|_| Fallo("Esa dirección no es un servidor del inventario".into()))?;
    if info.get("producto").and_then(|v| v.as_str()) != Some("Inventario") {
        return fallo("Esa dirección no es un servidor del inventario");
    }
    Ok(json!({ "url": url, "huella": huella, "confiable": valido, "info": info }))
}

#[tauri::command]
pub async fn aceptar_servidor(st: State<'_, AppState>, url: String, huella: String) -> R<()> {
    let url = normalizar(&url)?;
    {
        let mut c = st.cfg.lock().unwrap();
        if c.servidor.as_deref() != Some(url.as_str()) {
            let _ = std::fs::remove_dir_all(&st.cache);
        }
        c.servidor = Some(url);
        c.huella = Some(huella);
    }
    *st.http.lock().unwrap() = None;
    *st.token.lock().unwrap() = None;
    st.guardar_cfg()
}

#[tauri::command]
pub async fn olvidar_servidor(st: State<'_, AppState>) -> R<()> {
    let _ = st.pedir(reqwest::Method::POST, "logout", Some(&json!({}))).await;
    *st.cfg.lock().unwrap() = CfgLocal::default();
    *st.http.lock().unwrap() = None;
    *st.token.lock().unwrap() = None;
    let _ = std::fs::remove_dir_all(&st.cache);
    st.guardar_cfg()
}

fn equipo() -> String {
    std::env::var("COMPUTERNAME").unwrap_or_default()
}

#[tauri::command]
pub async fn login(st: State<'_, AppState>, modo: String, usuario: String, password: String) -> R<Value> {
    let v = st.pedir(reqwest::Method::POST, "login", Some(&json!({ "modo": modo, "usuario": usuario, "password": password, "equipo": equipo() }))).await?;
    *st.token.lock().unwrap() = v["token"].as_str().map(String::from);
    Ok(v["operador"].clone())
}

/// Acceso con la sesión de Windows (Kerberos o NTLM), en tantas vueltas como pida el servidor.
#[tauri::command]
pub async fn sso(st: State<'_, AppState>) -> R<Value> {
    let base = st.base()?;
    let host = base.trim_start_matches("https://").split(':').next().unwrap_or("").trim_matches(['[', ']']).to_string();
    let mut neg = sspi::Negociacion::nueva(&host)?;
    let mut entrada: Option<Vec<u8>> = None;
    let mut id: Option<String> = None;
    for _ in 0..4 {
        let t = neg.paso(entrada.as_deref())?;
        let v = st.pedir(reqwest::Method::POST, "sso", Some(&json!({ "token": B64.encode(&t), "id": id, "equipo": equipo() }))).await?;
        if let Some(tok) = v["token"].as_str() {
            *st.token.lock().unwrap() = Some(tok.to_string());
            return Ok(v["operador"].clone());
        }
        let Some(c) = v["continuar"].as_str() else { return fallo("Respuesta inesperada del servidor") };
        entrada = Some(B64.decode(c)?);
        id = v["id"].as_str().map(String::from);
    }
    fallo("El acceso con Windows no ha terminado")
}

#[tauri::command]
pub async fn logout(st: State<'_, AppState>) -> R<()> {
    let _ = st.pedir(reqwest::Method::POST, "logout", Some(&json!({}))).await;
    *st.token.lock().unwrap() = None;
    Ok(())
}

/// Cualquier orden del inventario: se ejecuta en el servidor con los permisos de la sesión.
#[tauri::command]
pub async fn api(st: State<'_, AppState>, cmd: String, args: Option<Value>) -> R<Value> {
    st.cmd(&cmd, args.unwrap_or(Value::Null)).await
}

/// Administración del servidor desde la app: Directorio Activo y actualizaciones.
#[tauri::command]
pub async fn admin(st: State<'_, AppState>, ruta: String, cuerpo: Option<Value>) -> R<Value> {
    if !["ad", "ad/detectar", "ad/probar", "actualizacion", "actualizacion/auto"].contains(&ruta.as_str()) {
        return fallo("Orden no válida");
    }
    st.admin(&ruta, cuerpo).await
}

#[tauri::command]
pub async fn abrir_consola(app: AppHandle, st: State<'_, AppState>) -> R<()> {
    app.opener().open_url(format!("{}/admin", st.base()?), None::<&str>)?;
    Ok(())
}

// ---------- archivos de este equipo ----------

async fn adjunto(st: &AppState, id: i64) -> R<(Vec<u8>, String, String)> {
    let i = st.cmd("adjunto_info", json!({ "id": id })).await?;
    let archivo = i["archivo"].as_str().unwrap_or("").to_string();
    let nombre = i["nombre"].as_str().unwrap_or("").to_string();
    Ok((st.archivo(&archivo).await?, archivo, nombre))
}

#[tauri::command]
pub async fn abrir_adjunto(app: AppHandle, st: State<'_, AppState>, id: i64) -> R<()> {
    let (b, archivo, nombre) = adjunto(&st, id).await?;
    let tmp = std::env::temp_dir().join("Inventario");
    std::fs::create_dir_all(&tmp)?;
    let limpio: String = nombre.chars().map(|c| if r#"\/:*?"<>|"#.contains(c) { '_' } else { c }).collect();
    let destino = tmp.join(if limpio.trim().is_empty() { archivo } else { limpio });
    std::fs::write(&destino, b)?;
    app.opener().open_path(destino.display().to_string(), None::<&str>)?;
    Ok(())
}

#[tauri::command]
pub async fn guardar_adjunto_como(st: State<'_, AppState>, id: i64, ruta: String) -> R<()> {
    let (b, _, _) = adjunto(&st, id).await?;
    std::fs::write(ruta, b)?;
    Ok(())
}

#[tauri::command]
pub async fn copia_seguridad(st: State<'_, AppState>, ruta: String) -> R<()> {
    let v = st.cmd("copia_seguridad", Value::Null).await?;
    std::fs::write(ruta, B64.decode(v.as_str().unwrap_or(""))?)?;
    Ok(())
}

#[tauri::command]
pub async fn exportar_excel(st: State<'_, AppState>, ruta: String, hojas: Value) -> R<()> {
    let v = st.cmd("exportar_excel", json!({ "hojas": hojas })).await?;
    std::fs::write(ruta, B64.decode(v.as_str().unwrap_or(""))?)?;
    Ok(())
}

#[tauri::command]
pub async fn abrir_excel(app: AppHandle, ruta: String) -> R<()> {
    if !ruta.to_lowercase().ends_with(".xlsx") {
        return fallo("Solo se abren archivos .xlsx");
    }
    app.opener().open_path(ruta, None::<&str>)?;
    Ok(())
}

#[derive(Serialize)]
pub struct Hoja {
    nombre: String,
    cabeceras: Vec<String>,
    filas: Vec<Vec<Value>>,
}

#[tauri::command]
pub async fn leer_excel(ruta: String) -> R<Vec<Hoja>> {
    use calamine::{open_workbook_auto, Data, Reader};
    let mut wb = open_workbook_auto(&ruta)?;
    let mut out = vec![];
    for nombre in wb.sheet_names().to_vec() {
        let Ok(rango) = wb.worksheet_range(&nombre) else { continue };
        let mut filas = rango.rows().map(|r| {
            r.iter()
                .map(|c| match c {
                    Data::Empty => Value::Null,
                    Data::String(s) => json!(s.trim()),
                    Data::Int(i) => json!(i),
                    Data::Float(f) => json!(f),
                    Data::Bool(b) => json!(b),
                    Data::DateTime(d) => d.as_datetime().map(|x| json!(x.date().format("%Y-%m-%d").to_string())).unwrap_or(Value::Null),
                    Data::DateTimeIso(s) => json!(s.get(..10).unwrap_or(s)),
                    Data::DurationIso(s) => json!(s),
                    Data::Error(_) => Value::Null,
                })
                .collect::<Vec<_>>()
        });
        let cabeceras = filas.next().map(|r| r.iter().map(|v| v.as_str().map(String::from).unwrap_or_else(|| v.to_string())).collect()).unwrap_or_default();
        let filas: Vec<Vec<Value>> = filas.filter(|r| r.iter().any(|v| !v.is_null())).collect();
        out.push(Hoja { nombre, cabeceras, filas });
    }
    Ok(out)
}

pub fn estado_de(app: &AppHandle) -> tauri::State<'_, AppState> {
    app.state::<AppState>()
}
