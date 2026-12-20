//! Actualizaciones desde las versiones publicadas en GitHub.
//!
//! Cada versión lleva `actualizacion.json`: un sobre con los datos (versión y SHA-256 de los dos instaladores)
//! y su firma Ed25519. Solo se instala lo que esté firmado con la clave de `firma/publica.txt`, así que ni un
//! archivo cambiado en GitHub ni uno enviado a mano al servidor pueden ejecutarse si no salen de la publicación oficial.
use crate::comun::*;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

pub const REPO: &str = "Marinajs/Inventariado-IT";
const CLAVE_PUBLICA: &str = include_str!("../../firma/publica.txt");
const MAX_INSTALADOR: u64 = 70 * 1024 * 1024;
const MAX_SOBRE: u64 = 256 * 1024;
/// Intentos automáticos por versión: si el instalador falla no se entra en un bucle de reinicios.
const MAX_INTENTOS: u32 = 2;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Archivo {
    pub archivo: String,
    pub sha256: String,
    pub tam: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Manifiesto {
    pub producto: String,
    pub version: String,
    #[serde(default)]
    pub fecha: String,
    #[serde(default)]
    pub notas: String,
    pub cliente: Archivo,
    pub servidor: Archivo,
}

#[derive(Serialize, Deserialize)]
struct Sobre {
    datos: String,
    firma: String,
}

/// Manifiesto ya comprobado junto con el sobre original (para reenviarlo al servidor).
#[derive(Clone, Debug)]
pub struct Publicada {
    pub manifiesto: Manifiesto,
    pub sobre: String,
}

fn partes(v: &str) -> Option<(u32, u32, u32)> {
    let mut p = v.split('.').map(|x| x.parse::<u32>().ok());
    let r = (p.next()??, p.next()??, p.next()??);
    p.next().is_none().then_some(r)
}

/// ¿`otra` es posterior a `actual`? Las versiones mal escritas nunca lo son (tampoco se vuelve atrás).
pub fn es_posterior(otra: &str, actual: &str) -> bool {
    matches!((partes(otra), partes(actual)), (Some(a), Some(b)) if a > b)
}

fn verificar_con(clave: &str, sobre: &str) -> R<Publicada> {
    let s: Sobre = serde_json::from_str(sobre).map_err(|_| Fallo("Los datos de la actualización no son válidos".into()))?;
    let datos = B64.decode(s.datos.trim())?;
    let firma = B64.decode(s.firma.trim())?;
    let clave = B64.decode(clave.trim())?;
    ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519, &clave)
        .verify(&datos, &firma)
        .map_err(|_| Fallo("La firma de la actualización no es válida: no se instala".into()))?;
    let m: Manifiesto = serde_json::from_slice(&datos)?;
    if m.producto != "Inventario" || partes(&m.version).is_none() {
        return fallo("La actualización no es de Inventario");
    }
    for a in [&m.cliente, &m.servidor] {
        let seguro = a.archivo.ends_with(".exe") && !a.archivo.contains("..") && a.archivo.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c));
        if !seguro || a.tam == 0 || a.tam > MAX_INSTALADOR {
            return fallo("La actualización tiene un archivo no válido");
        }
    }
    Ok(Publicada { manifiesto: m, sobre: sobre.to_string() })
}

pub fn verificar(sobre: &str) -> R<Publicada> {
    verificar_con(CLAVE_PUBLICA, sobre)
}

pub fn comprobar_archivo(b: &[u8], a: &Archivo) -> R<()> {
    let h: String = Sha256::digest(b).iter().map(|x| format!("{x:02x}")).collect();
    if b.len() as u64 != a.tam || !h.eq_ignore_ascii_case(&a.sha256) {
        return fallo(format!("«{}» ha llegado incompleto o modificado: no se instala", a.archivo));
    }
    Ok(())
}

fn http(total: Duration) -> R<reqwest::Client> {
    #[allow(deprecated)]
    let prov = Arc::new(rustls::crypto::ring::default_provider());
    let mut raices = rustls::RootCertStore::empty();
    for c in rustls_native_certs::load_native_certs().certs {
        let _ = raices.add(c);
    }
    let tls = rustls::ClientConfig::builder_with_provider(prov).with_safe_default_protocol_versions()?.with_root_certificates(raices).with_no_client_auth();
    Ok(reqwest::Client::builder()
        .use_preconfigured_tls(tls)
        .https_only(true)
        .connect_timeout(Duration::from_secs(5))
        .timeout(total)
        .user_agent(concat!("Inventario/", env!("CARGO_PKG_VERSION")))
        .build()?)
}

