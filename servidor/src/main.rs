//! Servidor de Inventario.
//!
//!   inventario-servidor                   arranca en primer plano (pruebas)
//!   inventario-servidor instalar [--puerto 8443] [--datos C:\ProgramData\Inventario]
//!   inventario-servidor desinstalar
//!   inventario-servidor abrir             abre la consola web en el navegador
//!   inventario-servidor huella            muestra la huella del certificado HTTPS
//!   inventario-servidor servicio          (lo usa Windows al arrancar el servicio)
mod actualizar;
mod ad;
mod dominio;
mod registro;
mod sspi;
mod tls;
mod web;

use inventario_core::comun::*;
use inventario_core::logica::{self, Estado};
use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use web::App;

pub const SERVICIO: &str = "InventarioServidor";

#[derive(Serialize, Deserialize, Clone)]
pub struct Ajustes {
    pub puerto: u16,
    #[serde(default = "todas")]
    pub escuchar: String,
}
fn todas() -> String {
    "0.0.0.0".into()
}

impl Ajustes {
    pub fn leer(dir: &Path) -> Ajustes {
        std::fs::read_to_string(dir.join("servidor.json"))
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or(Ajustes { puerto: 8443, escuchar: todas() })
    }
    pub fn guardar(&self, dir: &Path) -> R<()> {
        std::fs::write(dir.join("servidor.json"), serde_json::to_string_pretty(self)?)?;
        Ok(())
    }
}

fn dir_defecto() -> PathBuf {
    PathBuf::from(std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into())).join("Inventario")
}

fn opcion(args: &[String], nombre: &str) -> Option<String> {
    args.iter().position(|a| a == nombre).and_then(|i| args.get(i + 1)).cloned()
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let orden = args.get(1).map(|s| s.as_str()).unwrap_or("");
    let dir = opcion(&args, "--datos").map(PathBuf::from);
    // al actualizar se conserva la carpeta de datos con la que se instaló el servicio
    let dir = if orden == "instalar" { dir.or_else(datos_del_servicio) } else { dir }.unwrap_or_else(dir_defecto);
    let r = match orden {
        "servicio" => servicio::lanzar(),
        "instalar" => instalar(&dir, opcion(&args, "--puerto").and_then(|p| p.parse().ok())),
        "desinstalar" => desinstalar(),
        "abrir" => {
            let p = Ajustes::leer(&dir).puerto;
            let _ = std::process::Command::new("explorer").arg(format!("https://localhost:{p}/admin")).spawn();
            Ok(())
        }
        "huella" => preparar(&dir).and_then(|_| tls::cargar(&dir)).map(|c| println!("{}", c.huella)),
        "" | "consola" | "--datos" => {
            let rt = tokio::runtime::Runtime::new().expect("tokio");
            rt.block_on(async {
                let parar = async {
                    let _ = tokio::signal::ctrl_c().await;
                };
                ejecutar(dir, false, parar).await
            })
        }
        _ => {
            eprintln!("Órdenes: instalar [--puerto N] [--datos CARPETA] | desinstalar | abrir | huella | consola");
            Ok(())
        }
    };
    if let Err(e) = r {
        registro::error(&e.0);
        eprintln!("Error: {}", e.0);
        std::process::exit(1);
    }
}

/// Crea la carpeta de datos y deja que solo SYSTEM y Administradores la lean (contiene la clave y la base de datos).
fn preparar(dir: &Path) -> R<()> {
    let nueva = !dir.exists();
    std::fs::create_dir_all(dir.join("adjuntos"))?;
    std::fs::create_dir_all(dir.join("copias"))?;
    registro::iniciar(dir);
    if nueva {
        let _ = std::process::Command::new("icacls")
            .arg(dir)
            .args(["/inheritance:r", "/grant:r", "*S-1-5-18:(OI)(CI)F", "/grant:r", "*S-1-5-32-544:(OI)(CI)F", "/Q"])
            .output();
    }
    Ok(())
}

pub fn abrir_cortafuegos(puerto: u16) {
    let _ = std::process::Command::new("netsh").args(["advfirewall", "firewall", "delete", "rule", "name=Inventario - Servidor"]).output();
    let _ = std::process::Command::new("netsh")
        .args(["advfirewall", "firewall", "add", "rule", "name=Inventario - Servidor", "dir=in", "action=allow", "protocol=TCP", &format!("localport={puerto}")])
        .output();
}

