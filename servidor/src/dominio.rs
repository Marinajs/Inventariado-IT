//! Detección del dominio de Windows y de sus controladores (registros SRV del DNS), sin credenciales.
use windows::core::{HSTRING, PWSTR};
use windows::Win32::NetworkManagement::Dns::{DnsFree, DnsFreeRecordList, DnsQuery_W, DNS_QUERY_STANDARD, DNS_RECORDA, DNS_RECORDW, DNS_TYPE_SRV};
use windows::Win32::NetworkManagement::NetManagement::{NetApiBufferFree, NetGetJoinInformation, NetSetupDomainName, NETSETUP_JOIN_STATUS};
use windows::Win32::System::SystemInformation::{ComputerNameDnsDomain, GetComputerNameExW};

/// Dominio DNS del equipo (vacío si no está en un dominio).
pub fn dns() -> String {
    if netbios().is_empty() {
        return String::new();
    }
    let mut b = [0u16; 256];
    let mut n = b.len() as u32;
    match unsafe { GetComputerNameExW(ComputerNameDnsDomain, Some(PWSTR(b.as_mut_ptr())), &mut n) } {
        Ok(()) => String::from_utf16_lossy(&b[..n as usize]).to_lowercase(),
        Err(_) => String::new(),
    }
}

/// Nombre NetBIOS del dominio del equipo (vacío si está en un grupo de trabajo).
pub fn netbios() -> String {
    let mut p = PWSTR::null();
    let mut tipo = NETSETUP_JOIN_STATUS::default();
    unsafe {
        if NetGetJoinInformation(None, &mut p, &mut tipo) != 0 || p.is_null() {
            return String::new();
        }
        let s = p.to_string().unwrap_or_default();
        NetApiBufferFree(Some(p.0 as *const _));
        if tipo == NetSetupDomainName { s } else { String::new() }
    }
}

pub fn valido(d: &str) -> bool {
    !d.is_empty() && d.len() < 200 && d.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

/// Controladores que anuncia el DNS del dominio.
pub fn controladores(dominio: &str) -> Vec<String> {
    let nombre = HSTRING::from(format!("_ldap._tcp.dc._msdcs.{dominio}"));
    let mut lista: *mut DNS_RECORDA = std::ptr::null_mut();
    let mut v: Vec<String> = vec![];
    unsafe {
        if DnsQuery_W(&nombre, DNS_TYPE_SRV, DNS_QUERY_STANDARD, None, &mut lista, None).0 != 0 {
            return v;
        }
        // DnsQuery_W devuelve registros con texto UTF-16 aunque el tipo del parámetro sea el «A»
        let mut p = lista as *const DNS_RECORDW;
        while !p.is_null() {
            if (*p).wType == DNS_TYPE_SRV.0 {
                let n = (*p).Data.Srv.pNameTarget.to_string().unwrap_or_default().trim_end_matches('.').to_lowercase();
                if !n.is_empty() && !v.contains(&n) {
                    v.push(n);
                }
            }
            p = (*p).pNext;
        }
        DnsFree(Some(lista as *const _), DnsFreeRecordList);
    }
    v.sort();
    v
}
