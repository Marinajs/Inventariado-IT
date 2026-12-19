//! Certificado HTTPS: el que ponga el administrador (cert.pem + clave.pem) o uno propio generado al instalar.
use inventario_core::comun::*;
use sha2::{Digest, Sha256};
use std::path::Path;

pub struct Certificado {
    pub cert_pem: String,
    pub clave_pem: String,
    pub huella: String,
    pub propio: bool,
}

pub fn huella_der(der: &[u8]) -> String {
    Sha256::digest(der).iter().map(|b| format!("{b:02X}")).collect::<Vec<_>>().join(":")
}

fn primer_der(pem: &str) -> R<Vec<u8>> {
    let mut lector = std::io::BufReader::new(pem.as_bytes());
    let c = rustls_pemfile::certs(&mut lector).next().ok_or_else(|| Fallo("El PEM no contiene ningún certificado".into()))??;
    Ok(c.to_vec())
}

/// Comprueba que un par certificado + clave en PEM sirve para rustls.
pub fn validar(cert_pem: &str, clave_pem: &str) -> R<String> {
    let der = primer_der(cert_pem)?;
    let mut l = std::io::BufReader::new(clave_pem.as_bytes());
    rustls_pemfile::private_key(&mut l)?.ok_or_else(|| Fallo("El PEM de la clave no contiene ninguna clave privada".into()))?;
    Ok(huella_der(&der))
}

pub fn cargar(dir: &Path) -> R<Certificado> {
    let (c, k) = (dir.join("cert.pem"), dir.join("clave.pem"));
    if c.exists() && k.exists() {
        let cert_pem = std::fs::read_to_string(&c)?;
        let clave_pem = std::fs::read_to_string(&k)?;
        let huella = validar(&cert_pem, &clave_pem)?;
        let propio = dir.join("cert.propio").exists();
        return Ok(Certificado { cert_pem, clave_pem, huella, propio });
    }
    generar(dir)
}

/// Certificado autofirmado a nombre del equipo (10 años). Los clientes lo aceptan por su huella.
pub fn generar(dir: &Path) -> R<Certificado> {
    let host = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "localhost".into()).to_lowercase();
    let mut nombres = vec![host.clone(), "localhost".to_string()];
    if let Ok(d) = std::env::var("USERDNSDOMAIN") {
        nombres.insert(0, format!("{host}.{}", d.to_lowercase()));
    }
    let mut p = rcgen::CertificateParams::new(nombres)?;
    p.distinguished_name.push(rcgen::DnType::CommonName, format!("Inventario ({host})"));
    p.not_before = rcgen::date_time_ymd(2024, 1, 1);
    p.not_after = rcgen::date_time_ymd(2036, 1, 1);
    let clave = rcgen::KeyPair::generate()?;
    let cert = p.self_signed(&clave)?;
    let cert_pem = cert.pem();
    let clave_pem = clave.serialize_pem();
    std::fs::write(dir.join("cert.pem"), &cert_pem)?;
    std::fs::write(dir.join("clave.pem"), &clave_pem)?;
    std::fs::write(dir.join("cert.propio"), b"autofirmado")?;
    Ok(Certificado { huella: huella_der(cert.der()), cert_pem, clave_pem, propio: true })
}

pub fn instalar_externo(dir: &Path, cert_pem: &str, clave_pem: &str) -> R<String> {
    let h = validar(cert_pem, clave_pem)?;
    std::fs::write(dir.join("cert.pem"), cert_pem)?;
    std::fs::write(dir.join("clave.pem"), clave_pem)?;
    let _ = std::fs::remove_file(dir.join("cert.propio"));
    Ok(h)
}