async fn ejecutar(dir: PathBuf, servicio: bool, parar: impl std::future::Future<Output = ()>) -> R<()> {
    preparar(&dir)?;
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let st = Arc::new(Estado::abrir(dir.clone())?);
    let aj = Ajustes::leer(&dir);
    let app = Arc::new(App {
        st,
        dir: dir.clone(),
        sesiones: Mutex::new(Default::default()),
        sspi: Default::default(),
        huella: Mutex::new(String::new()),
        cert_propio: Mutex::new(true),
        reiniciar: tokio::sync::Notify::new(),
        fallos: Mutex::new(Default::default()),
        puerto: Mutex::new(aj.puerto),
        act: Default::default(),
        servicio,
    });
    registro::info(&format!("Inventario servidor {} · datos en {}", web::VERSION, dir.display()));
    tokio::spawn(tareas(app.clone()));
    tokio::pin!(parar);
    loop {
        let aj = Ajustes::leer(&dir);
        let cert = tls::cargar(&dir)?;
        *app.huella.lock().unwrap() = cert.huella.clone();
        *app.cert_propio.lock().unwrap() = cert.propio;
        *app.puerto.lock().unwrap() = aj.puerto;
        let rc = axum_server::tls_rustls::RustlsConfig::from_pem(cert.cert_pem.into_bytes(), cert.clave_pem.into_bytes()).await.map_err(|e| Fallo(format!("Certificado no válido: {e}")))?;
        let dir_red: SocketAddr = format!("{}:{}", aj.escuchar, aj.puerto).parse().map_err(|e| Fallo(format!("Dirección no válida: {e}")))?;
        registro::info(&format!("Escuchando en https://{}:{}/ · consola en /admin · huella {}", std::env::var("COMPUTERNAME").unwrap_or_default().to_lowercase(), aj.puerto, cert.huella));
        let srv = axum_server::bind_rustls(dir_red, rc).serve(web::router(app.clone()).into_make_service_with_connect_info::<SocketAddr>());
        tokio::select! {
            r = srv => {
                r.map_err(|e| Fallo(format!("No se puede escuchar en el puerto {}: {e}", aj.puerto)))?;
                break;
            }
            _ = app.reiniciar.notified() => {
                registro::info("Reiniciando el servicio HTTPS con los nuevos ajustes");
                continue;
            }
            _ = &mut parar => {
                registro::info("Servidor detenido");
                break;
            }
        }
    }
    Ok(())
}

/// Tareas periódicas: préstamos (cada 10 min), impresoras en la red (cada 5 min), sincronización del AD, copia diaria y actualizaciones.
async fn tareas(app: Arc<App>) {
    let mut ultima_prestamos: Option<Instant> = None;
    let mut ultima_sync: Option<Instant> = None;
    let mut ultima_impresoras: Option<Instant> = None;
    let mut act: Option<tokio::task::JoinHandle<()>> = None;
    loop {
        if ultima_prestamos.is_none_or(|t| t.elapsed() >= Duration::from_secs(600)) {
            ultima_prestamos = Some(Instant::now());
            let st = app.st.clone();
            match tokio::task::spawn_blocking(move || logica::procesar_prestamos(&st, false)).await {
                Ok(Ok((a, e))) if a + e > 0 => registro::info(&format!("Préstamos: {a} activados, {e} avisos enviados")),
                Ok(Err(e)) => registro::error(&format!("Préstamos: {}", e.0)),
                _ => {}
            }
        }
        if ultima_impresoras.is_none_or(|t| t.elapsed() >= Duration::from_secs(300)) {
            ultima_impresoras = Some(Instant::now());
            let st = app.st.clone();
            if let Ok(Err(e)) = tokio::task::spawn_blocking(move || logica::comprobar_impresoras(&st)).await {
                registro::error(&format!("Impresoras: {}", e.0));
            }
        }
        let cfg = ad::Config::leer(&app.st);
        if cfg.activo && cfg.sync_activo && ultima_sync.is_none_or(|t| t.elapsed() >= Duration::from_secs(cfg.sync_minutos * 60)) {
            ultima_sync = Some(Instant::now());
            if let Err(e) = ad::sincronizar(&app.st).await {
                registro::error(&format!("Sincronización AD: {}", e.0));
            }
        }
        // copia diaria a la hora configurada
        let (hora, ultima) = app
            .st
            .con(|c| Ok((inventario_core::db::cfg(c, "srv_copia_hora"), inventario_core::db::cfg(c, "srv_copia_ultima"))))
            .unwrap_or_default();
        let hora = if hora.is_empty() { "02:00".to_string() } else { hora };
        let ahora_l = chrono::Local::now();
        if ahora_l.format("%H:%M").to_string() >= hora && !ultima.starts_with(&ahora_l.format("%Y-%m-%d").to_string()) {
            let app2 = app.clone();
            if let Ok(Err(e)) = tokio::task::spawn_blocking(move || web::hacer_copia(&app2, "diaria")).await {
                registro::error(&format!("Copia de seguridad: {}", e.0));
            }
        }
        // aparte: una descarga lenta no debe retrasar los préstamos ni las copias
        if act.as_ref().is_none_or(|t| t.is_finished()) {
            let app2 = app.clone();
            act = Some(tokio::spawn(async move { actualizar::tarea(&app2).await }));
        }
        // sesiones caducadas
        {
            let max = Duration::from_secs(24 * 30 * 3600);
            app.sesiones.lock().unwrap().retain(|_, s| s.ultimo.elapsed() < max);
        }
        tokio::time::sleep(Duration::from_secs(30)).await;
    }
}

