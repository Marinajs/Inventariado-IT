//! Envío de avisos por SMTP (Exchange, Microsoft 365, Gmail...).
use crate::comun::*;
use lettre::{
    message::{header::ContentType, Mailbox},
    transport::smtp::{
        authentication::Credentials,
        client::{Tls, TlsParameters},
    },
    Message, SmtpTransport, Transport,
};
use std::collections::HashMap;
use std::time::Duration;

pub struct Smtp {
    pub host: String,
    pub puerto: u16,
    pub seguridad: String, // starttls | tls | ninguna
    pub usuario: String,
    pub password: String,
    pub remitente: String,
    pub invalidos: bool,
}

impl Smtp {
    pub fn de_config(m: &HashMap<String, String>, k: &[u8; 32]) -> Option<Smtp> {
        let g = |x: &str| m.get(x).cloned().unwrap_or_default();
        if g("smtp_host").trim().is_empty() {
            return None;
        }
        let pass = g("smtp_pass_enc");
        Some(Smtp {
            host: g("smtp_host").trim().to_string(),
            puerto: g("smtp_puerto").trim().parse().unwrap_or(587),
            seguridad: g("smtp_seguridad"),
            usuario: g("smtp_usuario").trim().to_string(),
            password: if pass.is_empty() { String::new() } else { descifrar(k, &pass) },
            remitente: {
                let r = g("smtp_remitente");
                if r.trim().is_empty() { g("smtp_usuario") } else { r }
            },
            invalidos: g("smtp_invalidos") == "1",
        })
    }

    pub fn enviar(&self, para: &[String], asunto: &str, html: &str) -> R<()> {
        let para: Vec<&String> = para.iter().filter(|p| p.contains('@')).collect();
        if para.is_empty() {
            return fallo("No hay destinatarios con correo");
        }
        let desde: Mailbox = format!("Inventario <{}>", self.remitente.trim())
            .parse()
            .map_err(|e| Fallo(format!("Remitente no válido: {e}")))?;
        let mut b = Message::builder().from(desde).subject(asunto);
        for p in para {
            b = b.to(p.trim().parse().map_err(|e| Fallo(format!("Correo no válido «{p}»: {e}")))?);
        }
        let msg = b.header(ContentType::TEXT_HTML).body(html.to_string())?;
        let tlsp = TlsParameters::builder(self.host.clone())
            .dangerous_accept_invalid_certs(self.invalidos)
            .dangerous_accept_invalid_hostnames(self.invalidos)
            .build()?;
        let tls = match self.seguridad.as_str() {
            "tls" => Tls::Wrapper(tlsp),
            "ninguna" => Tls::None,
            _ => Tls::Required(tlsp),
        };
        let mut t = SmtpTransport::builder_dangerous(&self.host).port(self.puerto).tls(tls).timeout(Some(Duration::from_secs(20)));
        if !self.usuario.is_empty() {
            t = t.credentials(Credentials::new(self.usuario.clone(), self.password.clone()));
        }
        t.build().send(&msg).map_err(|e| Fallo(format!("Error SMTP: {e}")))?;
        Ok(())
    }
}
