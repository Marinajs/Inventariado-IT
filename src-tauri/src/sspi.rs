//! Lado cliente del acceso con Windows: genera los tokens Negotiate (Kerberos/NTLM) de la sesión actual.
use crate::{fallo, Fallo, R};
use std::ffi::c_void;
use windows::core::PCWSTR;
use windows::Win32::Foundation::{SEC_E_OK, SEC_I_COMPLETE_AND_CONTINUE, SEC_I_CONTINUE_NEEDED};
use windows::Win32::Security::Authentication::Identity::*;
use windows::Win32::Security::Credentials::SecHandle;

pub struct Negociacion {
    cred: SecHandle,
    ctx: Option<SecHandle>,
    destino: Vec<u16>,
}
unsafe impl Send for Negociacion {}

impl Drop for Negociacion {
    fn drop(&mut self) {
        unsafe {
            if let Some(c) = &self.ctx {
                let _ = DeleteSecurityContext(c);
            }
            let _ = FreeCredentialsHandle(&self.cred);
        }
    }
}

impl Negociacion {
    /// `host`: nombre del servidor tal y como se conecta el cliente (SPN HTTP/host).
    pub fn nueva(host: &str) -> R<Negociacion> {
        let paquete: Vec<u16> = "Negotiate\0".encode_utf16().collect();
        let mut cred = SecHandle::default();
        unsafe {
            AcquireCredentialsHandleW(PCWSTR::null(), PCWSTR(paquete.as_ptr()), SECPKG_CRED_OUTBOUND, None, None, None, None, &mut cred, None)
                .map_err(|e| Fallo(format!("No se puede usar la sesión de Windows: {e}")))?;
        }
        Ok(Negociacion { cred, ctx: None, destino: format!("HTTP/{host}\0").encode_utf16().collect() })
    }

    /// Un paso: con el token del servidor (o ninguno al empezar) devuelve el siguiente token para el servidor.
    pub fn paso(&mut self, entrada: Option<&[u8]>) -> R<Vec<u8>> {
        unsafe {
            let mut buf_in = SecBuffer { cbBuffer: 0, BufferType: SECBUFFER_TOKEN, pvBuffer: std::ptr::null_mut() };
            let desc_in;
            let p_in = match entrada {
                Some(t) => {
                    buf_in.cbBuffer = t.len() as u32;
                    buf_in.pvBuffer = t.as_ptr() as *mut c_void;
                    desc_in = SecBufferDesc { ulVersion: SECBUFFER_VERSION, cBuffers: 1, pBuffers: &mut buf_in };
                    Some(&desc_in as *const SecBufferDesc)
                }
                None => None,
            };
            let mut buf_out = SecBuffer { cbBuffer: 0, BufferType: SECBUFFER_TOKEN, pvBuffer: std::ptr::null_mut() };
            let mut desc_out = SecBufferDesc { ulVersion: SECBUFFER_VERSION, cBuffers: 1, pBuffers: &mut buf_out };
            let mut nuevo = self.ctx.unwrap_or_default();
            let mut attrs = 0u32;
            let r = InitializeSecurityContextW(
                Some(&self.cred),
                self.ctx.as_ref().map(|c| c as *const SecHandle),
                Some(PCWSTR(self.destino.as_ptr()).as_ptr() as *const u16),
                ISC_REQ_ALLOCATE_MEMORY | ISC_REQ_CONNECTION,
                0,
                SECURITY_NATIVE_DREP,
                p_in,
                0,
                Some(&mut nuevo),
                Some(&mut desc_out),
                &mut attrs,
                None,
            );
            self.ctx = Some(nuevo);
            let token = if !buf_out.pvBuffer.is_null() && buf_out.cbBuffer > 0 {
                let v = std::slice::from_raw_parts(buf_out.pvBuffer as *const u8, buf_out.cbBuffer as usize).to_vec();
                let _ = FreeContextBuffer(buf_out.pvBuffer);
                v
            } else {
                vec![]
            };
            if r == SEC_E_OK || r == SEC_I_CONTINUE_NEEDED || r == SEC_I_COMPLETE_AND_CONTINUE {
                Ok(token)
            } else {
                fallo(format!("Windows no ha podido generar la credencial ({:#010x})", r.0 as u32))
            }
        }
    }
}

/// «DOMINIO\usuario» de la sesión actual.
pub fn usuario_actual() -> String {
    let d = std::env::var("USERDOMAIN").unwrap_or_default();
    let u = std::env::var("USERNAME").unwrap_or_default();
    if d.is_empty() || d.eq_ignore_ascii_case(&std::env::var("COMPUTERNAME").unwrap_or_default()) {
        u
    } else {
        format!("{d}\\{u}")
    }
}
