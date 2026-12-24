//! Directorio Activo: inicio de sesión por LDAP, grupos → rol y sincronización de fichas de usuario.
use crate::{dominio, registro};
use inventario_core::comun::*;
use inventario_core::db;
use inventario_core::logica::{self, Estado};
use ldap3::{ldap_escape, Ldap, LdapConnAsync, LdapConnSettings, Scope, SearchEntry};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::Duration;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Mapeo {
    pub grupo: String,
    pub rol: String,
    #[serde(default)]
    pub permisos: Vec<String>,
}

#[derive(Clone, Debug, Default)]
pub struct Config {
    pub activo: bool,
    pub servidor: String, // uno o varios controladores, separados por coma
    pub puerto: u16,
    pub seguridad: String, // ninguna | ldaps | starttls
    pub ignorar_cert: bool,
    pub base_dn: String,
    pub dominio: String, // NetBIOS (EMPRESA) para reconocer DOMINIO\usuario
    pub bind_usuario: String,
    pub bind_pass: String,
    pub sso: bool,
    pub ou_sync: String,
    pub filtro: String,
    pub sync_activo: bool,
    pub sync_minutos: u64,
    pub sync_bajas: bool,
    pub grupos: Vec<Mapeo>,
}

pub const ATRIBUTOS: &[&str] = &[
    "sAMAccountName",
    "userPrincipalName",
    "givenName",
    "sn",
    "displayName",
    "mail",
    "department",
    "title",
    "telephoneNumber",
    "mobile",
    "physicalDeliveryOfficeName",
    "userAccountControl",
    "objectGUID",
    "distinguishedName",
    "objectSid",
    "primaryGroupID",
];

impl Config {
    pub fn leer(st: &Estado) -> Config {
        let m = st.con(|c| logica::config_todo(c)).unwrap_or_default();
        let g = |k: &str| m.get(k).cloned().unwrap_or_default();
        let si = |k: &str| g(k) == "1";
        Config {
            activo: si("ad_activo"),
            servidor: g("ad_servidor"),
            puerto: g("ad_puerto").parse().unwrap_or(0),
            seguridad: if g("ad_seguridad").is_empty() { "ninguna".into() } else { g("ad_seguridad") },
            ignorar_cert: si("ad_ignorar_cert"),
            base_dn: g("ad_base_dn"),
            dominio: g("ad_dominio"),
            bind_usuario: g("ad_bind_usuario"),
            bind_pass: logica::config_secreta(st, "ad_bind_pass"),
            sso: si("ad_sso"),
            ou_sync: g("ad_ou_sync"),
            filtro: g("ad_filtro"),
            sync_activo: si("ad_sync_activo"),
            sync_minutos: g("ad_sync_minutos").parse().unwrap_or(60).max(5),
            sync_bajas: g("ad_sync_bajas") != "0",
            grupos: serde_json::from_str(&g("ad_grupos")).unwrap_or_default(),
        }
    }

    pub fn servidores(&self) -> Vec<String> {
        self.servidor.split([',', ';', ' ', '\n']).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect()
    }

    fn url(&self, servidor: &str) -> String {
        let puerto = if self.puerto > 0 { self.puerto } else if self.seguridad == "ldaps" { 636 } else { 389 };
        let esquema = if self.seguridad == "ldaps" { "ldaps" } else { "ldap" };
        format!("{esquema}://{servidor}:{puerto}")
    }

    /// Conecta con el primer controlador que responda.
    async fn conectar(&self) -> R<Ldap> {
        let mut errores = vec![];
        for s in self.servidores() {
            match self.conectar_con(&s).await {
                Ok(l) => return Ok(l),
                Err(e) => errores.push(e.0),
            }
        }
        if errores.is_empty() {
            return fallo("Falta el servidor del Directorio Activo");
        }
        fallo(errores.join(" · "))
    }

    async fn conectar_con(&self, servidor: &str) -> R<Ldap> {
        let url = self.url(servidor);
        let ajustes = LdapConnSettings::new()
            .set_conn_timeout(Duration::from_secs(8))
            .set_starttls(self.seguridad == "starttls")
            .set_no_tls_verify(self.ignorar_cert);
        let (conn, ldap) = tokio::time::timeout(Duration::from_secs(10), LdapConnAsync::with_settings(ajustes, &url))
            .await
            .map_err(|_| Fallo(format!("{url} no responde")))?
            .map_err(|e| Fallo(format!("No se pudo conectar con {url}: {e}")))?;
        ldap3::drive!(conn);
        Ok(ldap)
    }

