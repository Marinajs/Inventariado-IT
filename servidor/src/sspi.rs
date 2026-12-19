//! Acceso automático con la sesión de Windows (SSO): el cliente manda un token Negotiate
//! (Kerberos, o NTLM si no hay Kerberos) y el servidor lo valida con SSPI y obtiene «DOMINIO\usuario».
use inventario_core::comun::*;
use std::collections::HashMap;
use std::ffi::c_void;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{SEC_E_OK, SEC_I_COMPLETE_AND_CONTINUE, SEC_I_CONTINUE_NEEDED};
use windows::Win32::Security::Authentication::Identity::*;
use windows::Win32::Security::Credentials::SecHandle;

struct Contexto {
    cred: SecHandle,
    ctx: SecHandle,
    desde: Instant,
}
unsafe impl Send for Contexto {}

pub enum Paso {
    /// Falta otra vuelta (NTLM): devolver este token al cliente con el id del intercambio.
    Continuar(String, Vec<u8>),
    /// Autenticado: «DOMINIO\usuario» y token final opcional.
    Hecho(String),
}

#[derive(Default)]
pub struct Sspi {
    pendientes: Mutex<HashMap<String, Contexto>>,
}

fn w(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

unsafe fn liberar(c: &Contexto) {
    let _ = DeleteSecurityContext(&c.ctx);
    let _ = FreeCredentialsHandle(&c.cred);
}

impl Sspi {
    pub fn paso(&self, id: Option<String>, token: &[u8]) -> R<Paso> {
        let mut p = self.pendientes.lock().unwrap();
        // limpiar intercambios abandonados
        p.retain(|_, c| {
            let viejo = c.desde.elapsed() > Duration::from_secs(120);
            if viejo {
                unsafe { liberar(c) };
            }
            !viejo
        });
        let previo = id.as_ref().and_then(|i| p.remove(i));
        unsafe {
            let (cred, ctx_prev) = match &previo {
                Some(c) => (c.cred, Some(c.ctx)),
                None => {
                    let mut cred = SecHandle::default();
                    let paquete = w("Negotiate");
                    AcquireCredentialsHandleW(PCWSTR::null(), PCWSTR(paquete.as_ptr()), SECPKG_CRED_INBOUND, None, None, None, None, &mut cred, None)
                        .map_err(|e| Fallo(format!("SSPI no disponible en el servidor: {e}")))?;
                    (cred, None)
                }
            };
            let mut entrada_buf = SecBuffer { cbBuffer: token.len() as u32, BufferType: SECBUFFER_TOKEN, pvBuffer: token.as_ptr() as *mut c_void };
            let entrada = SecBufferDesc { ulVersion: SECBUFFER_VERSION, cBuffers: 1, pBuffers: &mut entrada_buf };
            let mut salida_buf = SecBuffer { cbBuffer: 0, BufferType: SECBUFFER_TOKEN, pvBuffer: std::ptr::null_mut() };
            let mut salida = SecBufferDesc { ulVersion: SECBUFFER_VERSION, cBuffers: 1, pBuffers: &mut salida_buf };
            let mut nuevo = ctx_prev.unwrap_or_default();
            let mut attrs = 0u32;
            let r = AcceptSecurityContext(
                Some(&cred),
                ctx_prev.as_ref().map(|c| c as *const SecHandle),
                Some(&entrada),
                ASC_REQ_ALLOCATE_MEMORY | ASC_REQ_CONNECTION,
                SECURITY_NATIVE_DREP,
                Some(&mut nuevo),
                Some(&mut salida),
                &mut attrs,
                None,
            );
            let respuesta = if !salida_buf.pvBuffer.is_null() && salida_buf.cbBuffer > 0 {
                let v = std::slice::from_raw_parts(salida_buf.pvBuffer as *const u8, salida_buf.cbBuffer as usize).to_vec();
                let _ = FreeContextBuffer(salida_buf.pvBuffer);
                v
            } else {
                vec![]
            };
            let c = Contexto { cred, ctx: nuevo, desde: Instant::now() };
            if r == SEC_I_CONTINUE_NEEDED || r == SEC_I_COMPLETE_AND_CONTINUE {
                let id = uuid_simple();
                p.insert(id.clone(), c);
                return Ok(Paso::Continuar(id, respuesta));
            }
            if r != SEC_E_OK {
                liberar(&c);
                return fallo(format!("Windows no ha validado tu sesión ({:#010x})", r.0 as u32));
            }
            let mut nombres = SecPkgContext_NamesW { sUserName: std::ptr::null_mut() };
            let q = QueryContextAttributesW(&c.ctx, SECPKG_ATTR_NAMES, &mut nombres as *mut _ as *mut c_void);
            let cuenta = if q.is_ok() && !nombres.sUserName.is_null() {
                let s = PWSTR(nombres.sUserName).to_string().unwrap_or_default();
                let _ = FreeContextBuffer(nombres.sUserName as *mut c_void);
                s
            } else {
                String::new()
            };
            liberar(&c);
            if cuenta.is_empty() {
                return fallo("No se pudo saber el usuario de Windows");
            }
            Ok(Paso::Hecho(cuenta))
        }
    }
}

fn uuid_simple() -> String {
    let mut b = [0u8; 16];
    let _ = getrandom::getrandom(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}