// ================= servicio de Windows =================

/// Carpeta de datos (`--datos`) con la que está registrado el servicio, si ya existe.
fn datos_del_servicio() -> Option<PathBuf> {
    use windows_service::service::ServiceAccess;
    use windows_service::service_manager::*;
    let m = ServiceManager::local_computer(None::<&str>, ServiceManagerAccess::CONNECT).ok()?;
    let c = m.open_service(SERVICIO, ServiceAccess::QUERY_CONFIG).ok()?.query_config().ok()?;
    datos_en_orden(&c.executable_path.to_string_lossy())
}

fn datos_en_orden(linea: &str) -> Option<PathBuf> {
    let d = linea.split_once("--datos")?.1.trim().trim_matches('"');
    (!d.is_empty()).then(|| PathBuf::from(d))
}

/// Espera a que el servicio escuche de verdad: si la versión nueva no arranca, el instalador repone la anterior.
fn esperar_arranque(s: &windows_service::service::Service, aj: &Ajustes) -> R<()> {
    use windows_service::service::ServiceState;
    let ip = if aj.escuchar == "0.0.0.0" { "127.0.0.1" } else { &aj.escuchar };
    let dir: SocketAddr = format!("{ip}:{}", aj.puerto).parse()?;
    for _ in 0..60 {
        std::thread::sleep(Duration::from_millis(500));
        let estado = s.query_status().map_err(|e| Fallo(e.to_string()))?.current_state;
        if estado == ServiceState::Stopped {
            return fallo("El servicio se ha detenido al arrancar: mira servidor.log");
        }
        if estado == ServiceState::Running && std::net::TcpStream::connect_timeout(&dir, Duration::from_secs(1)).is_ok() {
            return Ok(());
        }
    }
    fallo(format!("El servicio no responde en el puerto {}", aj.puerto))
}

fn instalar(dir: &Path, puerto: Option<u16>) -> R<()> {
    use windows_service::service::*;
    use windows_service::service_manager::*;
    preparar(dir)?;
    let mut aj = Ajustes::leer(dir);
    if let Some(p) = puerto {
        aj.puerto = p;
    }
    aj.guardar(dir)?;
    let cert = tls::cargar(dir)?;
    // abrir la base de datos una vez crea el esquema y la clave
    drop(Estado::abrir(dir.to_path_buf())?);
    let exe = std::env::current_exe()?;
    let m = ServiceManager::local_computer(None::<&str>, ServiceManagerAccess::CONNECT | ServiceManagerAccess::CREATE_SERVICE).map_err(|e| Fallo(format!("Hay que ejecutarlo como administrador: {e}")))?;
    let info = ServiceInfo {
        name: OsString::from(SERVICIO),
        display_name: OsString::from("Inventario - Servidor"),
        service_type: ServiceType::OWN_PROCESS,
        start_type: ServiceStartType::AutoStart,
        error_control: ServiceErrorControl::Normal,
        executable_path: exe,
        launch_arguments: vec![OsString::from("servicio"), OsString::from("--datos"), dir.as_os_str().to_owned()],
        dependencies: vec![],
        account_name: None,
        account_password: None,
    };
    let acceso = ServiceAccess::CHANGE_CONFIG | ServiceAccess::START | ServiceAccess::STOP | ServiceAccess::QUERY_STATUS;
    let s = match m.open_service(SERVICIO, acceso) {
        Ok(s) => {
            if s.query_status().map(|x| x.current_state != ServiceState::Stopped).unwrap_or(false) {
                let _ = s.stop();
                for _ in 0..40 {
                    std::thread::sleep(Duration::from_millis(250));
                    if s.query_status().map(|x| x.current_state == ServiceState::Stopped).unwrap_or(true) {
                        break;
                    }
                }
            }
            s.change_config(&info).map_err(|e| Fallo(e.to_string()))?;
            s
        }
        Err(_) => m.create_service(&info, acceso).map_err(|e| Fallo(format!("No se pudo crear el servicio: {e}")))?,
    };
    let _ = s.set_description("API HTTPS y consola web de Inventario (activos, usuarios, préstamos y Directorio Activo)");
    let _ = s.set_delayed_auto_start(true);
    let _ = s.update_failure_actions(ServiceFailureActions {
        reset_period: ServiceFailureResetPeriod::After(Duration::from_secs(86400)),
        reboot_msg: None,
        command: None,
        actions: Some(vec![ServiceAction { action_type: ServiceActionType::Restart, delay: Duration::from_secs(10) }; 3]),
    });
    abrir_cortafuegos(aj.puerto);
    s.start::<&str>(&[]).map_err(|e| Fallo(format!("Servicio instalado pero no arranca: {e}")))?;
    esperar_arranque(&s, &aj)?;
    println!("Servicio «{SERVICIO}» instalado y en marcha.");
    println!("Consola:  https://localhost:{}/admin", aj.puerto);
    println!("Huella del certificado: {}", cert.huella);
    Ok(())
}

