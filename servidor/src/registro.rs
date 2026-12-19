//! Registro del servidor en <datos>\servidor.log (y en la consola si se ejecuta a mano).
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

static RUTA: OnceLock<PathBuf> = OnceLock::new();
static CERROJO: Mutex<()> = Mutex::new(());

pub fn iniciar(dir: &std::path::Path) {
    let _ = RUTA.set(dir.join("servidor.log"));
}

fn escribir(nivel: &str, m: &str) {
    let linea = format!("{} [{nivel}] {m}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S"));
    println!("{linea}");
    let Some(r) = RUTA.get() else { return };
    let _g = CERROJO.lock();
    if std::fs::metadata(r).map(|m| m.len() > 5 * 1024 * 1024).unwrap_or(false) {
        let _ = std::fs::rename(r, r.with_extension("log.1"));
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(r) {
        let _ = writeln!(f, "{linea}");
    }
}

pub fn info(m: &str) {
    escribir("INFO", m)
}
pub fn error(m: &str) {
    escribir("ERROR", m)
}

pub fn ultimas(n: usize) -> Vec<String> {
    let Some(r) = RUTA.get() else { return vec![] };
    let t = std::fs::read_to_string(r).unwrap_or_default();
    let v: Vec<&str> = t.lines().collect();
    v[v.len().saturating_sub(n)..].iter().rev().map(|s| s.to_string()).collect()
}