    /// Conexión con la cuenta de servicio (lectura del directorio).
    pub async fn conectar_servicio(&self) -> R<Ldap> {
        let mut l = self.conectar().await?;
        if self.bind_usuario.trim().is_empty() || self.bind_pass.is_empty() {
            return fallo("Falta la cuenta de servicio del Directorio Activo");
        }
        l.with_timeout(Duration::from_secs(10))
            .simple_bind(self.bind_usuario.trim(), &self.bind_pass)
            .await?
            .success()
            .map_err(|e| Fallo(format!("La cuenta de servicio no puede entrar en el AD: {e}")))?;
        Ok(l)
    }
}

/// Quita el dominio: «EMPRESA\\ana», «ana@empresa.local» → «ana».
pub fn sam_de(usuario: &str) -> String {
    let u = usuario.trim();
    let u = u.rsplit('\\').next().unwrap_or(u);
    u.split('@').next().unwrap_or(u).to_string()
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct UsuarioAd {
    pub dn: String,
    pub sam: String,
    pub guid: String,
    pub nombre: String,
    pub apellidos: String,
    pub email: String,
    pub departamento: String,
    pub cargo: String,
    pub telefono: String,
    pub ubicacion: String,
    pub deshabilitado: bool,
    pub grupos: Vec<String>,
}

fn guid_hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn usuario_de(e: SearchEntry) -> UsuarioAd {
    let a = |k: &str| e.attrs.iter().find(|(n, _)| n.eq_ignore_ascii_case(k)).and_then(|(_, v)| v.first().cloned()).unwrap_or_default();
    let uac: u32 = a("userAccountControl").parse().unwrap_or(0);
    let mut nombre = a("givenName");
    let mut apellidos = a("sn");
    if nombre.is_empty() && apellidos.is_empty() {
        nombre = a("displayName");
        if nombre.is_empty() {
            nombre = a("sAMAccountName");
        }
        apellidos.clear();
    }
    let tel = if a("telephoneNumber").is_empty() { a("mobile") } else { a("telephoneNumber") };
    UsuarioAd {
        dn: if a("distinguishedName").is_empty() { e.dn.clone() } else { a("distinguishedName") },
        sam: a("sAMAccountName"),
        guid: e.bin_attrs.iter().find(|(n, _)| n.eq_ignore_ascii_case("objectGUID")).and_then(|(_, v)| v.first()).map(|b| guid_hex(b)).unwrap_or_default(),
        nombre,
        apellidos,
        email: a("mail"),
        departamento: a("department"),
        cargo: a("title"),
        telefono: tel,
        ubicacion: a("physicalDeliveryOfficeName"),
        deshabilitado: uac & 2 != 0,
        grupos: vec![],
    }
}

/// SID del grupo principal («Usuarios del dominio» casi siempre): el AD no lo incluye en `member`.
fn sid_grupo_principal(sid: &[u8], rid: u32) -> Option<String> {
    if sid.len() < 12 || !(sid.len() - 8).is_multiple_of(4) {
        return None;
    }
    let mut g = sid.to_vec();
    let n = g.len();
    g[n - 4..].copy_from_slice(&rid.to_le_bytes());
    Some(g.iter().map(|b| format!("\\{b:02x}")).collect())
}

/// Busca un usuario por su sAMAccountName y saca sus grupos (incluidos los anidados).
pub async fn buscar_usuario(cfg: &Config, l: &mut Ldap, usuario: &str) -> R<Option<UsuarioAd>> {
    let sam = sam_de(usuario);
    if sam.is_empty() {
        return Ok(None);
    }
    let filtro = format!("(&(objectCategory=person)(objectClass=user)(sAMAccountName={}))", ldap_escape(&sam));
    let (r, _) = l.search(&cfg.base_dn, Scope::Subtree, &filtro, ATRIBUTOS.to_vec()).await?.success()?;
    let Some(e) = r.into_iter().next() else { return Ok(None) };
    let e = SearchEntry::construct(e);
    let sid = e.bin_attrs.get("objectSid").and_then(|v| v.first()).cloned().or_else(|| e.attrs.get("objectSid").and_then(|v| v.first()).map(|s| s.clone().into_bytes()));
    let rid = e.attrs.get("primaryGroupID").and_then(|v| v.first()).and_then(|v| v.parse::<u32>().ok());
    let mut u = usuario_de(e);
    let mut filtros = format!("(member:1.2.840.113556.1.4.1941:={})", ldap_escape(&u.dn));
    if let Some(gsid) = sid.zip(rid).and_then(|(s, r)| sid_grupo_principal(&s, r)) {
        let (r, _) = l.search(&cfg.base_dn, Scope::Subtree, &format!("(&(objectClass=group)(objectSid={gsid}))"), vec!["distinguishedName"]).await?.success()?;
        if let Some(g) = r.into_iter().next() {
            let dn = SearchEntry::construct(g).dn;
            filtros += &format!("(distinguishedName={0})(member:1.2.840.113556.1.4.1941:={0})", ldap_escape(&dn));
        }
    }
    // grupos con la regla LDAP_MATCHING_RULE_IN_CHAIN (anidados)
    let fg = format!("(&(objectClass=group)(|{filtros}))");
    if let Ok(res) = l.search(&cfg.base_dn, Scope::Subtree, &fg, vec!["cn", "sAMAccountName", "distinguishedName"]).await {
        if let Ok((gs, _)) = res.success() {
            for g in gs {
                let e = SearchEntry::construct(g);
                u.grupos.push(e.dn.clone());
                for k in ["cn", "sAMAccountName"] {
                    if let Some(v) = e.attrs.get(k).and_then(|v| v.first()) {
                        u.grupos.push(v.clone());
                    }
                }
            }
        }
    }
    Ok(Some(u))
}

/// Rol que corresponde por los grupos del AD: Súper Admin > Admin > Usuario («personalizado»); los permisos se suman.
pub fn rol_por_grupos(cfg: &Config, grupos: &[String]) -> Option<(String, Vec<String>)> {
    let tiene = |g: &str| {
        let g = g.trim();
        // un DN completo solo vale para ese grupo: en otra OU puede haber otro con el mismo nombre
        grupos.iter().any(|x| x.to_lowercase() == g.to_lowercase())
    };
    let mapeados: Vec<&Mapeo> = cfg.grupos.iter().filter(|m| !m.grupo.trim().is_empty() && tiene(&m.grupo)).collect();
    if mapeados.iter().any(|m| m.rol == "superadmin") {
        return Some(("superadmin".into(), vec![]));
    }
    let mut permisos: Vec<String> = vec![];
    let hay_admin = mapeados.iter().any(|m| m.rol == "admin");
    for m in &mapeados {
        let ps: Vec<String> = if m.rol == "admin" { PERMISOS_ADMIN.iter().map(|s| s.to_string()).collect() } else { m.permisos.clone() };
        for p in ps {
            if !permisos.contains(&p) {
                permisos.push(p);
            }
        }
    }
    if mapeados.is_empty() {
        return None;
    }
    let rol = if hay_admin { "admin" } else { "personalizado" };
    Some((rol.into(), permisos))
}

/// Crea o actualiza la ficha de una persona del AD. Devuelve su id.
fn guardar_persona(c: &rusqlite::Connection, quien: &str, u: &UsuarioAd) -> R<(i64, bool)> {
    let existe: Option<i64> = c
        .query_row(
            "SELECT id FROM personas WHERE (ad_guid IS NOT NULL AND ad_guid=?1) OR (ad_sam IS NOT NULL AND ad_sam=?2 COLLATE NOCASE) ORDER BY ad_guid=?1 DESC LIMIT 1",
            params![u.guid, u.sam],
            |r| r.get(0),
        )
        .optional()?
        .or(
            // ficha creada a mano antes de conectar el AD: se reconoce por usuario o correo
            c.query_row(
                "SELECT id FROM personas WHERE ad_guid IS NULL AND ((usuario<>'' AND usuario=?1 COLLATE NOCASE) OR (?2<>'' AND email=?2 COLLATE NOCASE)) LIMIT 1",
                params![u.sam, u.email],
                |r| r.get(0),
            )
            .optional()?,
        );
    let vacio = |s: &str| if s.is_empty() { None } else { Some(s.to_string()) };
    match existe {
        Some(id) => {
            let antes = db::fila(c, "personas", id)?.unwrap_or_default();
            let s = |k: &str| antes.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
            let local = antes.get("pass_hash").is_some_and(|v| !v.is_null());
            let mut cambios = vec![];
            for (k, v) in [("nombre", &u.nombre), ("apellidos", &u.apellidos), ("email", &u.email), ("departamento", &u.departamento), ("cargo", &u.cargo), ("telefono", &u.telefono)] {
                if !v.is_empty() && s(k) != *v {
                    cambios.push(format!("{k}: «{}» → «{v}»", s(k)));
                }
            }
            c.execute(
                "UPDATE personas SET nombre=COALESCE(?,nombre), apellidos=COALESCE(?,apellidos), email=COALESCE(?,email), departamento=COALESCE(?,departamento),
                 cargo=COALESCE(?,cargo), telefono=COALESCE(?,telefono), usuario=COALESCE(NULLIF(usuario,''),?), ad_sam=?, ad_guid=COALESCE(?,ad_guid), ad_dn=?,
                 origen=CASE WHEN ? THEN origen ELSE 'ad' END WHERE id=?",
                params![vacio(&u.nombre), vacio(&u.apellidos), vacio(&u.email), vacio(&u.departamento), vacio(&u.cargo), vacio(&u.telefono), u.sam, u.sam, vacio(&u.guid), u.dn, local, id],
            )?;
            if !cambios.is_empty() {
                c.execute("UPDATE personas SET modificado=? WHERE id=?", params![ahora(), id])?;
                db::log(c, quien, "usuario", id, None, Some(id), "Modificación", &format!("Actualizado desde el AD: {}", cambios.join(", ")))?;
            }
            Ok((id, false))
        }
        None => {
            c.execute(
                "INSERT INTO personas(nombre,apellidos,usuario,email,telefono,departamento,cargo,ubicacion,fecha_alta,activo,origen,ad_sam,ad_guid,ad_dn,creado,modificado)
                 VALUES(?,?,?,?,?,?,?,?,?,?, 'ad',?,?,?,?,?)",
                params![u.nombre, u.apellidos, u.sam, u.email, u.telefono, u.departamento, u.cargo, u.ubicacion, hoy(), if u.deshabilitado { 0 } else { 1 }, u.sam, vacio(&u.guid), u.dn, ahora(), ahora()],
            )?;
            let id = c.last_insert_rowid();
            if u.deshabilitado {
                c.execute("UPDATE personas SET fecha_baja=?, ad_baja=1 WHERE id=?", params![hoy(), id])?;
            }
            db::log(c, quien, "usuario", id, None, Some(id), "Alta", &format!("Alta desde el Directorio Activo ({})", u.sam))?;
            Ok((id, true))
        }
    }
}

/// Inicio de sesión de un usuario del AD (ya autenticado por contraseña o por Windows).
/// Devuelve el id de su ficha si tiene acceso.
pub fn entrar(st: &Estado, cfg: &Config, u: &UsuarioAd) -> R<i64> {
    if u.deshabilitado {
        return fallo("Tu cuenta está deshabilitada en el Directorio Activo");
    }
    let por_grupo = rol_por_grupos(cfg, &u.grupos);
    st.con(|c| {
        let tx = c.transaction()?;
        let (id, _) = guardar_persona(&tx, "Directorio Activo", u)?;
        let f = db::fila(&tx, "personas", id)?.unwrap_or_default();
        let manual = f.get("permisos_manual").and_then(|v| v.as_i64()) == Some(1);
        if f.get("activo").and_then(|v| v.as_i64()) != Some(1) {
            return fallo("Tu ficha está dada de baja en el inventario");
        }
        if !manual {
            match &por_grupo {
                Some((rol, ps)) => {
                    tx.execute("UPDATE personas SET rol=?, permisos=? WHERE id=?", params![rol, serde_json::to_string(ps)?, id])?;
                }
                None => {
                    tx.execute("UPDATE personas SET rol=NULL, permisos=NULL WHERE id=?", [id])?;
                    tx.commit()?;
                    return fallo("Tu usuario del Directorio Activo no está en ningún grupo con acceso al inventario");
                }
            }
        } else if f.get("rol").and_then(|v| v.as_str()).map(|r| r.is_empty() || r == "sin_acceso").unwrap_or(true) {
            tx.commit()?;
            return fallo("Un Súper Admin te ha quitado el acceso al inventario");
        }
        tx.execute("UPDATE personas SET ultimo_acceso=? WHERE id=?", params![ahora(), id])?;
        tx.commit()?;
        Ok(id)
    })
}

/// Usuario + contraseña contra el AD.
pub async fn login_password(st: &Estado, usuario: &str, password: &str) -> R<i64> {
    let cfg = Config::leer(st);
    if !cfg.activo {
        return fallo("El acceso con el Directorio Activo no está activado en el servidor");
    }
    if password.is_empty() {
        return fallo("Escribe la contraseña");
    }
    let mut l = cfg.conectar_servicio().await?;
    let u = buscar_usuario(&cfg, &mut l, usuario).await?.ok_or_else(|| Fallo("Usuario o contraseña incorrectos".into()))?;
    let _ = l.unbind().await;
    // comprobar la contraseña con una conexión aparte a nombre del usuario
    let mut lu = cfg.conectar().await?;
    let ok = lu.with_timeout(Duration::from_secs(10)).simple_bind(&u.dn, password).await.map(|r| r.success().is_ok()).unwrap_or(false);
    let _ = lu.unbind().await;
    if !ok {
        registro::info(&format!("Inicio de sesión AD fallido: {usuario}"));
        return fallo("Usuario o contraseña incorrectos");
    }
    entrar(st, &cfg, &u)
}

/// Inicio de sesión ya autenticado por Windows (SSO): «DOMINIO\\usuario».
pub async fn login_windows(st: &Estado, cuenta: &str) -> R<i64> {
    let cfg = Config::leer(st);
    if !cfg.activo || !cfg.sso {
        return fallo("El acceso automático con Windows no está activado en el servidor");
    }
    if let Some((dom, _)) = cuenta.split_once('\\') {
        if !cfg.dominio.trim().is_empty() && !dom.eq_ignore_ascii_case(cfg.dominio.trim()) {
            return fallo(format!("Tu sesión de Windows es del dominio {dom}, que no es el del inventario"));
        }
    }
    let mut l = cfg.conectar_servicio().await?;
    let u = buscar_usuario(&cfg, &mut l, cuenta).await?.ok_or_else(|| Fallo(format!("No se encuentra {cuenta} en el Directorio Activo")))?;
    let _ = l.unbind().await;
    entrar(st, &cfg, &u)
}

// ---------- detección ----------

/// Modos de conexión, del más seguro al menos: (seguridad, sin comprobar el certificado).
const MODOS: [(&str, bool); 4] = [("ldaps", false), ("starttls", false), ("ldaps", true), ("ninguna", false)];

/// Lee el DN base sin credenciales. Sirve para saber si un controlador admite un modo de conexión.
async fn raiz(servidor: &str, seguridad: &str, ignorar_cert: bool) -> R<String> {
    let cfg = Config { servidor: servidor.into(), seguridad: seguridad.into(), ignorar_cert, ..Default::default() };
    let mut l = cfg.conectar().await?;
    let (r, _) = l.with_timeout(Duration::from_secs(6)).search("", Scope::Base, "(objectClass=*)", vec!["defaultNamingContext"]).await?.success()?;
    let _ = l.unbind().await;
    r.into_iter()
        .next()
        .and_then(|e| SearchEntry::construct(e).attrs.remove("defaultNamingContext"))
        .and_then(|v| v.into_iter().next())
        .ok_or_else(|| Fallo("No es un controlador de dominio".into()))
}

fn mejor_modo(admite: &[[bool; 4]]) -> usize {
    (0..MODOS.len()).find(|j| admite.iter().any(|a| a[*j])).unwrap_or(3)
}

/// Propone la configuración: dominio del equipo, controladores del DNS (más los escritos a mano) y la conexión más segura.
pub async fn detectar(dominio_pedido: &str, a_mano: &str) -> R<Value> {
    let pedido = dominio_pedido.trim().to_lowercase();
    let propio = dominio::dns();
    let dom = if pedido.is_empty() { propio.clone() } else { pedido };
    if dom.is_empty() {
        return fallo("Este servidor no está en un dominio: escribe el nombre del dominio (por ejemplo empresa.local)");
    }
    if !dominio::valido(&dom) {
        return fallo("El nombre del dominio no es válido");
    }
    let d2 = dom.clone();
    let mut dcs = tokio::task::spawn_blocking(move || dominio::controladores(&d2)).await?;
    for x in (Config { servidor: a_mano.to_lowercase(), ..Default::default() }).servidores() {
        if !dominio::valido(&x) {
            return fallo(format!("«{x}» no es un nombre de servidor válido"));
        }
        if !dcs.contains(&x) {
            dcs.push(x);
        }
    }
    if dcs.is_empty() {
        return fallo(format!("El DNS no anuncia ningún controlador para {dom}: escríbelos a mano"));
    }
    let mut pruebas = tokio::task::JoinSet::new();
    for (i, dc) in dcs.iter().enumerate() {
        for (j, (s, ig)) in MODOS.iter().enumerate() {
            let dc = dc.clone();
            pruebas.spawn(async move { (i, j, raiz(&dc, s, *ig).await) });
        }
    }
    let mut admite = vec![[false; 4]; dcs.len()];
    let mut base = String::new();
    while let Some(r) = pruebas.join_next().await {
        if let (i, j, Ok(b)) = r? {
            admite[i][j] = true;
            base = b;
        }
    }
    if base.is_empty() {
        return fallo(format!("Ningún controlador de {dom} responde por LDAP ({})", dcs.join(", ")));
    }
    // manda la seguridad: se proponen solo los controladores que admiten el mejor modo disponible
    let modo = mejor_modo(&admite);
    let netbios = if dom == propio { dominio::netbios() } else { dom.split('.').next().unwrap_or("").to_uppercase() };
    Ok(json!({
        "dominio_dns": dom, "dominio": netbios, "base_dn": base, "seguridad": MODOS[modo].0, "ignorar_cert": MODOS[modo].1,
        "controladores": dcs.iter().zip(&admite).map(|(n, a)| json!({ "nombre": n, "responde": a.contains(&true), "cifrado": a[..3].contains(&true), "cert_valido": a[0] || a[1], "propuesto": a[modo] })).collect::<Vec<_>>(),
    }))
}

/// Grupos de seguridad del dominio, para elegirlos en la consola.
pub async fn listar_grupos(st: &Estado) -> R<Value> {
    let cfg = Config::leer(st);
    let mut l = cfg.conectar_servicio().await?;
    let filtro = "(&(objectCategory=group)(groupType:1.2.840.113556.1.4.803:=2147483648))";
    let mut s = l
        .streaming_search_with(ldap3::adapters::PagedResults::new(500), &cfg.base_dn, Scope::Subtree, filtro, vec!["cn", "distinguishedName", "description", "groupType"])
        .await?;
    let mut v: Vec<(String, Value)> = vec![];
    while let Some(e) = s.next().await? {
        let e = SearchEntry::construct(e);
        let a = |k: &str| e.attrs.get(k).and_then(|v| v.first()).cloned().unwrap_or_default();
        let tipo: i64 = a("groupType").parse().unwrap_or(0);
        let ambito = if tipo & 8 != 0 { "Universal" } else if tipo & 4 != 0 { "Local de dominio" } else { "Global" };
        let dn = if a("distinguishedName").is_empty() { e.dn.clone() } else { a("distinguishedName") };
        v.push((a("cn").to_lowercase(), json!({ "nombre": a("cn"), "dn": dn, "descripcion": a("description"), "ambito": ambito })));
    }
    s.finish().await.success()?;
    let _ = l.unbind().await;
    v.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(Value::Array(v.into_iter().map(|x| x.1).collect()))
}

/// Prueba de conexión desde la consola.
pub async fn probar(st: &Estado, usuario: Option<String>) -> R<Value> {
    let cfg = Config::leer(st);
    let mut l = cfg.conectar_servicio().await?;
    let mut out = json!({ "conexion": format!("Conectado con la cuenta de servicio ({})", cfg.servidores().join(", ")) });
    let filtro = filtro_sync(&cfg);
    let base = if cfg.ou_sync.trim().is_empty() { cfg.base_dn.clone() } else { cfg.ou_sync.clone() };
    let mut n = 0usize;
    let mut s = l.streaming_search_with(ldap3::adapters::PagedResults::new(500), &base, Scope::Subtree, &filtro, vec!["sAMAccountName"]).await?;
    while let Some(_e) = s.next().await? {
        n += 1;
    }
    s.finish().await.success()?;
    out["usuarios_sync"] = json!(n);
    if let Some(u) = usuario.filter(|u| !u.trim().is_empty()) {
        match buscar_usuario(&cfg, &mut l, &u).await? {
            Some(x) => {
                let rol = rol_por_grupos(&cfg, &x.grupos);
                out["usuario"] = json!({ "datos": x, "rol": rol.as_ref().map(|r| r.0.clone()), "permisos": rol.map(|r| r.1) });
            }
            None => out["usuario"] = json!({ "error": format!("No se encuentra «{u}» bajo {}", cfg.base_dn) }),
        }
    }
    let _ = l.unbind().await;
    Ok(out)
}

fn filtro_sync(cfg: &Config) -> String {
    let extra = cfg.filtro.trim();
    let base = "(objectCategory=person)(objectClass=user)";
    if extra.is_empty() {
        format!("(&{base})")
    } else if extra.starts_with('(') {
        format!("(&{base}{extra})")
    } else {
        format!("(&{base}({extra}))")
    }
}

/// Sincroniza las fichas de usuario con la OU configurada: altas, cambios y bajas (sin tocar los equipos).
pub async fn sincronizar(st: &Estado) -> R<Value> {
    let cfg = Config::leer(st);
    if !cfg.activo {
        return fallo("El Directorio Activo no está activado");
    }
    let mut l = cfg.conectar_servicio().await?;
    let base = if cfg.ou_sync.trim().is_empty() { cfg.base_dn.clone() } else { cfg.ou_sync.clone() };
    let mut usuarios = vec![];
    let mut s = l.streaming_search_with(ldap3::adapters::PagedResults::new(500), &base, Scope::Subtree, &filtro_sync(&cfg), ATRIBUTOS.to_vec()).await?;
    while let Some(e) = s.next().await? {
        let u = usuario_de(SearchEntry::construct(e));
        if !u.sam.is_empty() && !u.sam.ends_with('$') {
            usuarios.push(u);
        }
    }
    s.finish().await.success()?;
    let _ = l.unbind().await;
    let quien = "Sincronización AD";
    let (altas, bajas, reactivados, total) = st.con(|c| {
        let tx = c.transaction()?;
        let (mut altas, mut bajas, mut react) = (0, 0, 0);
        for u in &usuarios {
            let (id, nuevo) = guardar_persona(&tx, quien, u)?;
            if nuevo {
                altas += 1;
                continue;
            }
            let (activo, ad_baja): (i64, i64) = tx.query_row("SELECT COALESCE(activo,1), COALESCE(ad_baja,0) FROM personas WHERE id=?", [id], |r| Ok((r.get(0)?, r.get(1)?)))?;
            if u.deshabilitado && activo == 1 && cfg.sync_bajas {
                tx.execute("UPDATE personas SET activo=0, fecha_baja=?, ad_baja=1, modificado=? WHERE id=?", params![hoy(), ahora(), id])?;
                let n: i64 = tx.query_row("SELECT COUNT(*) FROM activos WHERE persona_id=?", [id], |r| r.get(0))?;
                let aviso = if n > 0 { format!(" · conserva {n} equipos asignados: revisa la baja") } else { String::new() };
                db::log(&tx, quien, "usuario", id, None, Some(id), "Baja", &format!("Baja: cuenta deshabilitada en el Directorio Activo{aviso}"))?;
                bajas += 1;
            } else if !u.deshabilitado && activo == 0 && ad_baja == 1 {
                tx.execute("UPDATE personas SET activo=1, fecha_baja=NULL, ad_baja=0, modificado=? WHERE id=?", params![ahora(), id])?;
                db::log(&tx, quien, "usuario", id, None, Some(id), "Alta", "Reactivado: la cuenta vuelve a estar habilitada en el Directorio Activo")?;
                react += 1;
            }
        }
        let resumen = format!("{} cuentas leídas · {altas} altas · {bajas} bajas · {react} reactivadas", usuarios.len());
        tx.execute("INSERT OR REPLACE INTO config(clave,valor) VALUES('ad_sync_ultima',?)", [format!("{} — {resumen}", ahora())])?;
        db::log(&tx, quien, "ajustes", 0, None, None, "Sincronización", &resumen)?;
        tx.commit()?;
        Ok((altas, bajas, react, usuarios.len()))
    })?;
    registro::info(&format!("Sincronización AD: {total} cuentas, {altas} altas, {bajas} bajas, {reactivados} reactivadas"));
    Ok(json!({ "total": total, "altas": altas, "bajas": bajas, "reactivados": reactivados }))
}

/// Guarda la configuración del AD que llega de la consola.
pub fn guardar_config(st: &Estado, quien: &str, v: &Value) -> R<()> {
    let mut m: HashMap<String, String> = HashMap::new();
    for k in ["servidor", "puerto", "seguridad", "base_dn", "dominio", "bind_usuario", "bind_pass", "ou_sync", "filtro", "sync_minutos"] {
        if let Some(x) = v.get(k) {
            m.insert(format!("ad_{k}"), x.as_str().map(|s| s.trim().to_string()).unwrap_or_else(|| x.to_string()));
        }
    }
    for k in ["activo", "ignorar_cert", "sso", "sync_activo", "sync_bajas"] {
        if let Some(x) = v.get(k) {
            m.insert(format!("ad_{k}"), if x.as_bool().unwrap_or(false) { "1" } else { "0" }.into());
        }
    }
    if let Some(g) = v.get("grupos") {
        let gs: Vec<Mapeo> = serde_json::from_value(g.clone())?;
        for x in &gs {
            if !["superadmin", "admin", "personalizado"].contains(&x.rol.as_str()) {
                return fallo(format!("Rol no válido para el grupo {}", x.grupo));
            }
        }
        m.insert("ad_grupos".into(), serde_json::to_string(&gs)?);
    }
    logica::guardar_config(st, quien, m)
}

pub fn config_json(st: &Estado) -> Value {
    let c = Config::leer(st);
    let ultima = st.con(|x| Ok(db::cfg(x, "ad_sync_ultima"))).unwrap_or_default();
    json!({
        "activo": c.activo, "servidor": c.servidor, "puerto": if c.puerto > 0 { c.puerto.to_string() } else { String::new() },
        "seguridad": c.seguridad, "ignorar_cert": c.ignorar_cert, "base_dn": c.base_dn, "dominio": c.dominio,
        "bind_usuario": c.bind_usuario, "bind_pass_puesta": !c.bind_pass.is_empty(), "sso": c.sso,
        "ou_sync": c.ou_sync, "filtro": c.filtro, "sync_activo": c.sync_activo, "sync_minutos": c.sync_minutos,
        "sync_bajas": c.sync_bajas, "grupos": c.grupos, "sync_ultima": ultima,
        "dominio_equipo": dominio::netbios(),
        "dns_equipo": dominio::dns(),
    })
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn cfg(grupos: &[(&str, &str, &[&str])]) -> Config {
        Config { grupos: grupos.iter().map(|(g, r, p)| Mapeo { grupo: g.to_string(), rol: r.to_string(), permisos: p.iter().map(|x| x.to_string()).collect() }).collect(), ..Default::default() }
    }
    fn g(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn varios_controladores() {
        let c = Config { servidor: "dc1.empresa.local, dc2.empresa.local;dc3".into(), ..Default::default() };
        assert_eq!(c.servidores(), ["dc1.empresa.local", "dc2.empresa.local", "dc3"]);
        assert_eq!(c.url("dc3"), "ldap://dc3:389");
    }

    #[test]
    fn dn_no_vale_para_otro_grupo_con_el_mismo_nombre() {
        let c = cfg(&[("CN=IT,OU=Grupos,DC=empresa,DC=local", "superadmin", &[])]);
        assert!(rol_por_grupos(&c, &g(&["CN=IT,OU=Otra,DC=empresa,DC=local", "IT"])).is_none());
        assert_eq!(rol_por_grupos(&c, &g(&["cn=it,ou=grupos,dc=empresa,dc=local"])).unwrap().0, "superadmin");
    }

    #[test]
    fn nombre_y_suma_de_permisos() {
        let c = cfg(&[("A", "personalizado", &["datos"]), ("B", "personalizado", &["datos", "prestamos"])]);
        assert_eq!(rol_por_grupos(&c, &g(&["a", "b"])).unwrap().1, ["datos", "prestamos"]);
        assert!(rol_por_grupos(&c, &g(&["C"])).is_none());
        assert_eq!(rol_por_grupos(&c, &g(&["a"])).unwrap().0, "personalizado");
        // Admin + Usuario: sigue siendo Admin, con los permisos sumados
        let c = cfg(&[("A", "admin", &[]), ("B", "personalizado", &["sims"])]);
        let (rol, ps) = rol_por_grupos(&c, &g(&["a", "b"])).unwrap();
        assert_eq!(rol, "admin");
        assert!(ps.contains(&"sims".to_string()));
    }

    #[test]
    fn se_prefiere_cifrar_con_menos_controladores() {
        assert_eq!(MODOS[mejor_modo(&[[false, false, false, true], [false, false, true, true]])], ("ldaps", true));
        assert_eq!(MODOS[mejor_modo(&[[false, false, false, true]])].0, "ninguna");
    }

    #[test]
    fn sid_principal() {
        let sid = [1, 2, 0, 0, 0, 0, 0, 5, 21, 0, 0, 0, 9, 0, 0, 0];
        assert_eq!(sid_grupo_principal(&sid, 513).unwrap(), r"\01\02\00\00\00\00\00\05\15\00\00\00\01\02\00\00");
        assert!(sid_grupo_principal(&[1, 2], 513).is_none());
    }

    /// Contra el dominio real del equipo, sin credenciales: cargo test -p inventario-servidor -- --ignored --nocapture
    #[tokio::test]
    #[ignore]
    async fn detectar_dominio_real() {
        println!("{:#}", detectar("", "").await.unwrap());
    }
}