async fn bajar(url: &str, max: u64, total: Duration) -> R<Vec<u8>> {
    let mut r = http(total)?.get(url).send().await.map_err(|e| Fallo(format!("No se puede conectar con GitHub: {e}")))?;
    if r.status() == reqwest::StatusCode::NOT_FOUND {
        return fallo("Todavía no hay ninguna versión publicada con actualización automática");
    }
    if !r.status().is_success() {
        return fallo(format!("GitHub responde {}", r.status()));
    }
    let mut b = vec![];
    while let Some(t) = r.chunk().await? {
        if (b.len() + t.len()) as u64 > max {
            return fallo("El archivo de GitHub es más grande de lo esperado");
        }
        b.extend_from_slice(&t);
    }
    Ok(b)
}

/// Última versión publicada, con la firma comprobada.
pub async fn buscar(limite: Duration) -> R<Publicada> {
    let b = bajar(&format!("https://github.com/{REPO}/releases/latest/download/actualizacion.json"), MAX_SOBRE, limite).await?;
    verificar(&String::from_utf8(b)?)
}

pub async fn descargar(m: &Manifiesto, a: &Archivo) -> R<Vec<u8>> {
    let b = bajar(&format!("https://github.com/{REPO}/releases/download/v{}/{}", m.version, a.archivo), a.tam, Duration::from_secs(900)).await?;
    comprobar_archivo(&b, a)?;
    Ok(b)
}

// ---------- intentos ----------

#[derive(Default, Serialize, Deserialize)]
struct Intentos {
    version: String,
    n: u32,
}

fn leer_intentos(ruta: &Path, version: &str) -> u32 {
    let i: Intentos = std::fs::read_to_string(ruta).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    if i.version == version { i.n } else { 0 }
}

pub fn quedan_intentos(ruta: &Path, version: &str) -> bool {
    leer_intentos(ruta, version) < MAX_INTENTOS
}

pub fn anotar_intento(ruta: &Path, version: &str) -> R<()> {
    if let Some(p) = ruta.parent() {
        std::fs::create_dir_all(p)?;
    }
    let i = Intentos { version: version.into(), n: leer_intentos(ruta, version) + 1 };
    std::fs::write(ruta, serde_json::to_string(&i)?)?;
    Ok(())
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};

    fn sobre(datos: &str) -> (String, String) {
        let k = Ed25519KeyPair::from_seed_unchecked(&[7u8; 32]).unwrap();
        let s = Sobre { datos: B64.encode(datos), firma: B64.encode(k.sign(datos.as_bytes())) };
        (B64.encode(k.public_key()), serde_json::to_string(&s).unwrap())
    }
    fn datos(archivo: &str) -> String {
        format!(r#"{{"producto":"Inventario","version":"2.2.0","cliente":{{"archivo":"{archivo}","sha256":"aa","tam":3}},"servidor":{{"archivo":"s.exe","sha256":"bb","tam":3}}}}"#)
    }

    #[test]
    fn versiones() {
        assert!(es_posterior("2.1.0", "2.0.9"));
        assert!(es_posterior("2.10.0", "2.9.0"));
        assert!(!es_posterior("2.1.0", "2.1.0"));
        assert!(!es_posterior("2.0.0", "2.1.0"));
        assert!(!es_posterior("3", "2.1.0"));
        assert!(!es_posterior("3.0.0-beta", "2.1.0"));
    }

    #[test]
    fn firma() {
        let (clave, s) = sobre(&datos("c.exe"));
        assert_eq!(verificar_con(&clave, &s).unwrap().manifiesto.version, "2.2.0");
        // otra clave (la oficial) no la acepta
        assert!(verificar(&s).is_err());
        // datos cambiados con la misma firma
        let mut x: Sobre = serde_json::from_str(&s).unwrap();
        x.datos = B64.encode(datos("d.exe"));
        assert!(verificar_con(&clave, &serde_json::to_string(&x).unwrap()).is_err());
    }

    #[test]
    fn nombres_peligrosos() {
        for n in ["../c.exe", "a/b.exe", "c.bat", "a b.exe"] {
            let (clave, s) = sobre(&datos(n));
            assert!(verificar_con(&clave, &s).is_err(), "{n}");
        }
    }

    #[test]
    fn archivo_modificado() {
        let a = Archivo { archivo: "c.exe".into(), sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad".into(), tam: 3 };
        assert!(comprobar_archivo(b"abc", &a).is_ok());
        assert!(comprobar_archivo(b"abd", &a).is_err());
        assert!(comprobar_archivo(b"abcd", &a).is_err());
    }

    #[test]
    fn intentos() {
        let r = std::env::temp_dir().join(format!("inv-intentos-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&r);
        assert!(quedan_intentos(&r, "2.2.0"));
        anotar_intento(&r, "2.2.0").unwrap();
        anotar_intento(&r, "2.2.0").unwrap();
        assert!(!quedan_intentos(&r, "2.2.0"));
        assert!(quedan_intentos(&r, "2.2.1"));
        let _ = std::fs::remove_file(&r);
    }
}
