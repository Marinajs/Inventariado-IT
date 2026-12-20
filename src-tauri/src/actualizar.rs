//! Actualización de la app de escritorio y envío de la actualización al servidor (Súper Admin).
use crate::cliente::AppState;
use crate::{fallo, Fallo, R};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use inventario_core::actualiza::{self, Publicada};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State};

const VERSION: &str = env!("CARGO_PKG_VERSION");

/// Última versión encontrada y cerrojo para no lanzar dos instalaciones a la vez.
#[derive(Default)]
pub struct Actualizacion {
    publicada: Mutex<Option<Publicada>>,
    instalando: Mutex<bool>,
}

fn carpeta(app: &AppHandle) -> R<PathBuf> {
    Ok(app.path().app_local_data_dir()?.join("actualizaciones"))
}

fn error(e: inventario_core::comun::Fallo) -> Fallo {
    Fallo(e.0)
}

async fn buscar(act: &Actualizacion, limite: u64) -> R<Publicada> {
    let p = actualiza::buscar(Duration::from_secs(limite)).await.map_err(error)?;
    *act.publicada.lock().unwrap() = Some(p.clone());
    Ok(p)
}

/// Busca la última versión. `automatica` dice si se puede instalar sola (no ha fallado ya antes).
#[tauri::command]
pub async fn act_buscar(app: AppHandle, act: State<'_, Actualizacion>, rapido: bool) -> R<Value> {
    let m = buscar(&act, if rapido { 5 } else { 20 }).await?.manifiesto;
    let nueva = actualiza::es_posterior(&m.version, VERSION);
    Ok(json!({
        "actual": VERSION, "version": m.version, "fecha": m.fecha, "notas": m.notas, "nueva": nueva,
        "automatica": nueva && !cfg!(debug_assertions) && actualiza::quedan_intentos(&carpeta(&app)?.join("intentos.json"), &m.version),
    }))
}

/// Descarga el instalador de la app, lo comprueba, lo lanza y cierra la app (el instalador la vuelve a abrir).
#[tauri::command]
pub async fn act_instalar_cliente(app: AppHandle, act: State<'_, Actualizacion>) -> R<()> {
    if cfg!(debug_assertions) {
        return fallo("La versión de desarrollo no se actualiza");
    }
    {
        let mut i = act.instalando.lock().unwrap();
        if *i {
            return fallo("Ya se está instalando una actualización");
        }
        *i = true;
    }
    let r = lanzar(&app, &act).await;
    if r.is_err() {
        *act.instalando.lock().unwrap() = false;
    }
    r
}

async fn lanzar(app: &AppHandle, act: &Actualizacion) -> R<()> {
    let guardada = act.publicada.lock().unwrap().clone();
    let p = match guardada {
        Some(p) => p,
        None => buscar(act, 20).await?,
    };
    let m = &p.manifiesto;
    if !actualiza::es_posterior(&m.version, VERSION) {
        return fallo(format!("Esta app ya tiene la última versión ({VERSION})"));
    }
    let d = carpeta(app)?;
    actualiza::anotar_intento(&d.join("intentos.json"), &m.version).map_err(error)?;
    let b = actualiza::descargar(m, &m.cliente).await.map_err(error)?;
    let setup = d.join(&m.cliente.archivo);
    std::fs::write(&setup, b)?;
    // instalador de Tauri: /P barra de progreso sin preguntas, /R abrir al terminar, /UPDATE conservar accesos directos
    std::process::Command::new(&setup).args(["/P", "/R", "/UPDATE"]).current_dir(&d).spawn()?;
    app.exit(0);
    Ok(())
}

/// Envía al servidor la última versión y espera a que vuelva a arrancar ya actualizado.
#[tauri::command]
pub async fn act_instalar_servidor(st: State<'_, AppState>, act: State<'_, Actualizacion>) -> R<String> {
    let p = buscar(&act, 20).await?;
    let m = &p.manifiesto;
    let b = actualiza::descargar(m, &m.servidor).await.map_err(error)?;
    st.admin("actualizacion/instalar", Some(json!({ "sobre": p.sobre, "instalador": B64.encode(&b) }))).await?;
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(180) {
        tokio::time::sleep(Duration::from_secs(3)).await;
        if let Ok(i) = st.pedir(reqwest::Method::GET, "info", None).await {
            if i["version"].as_str() == Some(m.version.as_str()) {
                return Ok(m.version.clone());
            }
        }
    }
    fallo("El servidor no ha confirmado la versión nueva en 3 minutos. Mira el registro en la consola del servidor: si la versión nueva no arranca, se repone la anterior.")
}