fn desinstalar() -> R<()> {
    use windows_service::service::*;
    use windows_service::service_manager::*;
    let m = ServiceManager::local_computer(None::<&str>, ServiceManagerAccess::CONNECT).map_err(|e| Fallo(e.to_string()))?;
    let s = m.open_service(SERVICIO, ServiceAccess::STOP | ServiceAccess::DELETE | ServiceAccess::QUERY_STATUS).map_err(|e| Fallo(format!("El servicio no está instalado: {e}")))?;
    let _ = s.stop();
    for _ in 0..40 {
        if s.query_status().map(|x| x.current_state == ServiceState::Stopped).unwrap_or(true) {
            break;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    s.delete().map_err(|e| Fallo(e.to_string()))?;
    let _ = std::process::Command::new("netsh").args(["advfirewall", "firewall", "delete", "rule", "name=Inventario - Servidor"]).output();
    println!("Servicio desinstalado. Los datos se conservan.");
    Ok(())
}

mod servicio {
    use super::*;
    use windows_service::service::*;
    use windows_service::service_control_handler::{self, ServiceControlHandlerResult};
    use windows_service::{define_windows_service, service_dispatcher};

    define_windows_service!(ffi_main, principal);

    pub fn lanzar() -> R<()> {
        service_dispatcher::start(SERVICIO, ffi_main).map_err(|e| Fallo(format!("Esta orden la usa Windows para arrancar el servicio: {e}")))
    }

    fn principal(_a: Vec<OsString>) {
        if let Err(e) = correr() {
            registro::error(&e.0);
        }
    }

    fn correr() -> R<()> {
        let args: Vec<String> = std::env::args().collect();
        let dir = opcion(&args, "--datos").map(PathBuf::from).unwrap_or_else(dir_defecto);
        let parar = Arc::new(tokio::sync::Notify::new());
        let p2 = parar.clone();
        let h = service_control_handler::register(SERVICIO, move |ev| match ev {
            ServiceControl::Stop | ServiceControl::Shutdown => {
                p2.notify_one();
                ServiceControlHandlerResult::NoError
            }
            ServiceControl::Interrogate => ServiceControlHandlerResult::NoError,
            _ => ServiceControlHandlerResult::NotImplemented,
        })
        .map_err(|e| Fallo(e.to_string()))?;
        let estado = |s: ServiceState, codigo: u32| ServiceStatus {
            service_type: ServiceType::OWN_PROCESS,
            current_state: s,
            controls_accepted: if s == ServiceState::Running { ServiceControlAccept::STOP | ServiceControlAccept::SHUTDOWN } else { ServiceControlAccept::empty() },
            exit_code: ServiceExitCode::Win32(codigo),
            checkpoint: 0,
            wait_hint: Duration::from_secs(5),
            process_id: None,
        };
        let _ = h.set_service_status(estado(ServiceState::Running, 0));
        let rt = tokio::runtime::Runtime::new()?;
        let r = rt.block_on(ejecutar(dir, true, async move { parar.notified().await }));
        rt.shutdown_timeout(Duration::from_secs(3));
        let _ = h.set_service_status(estado(ServiceState::Stopped, if r.is_ok() { 0 } else { 1 }));
        r
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn carpeta_de_datos_del_servicio() {
        let d = |s| datos_en_orden(s).map(|p| p.display().to_string());
        assert_eq!(d(r#""C:\Program Files\Inventario Servidor\inventario-servidor.exe" servicio --datos C:\ProgramData\Inventario"#).unwrap(), r"C:\ProgramData\Inventario");
        assert_eq!(d(r#"C:\x.exe servicio --datos "D:\Datos IT\Inventario""#).unwrap(), r"D:\Datos IT\Inventario");
        assert!(d(r"C:\x.exe servicio").is_none());
    }
}
