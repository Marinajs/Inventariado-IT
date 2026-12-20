//! Actualización del servidor: la busca en GitHub (o la recibe de la app cliente de un Súper Admin),
//! comprueba la firma y lanza el instalador en silencio. El instalador para el servicio, cambia el programa
//! y lo vuelve a arrancar; si la versión nueva no arranca, repone la anterior.
use crate::registro;
use crate::web::{self, App};
use inventario_core::actualiza::{self, Publicada};
use inventario_core::comun::*;
use inventario_core::db;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

const CADA: Duration = Duration::from_secs(6 * 3600);
const LIMITE_INSTALAR: Duration = Duration::from_secs(300);

#[derive(Default)]
pub struct Estado {
    publicada: Option<Publicada>,
    comprobado: String,
    error: String,
    buscado: Option<Instant>,
    instalando: Option<Instant>,
}

impl Estado {
    fn ocupado(&self) -> bool {
        self.instalando.is_some_and(|t| t.elapsed() < LIMITE_INSTALAR)
    }
}

fn ruta_intentos(app: &App) -> PathBuf {
    app.dir.join("actualizaciones").join("intentos.json")
}

pub fn automatica(app: &App) -> bool {
    app.st.con(|c| Ok(db::cfg(c, "srv_act_auto"))).unwrap_or_default() != "0"
}

pub fn json_estado(app: &App) -> Value {
    let auto = automatica(app);
    let e = app.act.lock().unwrap();
    let m = e.publicada.as_ref().map(|p| &p.manifiesto);
    json!({
        "version": web::VERSION, "repo": actualiza::REPO, "auto": auto, "servicio": app.servicio,
        "publicada": m.map(|m| json!({ "version": m.version, "fecha": m.fecha, "notas": m.notas })),
        "nueva": m.is_some_and(|m| actualiza::es_posterior(&m.version, web::VERSION)),
        "comprobado": e.comprobado, "error": e.error, "instalando": e.ocupado(),
    })
}

pub async fn buscar(app: &App) -> R<()> {
    let r = actualiza::buscar(Duration::from_secs(20)).await;
    let mut e = app.act.lock().unwrap();
    e.buscado = Some(Instant::now());
    e.comprobado = ahora();
    match r {
        Ok(p) => {
            e.publicada = Some(p);
            e.error.clear();
            Ok(())
        }
        Err(x) => {
            e.error = x.0.clone();
            Err(x)
        }
    }
}

/// Instala la última versión encontrada, descargándola desde el propio servidor.
pub async fn instalar_de_github(app: &Arc<App>, quien: &str) -> R<String> {
    buscar(app).await?;
    let p = app.act.lock().unwrap().publicada.clone().ok_or_else(|| Fallo("No hay ninguna versión publicada".into()))?;
    if !actualiza::es_posterior(&p.manifiesto.version, web::VERSION) {
        return fallo(format!("El servidor ya tiene la última versión ({})", web::VERSION));
    }
    let b = actualiza::descargar(&p.manifiesto, &p.manifiesto.servidor).await?;
    instalar(app, p, b, quien).await
}

/// Instala un paquete enviado por la app cliente. La firma se comprueba aquí: no se confía en el cliente.
pub async fn instalar_recibido(app: &Arc<App>, sobre: &str, b: Vec<u8>, quien: &str) -> R<String> {
    instalar(app, actualiza::verificar(sobre)?, b, quien).await
}

async fn instalar(app: &Arc<App>, p: Publicada, b: Vec<u8>, quien: &str) -> R<String> {
    let m = &p.manifiesto;
    if !app.servicio {
        return fallo("El servidor no está funcionando como servicio de Windows: actualízalo con el instalador");
    }
    if !actualiza::es_posterior(&m.version, web::VERSION) {
        return fallo(format!("La versión {} no es posterior a la instalada ({})", m.version, web::VERSION));
    }
    actualiza::comprobar_archivo(&b, &m.servidor)?;
    {
        let mut e = app.act.lock().unwrap();
        if e.ocupado() {
            return fallo("Ya se está instalando una actualización");
        }
        e.instalando = Some(Instant::now());
    }
    let (app2, m2, quien2) = (app.clone(), m.clone(), quien.to_string());
    let r = tokio::task::spawn_blocking(move || lanzar(&app2, &m2, &b, &quien2)).await.map_err(|e| Fallo(e.to_string())).and_then(|r| r);
    if let Err(e) = &r {
        registro::error(&format!("Actualización a {}: {}", m.version, e.0));
        app.act.lock().unwrap().instalando = None;
    }
    r.map(|_| m.version.clone())
}

fn lanzar(app: &App, m: &actualiza::Manifiesto, b: &[u8], quien: &str) -> R<()> {
    use std::os::windows::process::CommandExt;
    const DETACHED_PROCESS: u32 = 0x8;
    let d = app.dir.join("actualizaciones");
    std::fs::create_dir_all(&d)?;
    for viejo in std::fs::read_dir(&d)?.filter_map(|e| e.ok()) {
        if viejo.path().extension().is_some_and(|x| x == "exe") {
            let _ = std::fs::remove_file(viejo.path());
        }
    }
    let setup = d.join(&m.servidor.archivo);
    std::fs::write(&setup, b)?;
    web::hacer_copia(app, &format!("antes de actualizar a {}", m.version))?;
    actualiza::anotar_intento(&ruta_intentos(app), &m.version)?;
    let exe = std::env::current_exe()?;
    let carpeta = exe.parent().ok_or_else(|| Fallo("Carpeta del programa desconocida".into()))?;
    registro::info(&format!("Actualizando de {} a {} ({quien}). El servicio se reinicia.", web::VERSION, m.version));
    // NSIS exige que /D sea lo último y sin comillas
    std::process::Command::new(&setup).raw_arg("/S").raw_arg(format!("/D={}", carpeta.display())).current_dir(&d).creation_flags(DETACHED_PROCESS).spawn()?;
    Ok(())
}

/// Tarea periódica: busca cada 6 horas e instala sola cuando nadie está trabajando, o entre las 3 y las 5 de la mañana.
pub async fn tarea(app: &Arc<App>) {
    if !app.servicio || !automatica(app) {
        return;
    }
    let toca = app.act.lock().unwrap().buscado.is_none_or(|t| t.elapsed() >= CADA);
    if toca {
        if let Err(e) = buscar(app).await {
            registro::info(&format!("Buscar actualizaciones: {}", e.0));
        }
    }
    let version = {
        let e = app.act.lock().unwrap();
        match &e.publicada {
            Some(p) if !e.ocupado() && actualiza::es_posterior(&p.manifiesto.version, web::VERSION) => p.manifiesto.version.clone(),
            _ => return,
        }
    };
    if !actualiza::quedan_intentos(&ruta_intentos(app), &version) {
        return;
    }
    let libre = app.sesiones.lock().unwrap().values().all(|s| s.ultimo.elapsed() > Duration::from_secs(300));
    let hora = chrono::Local::now().format("%H").to_string();
    if libre || hora == "03" || hora == "04" {
        if let Err(e) = instalar_de_github(app, "automática").await {
            registro::error(&format!("Actualización automática: {}", e.0));
            // cuenta como intento para no repetir la descarga cada 30 segundos
            let _ = actualiza::anotar_intento(&ruta_intentos(app), &version);
        }
    }
}
