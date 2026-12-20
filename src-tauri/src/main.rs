#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod actualizar;
mod cliente;
mod sspi;

use cliente::AppState;
use serde::{Serialize, Serializer};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{http::Response, Manager};

#[derive(Debug)]
pub struct Fallo(pub String);
impl<E: std::fmt::Display> From<E> for Fallo {
    fn from(e: E) -> Self {
        Fallo(e.to_string())
    }
}
impl Serialize for Fallo {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.0)
    }
}
pub type R<T> = Result<T, Fallo>;
pub fn fallo<T>(m: impl Into<String>) -> R<T> {
    Err(Fallo(m.into()))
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

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // fotos y adjuntos del servidor: http://inv.localhost/<archivo> (con caché local)
        .register_asynchronous_uri_scheme_protocol("inv", |ctx, req, resp| {
            let app = ctx.app_handle().clone();
            let nombre = urlencoding::decode(req.uri().path().trim_start_matches('/')).map(|s| s.into_owned()).unwrap_or_default();
            tauri::async_runtime::spawn(async move {
                let st = cliente::estado_de(&app);
                let r = match st.archivo(&nombre).await {
                    Ok(b) => Response::builder()
                        .header("Content-Type", tipo_mime(&nombre))
                        .header("Cache-Control", "max-age=31536000, immutable")
                        .header("Access-Control-Allow-Origin", "*")
                        .body(b)
                        .unwrap(),
                    Err(_) => Response::builder().status(404).body(Vec::new()).unwrap(),
                };
                resp.respond(r);
            });
        })
        .setup(|app| {
            let base = app.path().app_config_dir().unwrap_or_else(|_| PathBuf::from("."));
            let cfg_ruta = base.join("servidor.json");
            let cache = app.path().app_cache_dir().unwrap_or_else(|_| base.clone()).join("adjuntos");
            app.manage(AppState {
                cfg: Mutex::new(cliente::cargar_cfg(&cfg_ruta)),
                cfg_ruta,
                cache,
                token: Mutex::new(None),
                http: Mutex::new(None),
            });
            app.manage(actualizar::Actualizacion::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            cliente::estado,
            cliente::conectar,
            cliente::aceptar_servidor,
            cliente::olvidar_servidor,
            cliente::login,
            cliente::sso,
            cliente::logout,
            cliente::api,
            cliente::admin,
            actualizar::act_buscar,
            actualizar::act_instalar_cliente,
            actualizar::act_instalar_servidor,
            cliente::abrir_consola,
            cliente::abrir_adjunto,
            cliente::guardar_adjunto_como,
            cliente::copia_seguridad,
            cliente::exportar_excel,
            cliente::abrir_excel,
            cliente::leer_excel,
        ])
        .run(tauri::generate_context!())
        .expect("error al arrancar Inventario");
}
