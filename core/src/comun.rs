//! Tipos comunes: error serializable, operador con permisos, cifrado y contraseñas.
use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Serialize, Serializer};
use std::path::Path;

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

/// Permisos que el Súper Admin puede conceder a cada ficha de usuario (como Snipe-IT).
pub const PERMISOS: &[(&str, &str)] = &[
    ("activos_crear", "Crear y editar activos"),
    ("activos_eliminar", "Eliminar activos"),
    ("personas_crear", "Crear y editar fichas de usuario"),
    ("personas_eliminar", "Eliminar fichas de usuario"),
    ("asignar", "Asignar y desasignar equipos, hojas de entrega, bajas"),
    ("adjuntar", "Adjuntar y quitar documentos"),
    ("prestamos", "Préstamo de equipos"),
    ("sims", "Líneas y tarjetas SIM (con PIN, PUK y código de desbloqueo)"),
    ("impresoras", "Impresoras"),
    ("finanzas", "Gestión financiera (proveedores, presupuestos, costes, precios)"),
    ("licencias", "Licencias con usuario y contraseña"),
    ("datos", "Gráficas"),
    ("exportar", "Exportar a Excel"),
    ("importar", "Importar desde Excel"),
    ("historico", "Histórico general de movimientos"),
    ("desplegables_crear", "Desplegables: añadir y cambiar opciones (Ajustes)"),
    ("desplegables_eliminar", "Desplegables: quitar opciones (Ajustes)"),
    ("ajustes", "Ajustes, categorías y correo (los accesos solo los da el Súper Admin)"),
];

/// Lo que puede hacer un «Admin» recién llegado (becario, alguien nuevo en plantilla).
pub const PERMISOS_ADMIN: &[&str] = &[
    "activos_crear",
    "personas_crear",
    "asignar",
    "adjuntar",
    "datos",
    "exportar",
];

pub fn nombre_permiso(p: &str) -> &str {
    PERMISOS.iter().find(|x| x.0 == p).map(|x| x.1).unwrap_or(p)
}

#[derive(Clone, Serialize, Debug)]
pub struct Operador {
    pub id: i64,
    pub nombre: String,
    pub login: String,
    pub rol: String,
    pub permisos: Vec<String>,
}

impl Operador {
    pub fn puede(&self, p: &str) -> bool {
        self.rol == "superadmin" || self.permisos.iter().any(|x| x == p)
    }
    pub fn sistema() -> Self {
        Operador { id: 0, nombre: "Sistema".into(), login: String::new(), rol: "superadmin".into(), permisos: vec![] }
    }
}

// ---------- contraseñas de acceso (argon2) ----------

pub fn hash_password(p: &str) -> R<String> {
    let mut sal = [0u8; 16];
    getrandom::getrandom(&mut sal).map_err(|e| Fallo(e.to_string()))?;
    let sal = SaltString::encode_b64(&sal)?;
    Ok(Argon2::default().hash_password(p.as_bytes(), &sal)?.to_string())
}

pub fn verificar_password(p: &str, h: &str) -> bool {
    PasswordHash::new(h)
        .map(|ph| Argon2::default().verify_password(p.as_bytes(), &ph).is_ok())
        .unwrap_or(false)
}

// ---------- cifrado de contraseñas guardadas (licencias, SMTP) ----------

/// Clave AES-256 en la carpeta de datos (compartida por todos los puestos).
pub fn clave(dir: &Path) -> R<[u8; 32]> {
    let p = dir.join("clave.bin");
    if let Ok(b) = std::fs::read(&p) {
        if b.len() == 32 {
            let mut k = [0u8; 32];
            k.copy_from_slice(&b);
            return Ok(k);
        }
    }
    let mut k = [0u8; 32];
    getrandom::getrandom(&mut k).map_err(|e| Fallo(e.to_string()))?;
    std::fs::write(&p, k)?;
    Ok(k)
}

pub fn cifrar(k: &[u8; 32], texto: &str) -> R<String> {
    let c = Aes256Gcm::new_from_slice(k)?;
    let mut n = [0u8; 12];
    getrandom::getrandom(&mut n).map_err(|e| Fallo(e.to_string()))?;
    let ct = c.encrypt(Nonce::from_slice(&n), texto.as_bytes()).map_err(|_| Fallo("No se pudo cifrar".into()))?;
    let mut out = n.to_vec();
    out.extend(ct);
    Ok(B64.encode(out))
}

pub fn descifrar(k: &[u8; 32], b64: &str) -> String {
    let Ok(b) = B64.decode(b64) else { return String::new() };
    if b.len() < 13 {
        return String::new();
    }
    let Ok(c) = Aes256Gcm::new_from_slice(k) else { return String::new() };
    c.decrypt(Nonce::from_slice(&b[..12]), &b[12..])
        .ok()
        .and_then(|v| String::from_utf8(v).ok())
        .unwrap_or_default()
}

pub fn hoy() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

pub fn ahora() -> String {
    chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
}
