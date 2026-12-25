//! Comandos del inventario, independientes de Tauri: el servidor los ejecuta en nombre del operador
//! que ha iniciado sesión. Cada uno comprueba sus permisos aquí, nunca en el cliente.
use crate::comun::*;
use crate::correo::Smtp;
use crate::db::{self, Fila};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rusqlite::{params, types::Value as SV, Connection, OptionalExtension};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

pub struct Estado {
    pub db: Mutex<Connection>,
    pub dir: PathBuf,
    pub clave: [u8; 32],
}

impl Estado {
    pub fn abrir(dir: PathBuf) -> R<Estado> {
        let c = db::abrir(&dir)?;
        let clave = clave(&dir)?;
        Ok(Estado { db: Mutex::new(c), dir, clave })
    }
    pub fn con<T>(&self, f: impl FnOnce(&mut Connection) -> R<T>) -> R<T> {
        let mut g = self.db.lock().unwrap_or_else(|e| e.into_inner());
        f(&mut g)
    }
    pub fn adjuntos(&self) -> PathBuf {
        self.dir.join("adjuntos")
    }
    fn borrar_archivos(&self, a: Vec<String>) {
        for x in a {
            if archivo_seguro(&x) {
                let _ = std::fs::remove_file(self.adjuntos().join(x));
            }
        }
    }
    pub fn escribir_archivo(&self, nombre: &str, datos: &[u8]) -> R<String> {
        let ext = std::path::Path::new(nombre)
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .filter(|e| e.len() <= 5 && e.chars().all(|c| c.is_ascii_alphanumeric()))
            .unwrap_or_else(|| "bin".into());
        let archivo = format!("{}.{ext}", uuid::Uuid::new_v4().simple());
        std::fs::write(self.adjuntos().join(&archivo), datos)?;
        Ok(archivo)
    }
}

pub fn archivo_seguro(n: &str) -> bool {
    !n.is_empty() && !n.contains(['/', '\\', ':']) && !n.contains("..")
}

fn exige(op: &Operador, p: &str) -> R<()> {
    if p.is_empty() || op.puede(p) {
        Ok(())
    } else {
        fallo(format!("No tienes permiso: {}", nombre_permiso(p)))
    }
}

/// Construye el operador a partir de su ficha. `None` si no puede entrar.
pub fn operador_de(f: &Fila) -> Option<Operador> {
    let s = |k: &str| f.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let rol = s("rol");
    if f.get("activo").and_then(|v| v.as_i64()) != Some(1) || rol.is_empty() || rol == "sin_acceso" {
        return None;
    }
    if s("origen") != "ad" && f.get("pass_hash").map(|v| v.is_null()).unwrap_or(true) {
        return None;
    }
    Some(Operador {
        id: f.get("id").and_then(|v| v.as_i64()).unwrap_or(0),
        nombre: format!("{} {}", s("nombre"), s("apellidos")).trim().to_string(),
        login: if s("origen") == "ad" { s("ad_sam") } else { s("login") },
        rol,
        permisos: serde_json::from_str(&s("permisos")).unwrap_or_default(),
    })
}

pub fn operador_por_id(st: &Estado, id: i64) -> R<Option<Operador>> {
    st.con(|c| Ok(db::fila(c, "personas", id)?.and_then(|f| operador_de(&f))))
}

// ---------- argumentos (la interfaz manda camelCase; se acepta también snake_case) ----------

fn camel(k: &str) -> String {
    let mut o = String::new();
    let mut may = false;
    for ch in k.chars() {
        if ch == '_' {
            may = true;
        } else if may {
            o.extend(ch.to_uppercase());
            may = false;
        } else {
            o.push(ch);
        }
    }
    o
}
pub fn opt<T: DeserializeOwned>(a: &Value, k: &str) -> R<Option<T>> {
    let v = a.get(camel(k)).or_else(|| a.get(k)).cloned().unwrap_or(Value::Null);
    if v.is_null() {
        return Ok(None);
    }
    serde_json::from_value(v).map(Some).map_err(|e| Fallo(format!("Parámetro «{k}»: {e}")))
}
pub fn arg<T: DeserializeOwned>(a: &Value, k: &str) -> R<T> {
    opt(a, k)?.ok_or_else(|| Fallo(format!("Falta el parámetro «{k}»")))
}

#[derive(Deserialize)]
pub struct Destino {
    activo_id: i64,
    persona_id: Option<i64>,
    estado: Option<String>,
}

#[derive(Deserialize, serde::Serialize)]
pub struct Hoja {
    pub nombre: String,
    pub cabeceras: Vec<String>,
    pub filas: Vec<Vec<Value>>,
}

/// Ejecuta un comando del inventario.
pub fn despachar(st: &Estado, op: &Operador, cmd: &str, a: &Value) -> R<Value> {
    let k = st.clave;
    match cmd {
        "cargar" => {
            let (tablas, config) = st.con(|c| {
                let mut t = HashMap::new();
                for sp in db::SPECS {
                    if sp.ver.is_empty() || op.puede(sp.ver) {
                        t.insert(sp.tabla.to_string(), db::listar(c, op, sp, &k)?);
                    }
                }
                Ok((t, config_publica(c, op)?))
            })?;
            // quien lleva las SIM ve el contacto de su proveedor aunque no tenga acceso a Finanzas
            let sim_proveedor = if op.puede("sims") {
                st.con(|c| {
                    let id: i64 = db::cfg(c, "sim_proveedor_id").parse().unwrap_or(0);
                    Ok(db::fila(c, "proveedores", id)?.map(|mut f| {
                        f.retain(|k, _| ["id", "nombre", "contacto", "email", "telefono", "web"].contains(&k.as_str()));
                        f
                    }))
                })?
            } else {
                None
            };
            Ok(json!({
                "tablas": tablas, "config": config, "operador": op, "hoy": hoy(), "sim_proveedor": sim_proveedor,
                "listas": db::LISTAS,
                "permisos": PERMISOS.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect::<Vec<_>>(),
                "permisos_admin": PERMISOS_ADMIN,
            }))
        }
        "guardar" => {
            let sp = db::spec(&arg::<String>(a, "tabla")?)?;
            if sp.guardar == "-" {
                return fallo("Esta tabla no se edita así");
            }
            exige(op, sp.guardar)?;
            let datos: Fila = arg(a, "datos")?;
            let nota: Option<String> = opt(a, "nota")?;
            st.con(|c| {
                let tx = c.transaction()?;
                let id = db::guardar(&tx, op, sp, datos, &k, nota.as_deref())?;
                tx.commit()?;
                Ok(json!(id))
            })
        }
        "guardar_varios" => {
            let sp = db::spec(&arg::<String>(a, "tabla")?)?;
            if sp.guardar == "-" {
                return fallo("Esta tabla no se importa");
            }
            exige(op, "importar")?;
            exige(op, sp.guardar)?;
            let filas: Vec<Fila> = arg(a, "filas")?;
            st.con(|c| {
                let tx = c.transaction()?;
                let mut n = 0;
                for (i, f) in filas.into_iter().enumerate() {
                    db::guardar(&tx, op, sp, f, &k, Some("importado de Excel")).map_err(|e| Fallo(format!("Fila {}: {}", i + 2, e.0)))?;
                    n += 1;
                }
                tx.commit()?;
                Ok(json!(n))
            })
        }
        "eliminar" => {
            let sp = db::spec(&arg::<String>(a, "tabla")?)?;
            if sp.eliminar == "-" {
                return fallo("No se puede eliminar así");
            }
            exige(op, sp.eliminar)?;
            let id: i64 = arg(a, "id")?;
            let h = st.con(|c| {
                let tx = c.transaction()?;
                let h = db::eliminar(&tx, op, sp, id)?;
                tx.commit()?;
                Ok(h)
            })?;
            st.borrar_archivos(h);
            Ok(Value::Null)
        }
        "asignar" => {
            exige(op, "asignar")?;
            let destinos: Vec<Destino> = arg(a, "destinos")?;
            let nota: Option<String> = opt(a, "nota")?;
            st.con(|c| {
                let tx = c.transaction()?;
                aplicar_destinos(&tx, op, destinos, &k, nota.as_deref())?;
                tx.commit()?;
                Ok(Value::Null)
            })
        }
        "baja_usuario" => {
            exige(op, "asignar")?;
            exige(op, "personas_crear")?;
            let pid: i64 = arg(a, "persona_id")?;
            let fecha: String = opt(a, "fecha")?.unwrap_or_else(hoy);
            let destinos: Vec<Destino> = opt(a, "destinos")?.unwrap_or_default();
            let nota: Option<String> = opt(a, "nota")?;
            if pid == op.id {
                return fallo("No puedes darte de baja a ti mismo/a");
            }
            st.con(|c| {
                let tx = c.transaction()?;
                aplicar_destinos(&tx, op, destinos, &k, Some(&format!("baja de {}", db::nombre_persona(&tx, pid))))?;
                let quedan: i64 = tx.query_row("SELECT COUNT(*) FROM activos WHERE persona_id=?", [pid], |r| r.get(0))?;
                if quedan > 0 {
                    return fallo(format!("Aún tiene {quedan} equipos asignados: indica qué hacer con todos"));
                }
                tx.execute("UPDATE prestamos SET estado='cancelado' WHERE persona_id=? AND estado='programado'", [pid])?;
                tx.execute("UPDATE personas SET activo=0, fecha_baja=?, modificado=? WHERE id=?", params![fecha, ahora(), pid])?;
                let extra = nota.filter(|n| !n.trim().is_empty()).map(|n| format!(" · {n}")).unwrap_or_default();
                db::log(&tx, &op.nombre, "usuario", pid, None, Some(pid), "Baja", &format!("Baja de usuario con fecha {fecha}{extra}"))?;
                tx.commit()?;
                Ok(Value::Null)
            })
        }
        "reactivar_usuario" => {
            exige(op, "personas_crear")?;
            let pid: i64 = arg(a, "persona_id")?;
            st.con(|c| {
                c.execute("UPDATE personas SET activo=1, fecha_baja=NULL, modificado=? WHERE id=?", params![ahora(), pid])?;
                db::log(c, &op.nombre, "usuario", pid, None, Some(pid), "Alta", "Usuario reactivado")?;
                Ok(Value::Null)
            })
        }
        "historico" => {
            let lim: i64 = opt(a, "limite")?.unwrap_or(500i64).clamp(1, 20000);
            let aid: Option<i64> = opt(a, "activo_id")?;
            let pid: Option<i64> = opt(a, "persona_id")?;
            let ent: Option<String> = opt(a, "entidad")?;
            // historial de una sola línea SIM (sus cambios y sus documentos)
            if let Some(sid) = opt::<i64>(a, "sim_id")? {
                exige(op, "sims")?;
                let v = st.con(|c| db::filas(c, "SELECT * FROM historico WHERE entidad IN ('línea SIM','sim') AND entidad_id=? ORDER BY id DESC LIMIT ?", &[SV::Integer(sid), SV::Integer(lim)]))?;
                return Ok(json!(v));
            }
            if let Some(iid) = opt::<i64>(a, "impresora_id")? {
                exige(op, "impresoras")?;
                let v = st.con(|c| db::filas(c, "SELECT * FROM historico WHERE entidad='impresora' AND entidad_id=? ORDER BY id DESC LIMIT ?", &[SV::Integer(iid), SV::Integer(lim)]))?;
                return Ok(json!(v));
            }
            let v = st.con(|c| match (aid, pid, ent) {
                (Some(x), _, _) => db::filas(c, "SELECT * FROM historico WHERE activo_id=? ORDER BY id DESC LIMIT ?", &[SV::Integer(x), SV::Integer(lim)]),
                (_, Some(x), _) => db::filas(c, "SELECT * FROM historico WHERE persona_id=? ORDER BY id DESC LIMIT ?", &[SV::Integer(x), SV::Integer(lim)]),
                (_, _, Some(e)) => {
                    exige(op, "historico")?;
                    db::filas(c, "SELECT * FROM historico WHERE entidad=? ORDER BY id DESC LIMIT ?", &[SV::Text(e), SV::Integer(lim)])
                }
                _ => {
                    exige(op, "historico")?;
                    db::filas(c, "SELECT * FROM historico ORDER BY id DESC LIMIT ?", &[SV::Integer(lim)])
                }
            })?;
            Ok(json!(v))
        }
        "cambiar_password" => {
            let actual: String = arg(a, "actual")?;
            let nueva: String = arg(a, "nueva")?;
            if nueva.len() < 4 {
                return fallo("La contraseña nueva debe tener al menos 4 caracteres");
            }
            st.con(|c| {
                let (h, origen): (String, String) = c.query_row("SELECT COALESCE(pass_hash,''), COALESCE(origen,'local') FROM personas WHERE id=?", [op.id], |r| Ok((r.get(0)?, r.get(1)?)))?;
                if origen == "ad" {
                    return fallo("Tu cuenta es del Directorio Activo: la contraseña se cambia en Windows");
                }
                if !verificar_password(&actual, &h) {
                    return fallo("La contraseña actual no es correcta");
                }
                c.execute("UPDATE personas SET pass_hash=? WHERE id=?", params![hash_password(&nueva)?, op.id])?;
                Ok(Value::Null)
            })
        }
        "guardar_acceso" => {
            // solo el Súper Admin da, quita o cambia accesos (lo comprueba guardar_acceso)
            guardar_acceso(st, op, a)
        }
        "guardar_config" => {
            exige(op, "ajustes")?;
            let valores: HashMap<String, String> = arg(a, "valores")?;
            // el AD solo se configura en la consola del servidor
            let valores = valores.into_iter().filter(|(k, _)| !k.starts_with("ad_") && !k.starts_with("srv_")).collect();
            guardar_config(st, &op.nombre, valores)?;
            Ok(Value::Null)
        }
        "probar_correo" => {
            exige(op, "ajustes")?;
            let para: String = arg(a, "para")?;
            let m = st.con(|c| config_todo(c))?;
            let s = Smtp::de_config(&m, &k).ok_or_else(|| Fallo("Configura primero el servidor SMTP".into()))?;
            s.enviar(&[para], "Prueba de Inventario", "<p>Si lees esto, los avisos por correo del inventario funcionan. ✔️</p>")?;
            Ok(Value::Null)
        }
        "copia_seguridad" => {
            exige(op, "ajustes")?;
            Ok(json!(B64.encode(copia_bytes(st)?)))
        }
        "guardar_imagen" => {
            if !(op.puede("activos_crear") || op.puede("personas_crear") || op.puede("ajustes")) {
                return fallo("No tienes permiso para cambiar fotos");
            }
            let datos: String = arg(a, "datos")?;
            let nombre: String = opt(a, "nombre")?.unwrap_or_else(|| "foto.jpg".into());
            Ok(json!(st.escribir_archivo(&nombre, &decodificar(&datos)?)?))
        }
        "subir_adjunto" => {
            exige(op, "adjuntar")?;
            let entidad: String = arg(a, "entidad")?;
            let eid: i64 = arg(a, "entidad_id")?;
            let nombre: String = arg(a, "nombre")?;
            let tipo: String = opt(a, "tipo")?.unwrap_or_default();
            if entidad == "impresora" {
                exige(op, "impresoras")?;
            }
            if entidad == "sim" {
                exige(op, "sims")?;
            }
            if !["activo", "persona", "proveedor", "licencia", "prestamo", "gasto", "sim", "impresora"].contains(&entidad.as_str()) {
                return fallo("Destino de adjunto no válido");
            }
            let bytes = decodificar(&arg::<String>(a, "datos")?)?;
            if bytes.len() > 50 * 1024 * 1024 {
                return fallo("El archivo supera los 50 MB");
            }
            let archivo = st.escribir_archivo(&nombre, &bytes)?;
            st.con(|c| {
                c.execute(
                    "INSERT INTO adjuntos(entidad,entidad_id,nombre,archivo,tipo,tamano,fecha,operador) VALUES(?,?,?,?,?,?,?,?)",
                    params![entidad, eid, nombre, archivo, tipo, bytes.len() as i64, ahora(), op.nombre],
                )?;
                let id = c.last_insert_rowid();
                let (x, y) = ap(&entidad, eid);
                db::log(c, &op.nombre, &entidad, eid, x, y, "Adjunto", &format!("Adjuntado «{nombre}» ({tipo})"))?;
                Ok(json!(id))
            })
        }
        // Varios equipos de una compra a la vez: les pone (o quita) la factura y el proveedor de esa factura.
        "ligar_factura" => {
            exige(op, "finanzas")?;
            exige(op, "activos_crear")?;
            let fid: Option<i64> = opt(a, "factura_id")?;
            let activos: Vec<i64> = arg(a, "activos")?;
            st.con(|c| {
                let tx = c.transaction()?;
                let prov: Option<i64> = match fid {
                    Some(f) => Some(
                        tx.query_row("SELECT entidad_id FROM adjuntos WHERE id=? AND entidad='proveedor'", [f], |r| r.get(0))
                            .map_err(|_| Fallo("Esa factura ya no existe en el proveedor".into()))?,
                    ),
                    None => None,
                };
                let mut n = 0;
                for id in activos {
                    let mut m = serde_json::Map::new();
                    m.insert("id".into(), json!(id));
                    m.insert("factura_id".into(), json!(fid));
                    if let Some(p) = prov {
                        m.insert("proveedor_id".into(), json!(p));
                    }
                    db::guardar(&tx, op, db::spec("activos")?, m, &k, None)?;
                    n += 1;
                }
                tx.commit()?;
                Ok(json!(n))
            })
        }
        "ligar_documento" => {
            // garantías, contratos… del proveedor: un documento puede ir con varios equipos
            exige(op, "finanzas")?;
            exige(op, "activos_crear")?;
            let id: i64 = arg(a, "id")?;
            let mut activos: Vec<i64> = arg(a, "activos")?;
            activos.sort_unstable();
            activos.dedup();
            st.con(|c| {
                let tx = c.transaction()?;
                let (nombre, antes): (String, Option<String>) = tx
                    .query_row("SELECT COALESCE(nombre,''), equipos FROM adjuntos WHERE id=? AND entidad='proveedor'", [id], |r| Ok((r.get(0)?, r.get(1)?)))
                    .map_err(|_| Fallo("Ese documento ya no existe en el proveedor".into()))?;
                let antes: Vec<i64> = antes.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
                let existe = |x: i64| tx.query_row("SELECT 1 FROM activos WHERE id=?", [x], |_| Ok(())).is_ok();
                let activos: Vec<i64> = activos.into_iter().filter(|x| existe(*x)).collect();
                let val = if activos.is_empty() { None } else { Some(serde_json::to_string(&activos)?) };
                tx.execute("UPDATE adjuntos SET equipos=? WHERE id=?", params![val, id])?;
                for x in activos.iter().filter(|x| !antes.contains(x)) {
                    db::log(&tx, &op.nombre, "activo", *x, Some(*x), None, "Adjunto", &format!("Ligado al documento del proveedor «{nombre}»"))?;
                }
                for x in antes.iter().filter(|x| !activos.contains(x) && existe(**x)) {
                    db::log(&tx, &op.nombre, "activo", *x, Some(*x), None, "Adjunto", &format!("Quitado del documento del proveedor «{nombre}»"))?;
                }
                tx.commit()?;
                Ok(json!(activos.len()))
            })
        }
        "eliminar_adjunto" => {
            exige(op, "adjuntar")?;
            let id: i64 = arg(a, "id")?;
            let h = st.con(|c| {
                let f = db::fila(c, "adjuntos", id)?.ok_or_else(|| Fallo("El adjunto no existe".into()))?;
                let s = |k: &str| f.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
                if s("entidad") == "sim" {
                    exige(op, "sims")?;
                }
                let eid = f.get("entidad_id").and_then(|v| v.as_i64()).unwrap_or(0);
                c.execute("DELETE FROM adjuntos WHERE id=?", [id])?;
                c.execute("UPDATE activos SET factura_id=NULL WHERE factura_id=?", [id])?;
                let (x, y) = ap(&s("entidad"), eid);
                db::log(c, &op.nombre, &s("entidad"), eid, x, y, "Adjunto", &format!("Quitado el adjunto «{}»", s("nombre")))?;
                let arch = s("archivo");
                Ok(if db::archivo_libre(c, &arch) { vec![arch] } else { vec![] })
            })?;
            st.borrar_archivos(h);
            Ok(Value::Null)
        }
        "adjunto_info" => {
            let id: i64 = arg(a, "id")?;
            st.con(|c| {
                let (archivo, nombre, entidad): (String, String, String) =
                    c.query_row("SELECT archivo, COALESCE(nombre,''), entidad FROM adjuntos WHERE id=?", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
                if entidad == "sim" {
                    exige(op, "sims")?;
                }
                Ok(json!({ "archivo": archivo, "nombre": nombre }))
            })
        }
        "guardar_hoja" => {
            let pid: i64 = arg(a, "persona_id")?;
            let tipo: String = arg(a, "tipo")?;
            // la hoja de un préstamo la puede hacer quien gestiona préstamos; queda también en el propio préstamo
            let prestamo: Option<i64> = opt(a, "prestamo_id")?;
            exige(op, if prestamo.is_some() { "prestamos" } else { "asignar" })?;
            let activos: Vec<i64> = arg(a, "activos")?;
            let html: String = arg(a, "html")?;
            let fecha = hoy();
            // el tipo de documento lo elige quien hace la hoja (Ajustes → Desplegables); si no, el de siempre
            let documento: String = opt::<String>(a, "documento")?.map(|d| d.trim().to_string()).unwrap_or_default();
            let titulo = if !documento.is_empty() { documento.as_str() } else if tipo == "devolucion" { "Hoja de devolución" } else if prestamo.is_some() { "Hoja de préstamo" } else { "Hoja de entrega" };
            let archivo = st.escribir_archivo("hoja.html", html.as_bytes())?;
            st.con(|c| {
                let tx = c.transaction()?;
                let persona = db::nombre_persona(&tx, pid);
                let nombre = format!("{titulo} {fecha} - {persona}.html");
                let ins = |ent: &str, id: i64| -> R<i64> {
                    tx.execute(
                        "INSERT INTO adjuntos(entidad,entidad_id,nombre,archivo,tipo,tamano,fecha,operador) VALUES(?,?,?,?,?,?,?,?)",
                        params![ent, id, nombre, archivo, titulo, html.len() as i64, ahora(), op.nombre],
                    )?;
                    Ok(tx.last_insert_rowid())
                };
                let principal = ins("persona", pid)?;
                if let Some(pr) = prestamo {
                    ins("prestamo", pr)?;
                }
                db::log(&tx, &op.nombre, "usuario", pid, None, Some(pid), "Hoja firmada", &format!("{titulo} firmada ({} equipos)", activos.len()))?;
                for x in &activos {
                    ins("activo", *x)?;
                    db::log(&tx, &op.nombre, "activo", *x, Some(*x), Some(pid), "Hoja firmada", &format!("{titulo} firmada por {persona}"))?;
                }
                tx.commit()?;
                Ok(json!(principal))
            })
        }
        "qr_svg" => {
            let texto: String = arg(a, "texto")?;
            let q = qrcode::QrCode::new(texto.as_bytes())?;
            Ok(json!(q.render::<qrcode::render::svg::Color>().min_dimensions(160, 160).quiet_zone(false).build()))
        }
        "crear_prestamo" => {
            exige(op, "prestamos")?;
            let id = crear_prestamo(st, op, arg(a, "activo_id")?, arg(a, "persona_id")?, arg(a, "desde")?, arg(a, "hasta")?, opt(a, "motivo")?.unwrap_or_default())?;
            let _ = procesar_prestamos(st, false);
            Ok(json!(id))
        }
        "devolver_prestamo" => {
            exige(op, "prestamos")?;
            devolver_prestamo(st, op, arg(a, "id")?, opt(a, "estado_final")?, opt(a, "nota")?)?;
            Ok(Value::Null)
        }
        "ampliar_prestamo" => {
            exige(op, "prestamos")?;
            ampliar_prestamo(st, op, arg(a, "id")?, arg(a, "hasta")?)?;
            Ok(Value::Null)
        }
        "comprobar_impresoras" => {
            exige(op, "impresoras")?;
            Ok(json!(comprobar_impresoras(st)?))
        }
        "procesar_ahora" => {
            let (x, y) = procesar_prestamos(st, true)?;
            Ok(json!([x, y]))
        }
        "exportar_excel" => {
            exige(op, "exportar")?;
            let hojas: Vec<Hoja> = arg(a, "hojas")?;
            let b = excel(&hojas)?;
            st.con(|c| db::log(c, &op.nombre, "datos", 0, None, None, "Exportación", &format!("Excel exportado: {}", hojas.iter().map(|h| format!("{} ({} filas)", h.nombre, h.filas.len())).collect::<Vec<_>>().join(", "))))?;
            Ok(json!(B64.encode(b)))
        }
        _ => fallo(format!("Comando desconocido: {cmd}")),
    }
}

fn ap(entidad: &str, id: i64) -> (Option<i64>, Option<i64>) {
    match entidad {
        "activo" => (Some(id), None),
        "persona" => (None, Some(id)),
        _ => (None, None),
    }
}

pub fn decodificar(b64: &str) -> R<Vec<u8>> {
    let limpio = b64.split_once("base64,").map(|x| x.1).unwrap_or(b64);
    Ok(B64.decode(limpio.trim())?)
}

/// Copia consistente de la base de datos (VACUUM INTO) en memoria.
pub fn copia_bytes(st: &Estado) -> R<Vec<u8>> {
    let tmp = std::env::temp_dir().join(format!("inventario-copia-{}.db", uuid::Uuid::new_v4().simple()));
    st.con(|c| {
        c.execute("VACUUM INTO ?", [tmp.display().to_string()])?;
        Ok(())
    })?;
    let b = std::fs::read(&tmp)?;
    let _ = std::fs::remove_file(&tmp);
    Ok(b)
}

fn aplicar_destinos(c: &Connection, op: &Operador, destinos: Vec<Destino>, k: &[u8; 32], nota: Option<&str>) -> R<()> {
    for d in destinos {
        let mut m = Map::new();
        m.insert("id".into(), json!(d.activo_id));
        m.insert("persona_id".into(), json!(d.persona_id));
        if let Some(e) = d.estado.filter(|e| !e.is_empty()) {
            m.insert("estado".into(), json!(e));
        } else if d.persona_id.is_none() {
            m.insert("estado".into(), json!("Disponible"));
        }
        db::guardar(c, op, db::spec("activos")?, m, k, nota)?;
    }
    Ok(())
}

// ================= acceso y permisos =================

pub fn contar_superadmins(c: &Connection) -> R<i64> {
    Ok(c.query_row("SELECT COUNT(*) FROM personas WHERE rol='superadmin' AND activo=1 AND (origen='ad' OR pass_hash IS NOT NULL)", [], |r| r.get(0))?)
}

/// Da, cambia o quita el acceso de una ficha. Cuentas locales: usuario + contraseña.
/// Cuentas del AD: `manual` = permisos fijados a mano (si no, se calculan con los grupos en cada inicio de sesión).
pub fn guardar_acceso(st: &Estado, op: &Operador, a: &Value) -> R<Value> {
    if op.rol != "superadmin" {
        return fallo("Solo el Súper Admin puede dar, quitar o cambiar accesos y permisos");
    }
    let pid: i64 = arg(a, "persona_id")?;
    let login: Option<String> = opt::<String>(a, "login")?.map(|l| l.trim().to_string()).filter(|l| !l.is_empty());
    let password: Option<String> = opt::<String>(a, "password")?.filter(|p| !p.is_empty());
    let rol: String = opt(a, "rol")?.unwrap_or_else(|| "admin".into());
    let manual: bool = opt(a, "manual")?.unwrap_or(true);
    let permisos: Vec<String> = opt::<Vec<String>>(a, "permisos")?.unwrap_or_default().into_iter().filter(|p| PERMISOS.iter().any(|x| x.0 == p)).collect();
    if !["superadmin", "admin", "personalizado", "sin_acceso"].contains(&rol.as_str()) {
        return fallo("Rol no válido");
    }
    st.con(|c| {
        let tx = c.transaction()?;
        let f = db::fila(&tx, "personas", pid)?.ok_or_else(|| Fallo("La ficha no existe".into()))?;
        let s = |k: &str| f.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
        let es_ad = s("origen") == "ad";
        let nombre = db::nombre_persona(&tx, pid);
        let era_sa = s("rol") == "superadmin";
        let quita = (!es_ad && login.is_none()) || rol == "sin_acceso" || (es_ad && !manual);
        if era_sa && (quita || rol != "superadmin") && contar_superadmins(&tx)? <= 1 {
            return fallo("Debe quedar al menos un Súper Admin");
        }
        if pid == op.id && (quita || rol != s("rol")) {
            return fallo("No puedes cambiar tu propio acceso");
        }
        let rotulo = match rol.as_str() {
            "superadmin" => "Súper Admin",
            "admin" => "Admin",
            "sin_acceso" => "sin acceso",
            _ => "Usuario",
        };
        if es_ad {
            if manual {
                tx.execute("UPDATE personas SET rol=?, permisos=?, permisos_manual=1 WHERE id=?", params![rol, serde_json::to_string(&permisos)?, pid])?;
                db::log(&tx, &op.nombre, "usuario", pid, None, Some(pid), "Permisos", &format!("Cuenta AD «{}» fijada a mano como {rotulo}", s("ad_sam")))?;
            } else {
                // se recalculan con los grupos en el próximo inicio de sesión
                tx.execute("UPDATE personas SET permisos_manual=0 WHERE id=?", [pid])?;
                db::log(&tx, &op.nombre, "usuario", pid, None, Some(pid), "Permisos", &format!("Cuenta AD «{}»: permisos según los grupos del AD", s("ad_sam")))?;
            }
        } else {
            match &login {
                None => {
                    tx.execute("UPDATE personas SET login=NULL, pass_hash=NULL, rol=NULL, permisos=NULL WHERE id=?", [pid])?;
                    db::log(&tx, &op.nombre, "usuario", pid, None, Some(pid), "Permisos", &format!("Acceso a la app retirado a {nombre}"))?;
                }
                Some(l) => {
                    let tiene_pass = f.get("pass_hash").is_some_and(|v| !v.is_null());
                    if !tiene_pass && password.is_none() {
                        return fallo("Pon una contraseña inicial para este acceso");
                    }
                    tx.execute("UPDATE personas SET login=?, rol=?, permisos=?, origen='local' WHERE id=?", params![l, rol, serde_json::to_string(&permisos)?, pid])
                        .map_err(|e| if e.to_string().contains("UNIQUE") { Fallo(format!("El usuario de acceso «{l}» ya lo usa otra ficha")) } else { Fallo(e.to_string()) })?;
                    if let Some(p) = &password {
                        if p.len() < 4 {
                            return fallo("La contraseña debe tener al menos 4 caracteres");
                        }
                        tx.execute("UPDATE personas SET pass_hash=? WHERE id=?", params![hash_password(p)?, pid])?;
                    }
                    db::log(&tx, &op.nombre, "usuario", pid, None, Some(pid), "Permisos", &format!("Acceso local «{l}» como {rotulo} para {nombre}"))?;
                }
            }
        }
        tx.commit()?;
        Ok(Value::Null)
    })
}

/// Crea una ficha nueva con acceso local (consola del servidor y primer arranque).
#[allow(clippy::too_many_arguments)]
pub fn crear_usuario_local(st: &Estado, quien: &str, nombre: &str, apellidos: &str, email: &str, login: &str, password: &str, rol: &str, permisos: &[String]) -> R<i64> {
    if login.trim().is_empty() || password.len() < 4 {
        return fallo("Indica un usuario y una contraseña de al menos 4 caracteres");
    }
    if nombre.trim().is_empty() {
        return fallo("El nombre es obligatorio");
    }
    let h = hash_password(password)?;
    st.con(|c| {
        c.execute(
            "INSERT INTO personas(nombre,apellidos,email,usuario,fecha_alta,activo,login,pass_hash,rol,permisos,origen,creado,modificado) VALUES(?,?,?,?,?,1,?,?,?,?,'local',?,?)",
            params![nombre.trim(), apellidos.trim(), email.trim(), login.trim(), hoy(), login.trim(), h, rol, serde_json::to_string(permisos)?, ahora(), ahora()],
        )
        .map_err(|e| if e.to_string().contains("UNIQUE") { Fallo(format!("El usuario «{login}» ya existe")) } else { Fallo(e.to_string()) })?;
        let id = c.last_insert_rowid();
        db::log(c, quien, "usuario", id, None, Some(id), "Alta", &format!("Alta de usuario local «{}»", login.trim()))?;
        Ok(id)
    })
}

// ================= configuración =================

pub fn config_todo(c: &Connection) -> R<HashMap<String, String>> {
    let mut st = c.prepare("SELECT clave, COALESCE(valor,'') FROM config")?;
    let m = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?.collect::<Result<HashMap<_, _>, _>>()?;
    Ok(m)
}

fn config_publica(c: &Connection, op: &Operador) -> R<HashMap<String, String>> {
    let mut m = config_todo(c)?;
    let tiene = m.get("smtp_pass_enc").is_some_and(|v| !v.is_empty());
    m.retain(|k, _| !k.ends_with("_enc") && !k.starts_with("ad_") && !k.starts_with("srv_"));
    m.insert("smtp_pass_puesta".into(), if tiene { "1" } else { "" }.into());
    if !op.puede("ajustes") {
        m.retain(|k, _| !k.starts_with("smtp_"));
    }
    Ok(m)
}

/// Guarda claves de configuración; las que acaban en `_pass` se cifran (vacías = no cambiar).
pub fn guardar_config(st: &Estado, quien: &str, valores: HashMap<String, String>) -> R<()> {
    let k = st.clave;
    st.con(|c| {
        let tx = c.transaction()?;
        for (clave, v) in valores {
            if clave.ends_with("_enc") || clave.ends_with("_puesta") {
                continue;
            }
            if clave.ends_with("_pass") {
                if !v.is_empty() {
                    tx.execute("INSERT OR REPLACE INTO config(clave,valor) VALUES(?,?)", params![format!("{clave}_enc"), cifrar(&k, &v)?])?;
                }
                continue;
            }
            tx.execute("INSERT OR REPLACE INTO config(clave,valor) VALUES(?,?)", params![clave, v])?;
        }
        db::log(&tx, quien, "ajustes", 0, None, None, "Ajustes", "Ajustes guardados")?;
        tx.commit()?;
        Ok(())
    })
}

pub fn config_secreta(st: &Estado, clave: &str) -> String {
    let v = st.con(|c| Ok(db::cfg(c, &format!("{clave}_enc")))).unwrap_or_default();
    if v.is_empty() {
        String::new()
    } else {
        descifrar(&st.clave, &v)
    }
}

// ================= préstamos =================

fn crear_prestamo(st: &Estado, op: &Operador, activo_id: i64, persona_id: i64, desde: String, hasta: String, motivo: String) -> R<i64> {
    if hasta < desde {
        return fallo("La fecha de devolución es anterior a la de inicio");
    }
    st.con(|c| {
        let tx = c.transaction()?;
        let estado: String = tx.query_row("SELECT COALESCE(estado,'') FROM activos WHERE id=?", [activo_id], |r| r.get(0))?;
        if desde <= hoy() && estado != "Disponible" {
            return fallo(format!("El equipo no está Disponible (está «{estado}»)"));
        }
        let choque: Option<(String, String)> = tx
            .query_row(
                "SELECT desde, hasta FROM prestamos WHERE activo_id=? AND estado IN ('programado','activo') AND NOT (hasta < ? OR desde > ?) LIMIT 1",
                params![activo_id, desde, hasta],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((a, b)) = choque {
            return fallo(format!("Ese equipo ya está prestado o reservado del {a} al {b}"));
        }
        tx.execute(
            "INSERT INTO prestamos(activo_id,persona_id,desde,hasta,motivo,estado,operador,creado) VALUES(?,?,?,?,?,'programado',?,?)",
            params![activo_id, persona_id, desde, hasta, motivo, op.nombre, ahora()],
        )?;
        let id = tx.last_insert_rowid();
        db::log(&tx, &op.nombre, "préstamo", id, Some(activo_id), Some(persona_id), "Préstamo", &format!("Préstamo programado a {} del {desde} al {hasta}: {motivo}", db::nombre_persona(&tx, persona_id)))?;
        tx.commit()?;
        Ok(id)
    })
}

fn devolver_prestamo(st: &Estado, op: &Operador, id: i64, estado_final: Option<String>, nota: Option<String>) -> R<()> {
    let k = st.clave;
    st.con(|c| {
        let tx = c.transaction()?;
        let p = db::fila(&tx, "prestamos", id)?.ok_or_else(|| Fallo("El préstamo no existe".into()))?;
        let est = p.get("estado").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let aid = p.get("activo_id").and_then(|v| v.as_i64()).unwrap_or(0);
        let pid = p.get("persona_id").and_then(|v| v.as_i64());
        if est == "activo" {
            let mut sis = op.clone();
            sis.rol = "superadmin".into();
            let mut m = Map::new();
            m.insert("id".into(), json!(aid));
            m.insert("persona_id".into(), Value::Null);
            m.insert("estado".into(), json!(estado_final.filter(|e| !e.is_empty()).unwrap_or_else(|| "Disponible".into())));
            db::guardar(&tx, &sis, db::spec("activos")?, m, &k, Some("devolución de préstamo"))?;
            tx.execute("UPDATE prestamos SET estado='devuelto', devuelto=?, notas=COALESCE(?,notas) WHERE id=?", params![hoy(), nota, id])?;
            db::log(&tx, &op.nombre, "préstamo", id, Some(aid), pid, "Devolución", "Préstamo devuelto")?;
        } else if est == "programado" {
            tx.execute("UPDATE prestamos SET estado='cancelado', notas=COALESCE(?,notas) WHERE id=?", params![nota, id])?;
            db::log(&tx, &op.nombre, "préstamo", id, Some(aid), pid, "Préstamo", "Préstamo cancelado")?;
        } else {
            return fallo("Este préstamo ya está cerrado");
        }
        tx.commit()?;
        Ok(())
    })
}

fn ampliar_prestamo(st: &Estado, op: &Operador, id: i64, hasta: String) -> R<()> {
    st.con(|c| {
        let p = db::fila(c, "prestamos", id)?.ok_or_else(|| Fallo("El préstamo no existe".into()))?;
        let desde = p.get("desde").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let aid = p.get("activo_id").and_then(|v| v.as_i64()).unwrap_or(0);
        if hasta < desde {
            return fallo("La fecha es anterior al inicio del préstamo");
        }
        let choque: i64 = c.query_row(
            "SELECT COUNT(*) FROM prestamos WHERE activo_id=? AND id<>? AND estado IN ('programado','activo') AND NOT (hasta < ? OR desde > ?)",
            params![aid, id, desde, hasta],
            |r| r.get(0),
        )?;
        if choque > 0 {
            return fallo("Choca con otra reserva del mismo equipo");
        }
        c.execute("UPDATE prestamos SET hasta=?, aviso_ultimo=NULL, aviso_dia=NULL WHERE id=?", params![hasta, id])?;
        db::log(c, &op.nombre, "préstamo", id, Some(aid), p.get("persona_id").and_then(|v| v.as_i64()), "Préstamo", &format!("Devolución aplazada al {hasta}"))?;
        Ok(())
    })
}

/// Activa los préstamos que empiezan hoy y avisa por correo, una vez al día, de los vencidos.
pub fn procesar_prestamos(st: &Estado, propagar_errores: bool) -> R<(usize, usize)> {
    let k = st.clave;
    let hoy = hoy();
    let sistema = Operador::sistema();
    let (activados, avisos, cfg) = st.con(|c| {
        let tx = c.transaction()?;
        let progs = db::filas(&tx, "SELECT * FROM prestamos WHERE estado='programado' AND desde<=?", &[SV::Text(hoy.clone())])?;
        let mut activados = 0;
        for p in progs {
            let id = p["id"].as_i64().unwrap_or(0);
            let aid = p["activo_id"].as_i64().unwrap_or(0);
            let pid = p["persona_id"].as_i64().unwrap_or(0);
            let estado: Option<String> = tx.query_row("SELECT estado FROM activos WHERE id=?", [aid], |r| r.get(0)).optional()?.flatten();
            match estado.as_deref() {
                None => {
                    tx.execute("UPDATE prestamos SET estado='cancelado' WHERE id=?", [id])?;
                }
                Some("Disponible") | Some("Préstamo") => {
                    let mut m = Map::new();
                    m.insert("id".into(), json!(aid));
                    m.insert("persona_id".into(), json!(pid));
                    m.insert("estado".into(), json!("Préstamo"));
                    db::guardar(&tx, &sistema, db::spec("activos")?, m, &k, Some("inicio de préstamo"))?;
                    tx.execute("UPDATE prestamos SET estado='activo' WHERE id=?", [id])?;
                    activados += 1;
                }
                Some(_) => {}
            }
        }
        const SEL: &str = "SELECT p.id, p.desde, p.hasta, p.motivo, a.nombre AS activo, a.serial, a.codigo, TRIM(u.nombre||' '||COALESCE(u.apellidos,'')) AS persona, u.email
             FROM prestamos p JOIN activos a ON a.id=p.activo_id LEFT JOIN personas u ON u.id=p.persona_id";
        let vencidos = db::filas(&tx, &format!("{SEL} WHERE p.estado='activo' AND p.hasta < ?1 AND (p.aviso_ultimo IS NULL OR p.aviso_ultimo < ?1)"), &[SV::Text(hoy.clone())])?;
        // el mismo día de la devolución, un recordatorio (una sola vez)
        let de_hoy = db::filas(&tx, &format!("{SEL} WHERE p.estado='activo' AND p.hasta = ?1 AND p.aviso_dia IS NULL"), &[SV::Text(hoy.clone())])?;
        let cfg = config_todo(&tx)?;
        let mut avisos: Vec<(bool, db::Fila)> = vec![];
        if Smtp::de_config(&cfg, &k).is_some() {
            for v in de_hoy {
                if tx.execute("UPDATE prestamos SET aviso_dia=?1 WHERE id=?2 AND aviso_dia IS NULL", params![hoy, v["id"].as_i64()])? == 1 {
                    avisos.push((true, v));
                }
            }
            for v in vencidos {
                let n = tx.execute("UPDATE prestamos SET aviso_ultimo=?1 WHERE id=?2 AND (aviso_ultimo IS NULL OR aviso_ultimo < ?1)", params![hoy, v["id"].as_i64()])?;
                if n == 1 {
                    avisos.push((false, v));
                }
            }
        }
        tx.commit()?;
        Ok((activados, avisos, cfg))
    })?;
    let mut enviados = 0;
    if let Some(s) = Smtp::de_config(&cfg, &k) {
        let it: Vec<String> = cfg.get("aviso_destino").cloned().unwrap_or_default().split([',', ';']).map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect();
        // 2026-12-24 → 24/12/2026
        let f = |iso: &str| {
            let p: Vec<&str> = iso.split('-').collect();
            if p.len() == 3 { format!("{}/{}/{}", p[2], p[1], p[0]) } else { iso.to_string() }
        };
        for (es_hoy, v) in avisos {
            let g = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
            let mut para = it.clone();
            if cfg.get("avisar_usuario").map(|x| x == "1").unwrap_or(false) && !g("email").is_empty() {
                para.push(g("email"));
            }
            let serie = if g("serial").is_empty() { String::new() } else { format!(" (S/N {})", g("serial")) };
            let asunto = if es_hoy { format!("Hoy se devuelve: {}{serie} — {}", g("activo"), g("persona")) } else { format!("Préstamo vencido: {}{serie} — {}", g("activo"), g("persona")) };
            let (titulo, color, texto, cierre) = if es_hoy {
                ("📅 Hoy toca devolver el equipo prestado", "#6a4ce2", format!("El préstamo del equipo termina <b>hoy, {}</b>.", f(&g("hasta"))), "Por favor, devuélvelo hoy al departamento de IT o contacta con nosotros si necesitas ampliar el préstamo.")
            } else {
                ("⏰ Préstamo sin devolver", "#d03b3b", format!("El equipo que se te prestó debía devolverse el <b>{}</b> y todavía consta como no devuelto.", f(&g("hasta"))), "Por favor, devuélvelo al departamento de IT lo antes posible o contacta con nosotros para ampliar el préstamo.")
            };
            let html = format!(
                "<div style='font-family:Segoe UI,Arial;font-size:14px'><h2 style='color:{color}'>{titulo}</h2>\
                 <p>Hola {persona},</p><p>{texto}</p>\
                 <table style='border-collapse:collapse'>\
                 <tr><td style='padding:4px 12px 4px 0;color:#666'>Equipo</td><td><b>{activo}</b> {codigo}</td></tr>\
                 <tr><td style='padding:4px 12px 4px 0;color:#666'>Nº de serie</td><td>{serial}</td></tr>\
                 <tr><td style='padding:4px 12px 4px 0;color:#666'>Prestado desde</td><td>{desde}</td></tr>\
                 <tr><td style='padding:4px 12px 4px 0;color:#666'>Motivo</td><td>{motivo}</td></tr></table>\
                 <p>{cierre}</p>\
                 <p style='color:#888'>— Inventario</p></div>",
                persona = esc(&g("persona")),
                activo = esc(&g("activo")),
                codigo = esc(&g("codigo")),
                serial = esc(&g("serial")),
                desde = esc(&f(&g("desde"))),
                motivo = esc(&g("motivo")),
            );
            match s.enviar(&para, &asunto, &html) {
                Ok(_) => enviados += 1,
                Err(e) => {
                    if propagar_errores {
                        return Err(e);
                    }
                }
            }
        }
    }
    Ok((activados, enviados))
}

pub fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

// ================= Excel =================

pub fn excel(hojas: &[Hoja]) -> R<Vec<u8>> {
    use rust_xlsxwriter::{Color, Format, FormatBorder, Workbook};
    let mut wb = Workbook::new();
    let cab = Format::new().set_bold().set_font_color(Color::White).set_background_color(Color::RGB(0x2F5BD3)).set_border_bottom(FormatBorder::Thin);
    let num = Format::new().set_num_format("#,##0.00");
    let mut usados = vec![];
    for h in hojas {
        let ws = wb.add_worksheet();
        let mut nom: String = h.nombre.chars().filter(|c| !r#"[]:*?/\"#.contains(*c)).take(31).collect();
        if nom.is_empty() || usados.contains(&nom) {
            nom = format!("Hoja{}", usados.len() + 1);
        }
        usados.push(nom.clone());
        ws.set_name(&nom)?;
        for (i, c) in h.cabeceras.iter().enumerate() {
            ws.write_string_with_format(0, i as u16, c, &cab)?;
        }
        for (r, fila) in h.filas.iter().enumerate() {
            for (i, v) in fila.iter().enumerate() {
                let (r, i) = (r as u32 + 1, i as u16);
                match v {
                    Value::Null => {}
                    Value::Number(n) => {
                        let f = n.as_f64().unwrap_or(0.0);
                        if f.fract() != 0.0 {
                            ws.write_number_with_format(r, i, f, &num)?;
                        } else {
                            ws.write_number(r, i, f)?;
                        }
                    }
                    Value::Bool(b) => {
                        ws.write_string(r, i, if *b { "Sí" } else { "No" })?;
                    }
                    Value::String(s) => {
                        ws.write_string(r, i, s)?;
                    }
                    x => {
                        ws.write_string(r, i, x.to_string())?;
                    }
                }
            }
        }
        if !h.cabeceras.is_empty() {
            ws.set_freeze_panes(1, 0)?;
            ws.autofilter(0, 0, h.filas.len() as u32, h.cabeceras.len() as u16 - 1)?;
        }
        ws.autofit();
    }
    Ok(wb.save_to_buffer()?)
}

// ================= impresoras =================

/// «http://192.168.1.50:8080/» → ("192.168.1.50", Some(8080)).
fn host_de(ip: &str) -> Option<(String, Option<u16>)> {
    let s = ip.trim();
    let s = s.split_once("://").map(|x| x.1).unwrap_or(s);
    let s = s.split(['/', '?', '#']).next().unwrap_or("").trim();
    if s.is_empty() {
        return None;
    }
    match s.rsplit_once(':') {
        Some((h, p)) if !h.contains(':') => Some((h.to_string(), p.parse().ok())),
        _ => Some((s.to_string(), None)),
    }
}

/// ¿Contesta en la red? Se prueba por los puertos de impresión y de su página de configuración
/// (no hace falta ser administrador, como con el ping).
fn responde(host: &str, puerto: Option<u16>) -> bool {
    use std::net::{TcpStream, ToSocketAddrs};
    use std::time::Duration;
    let mut puertos: Vec<u16> = puerto.into_iter().collect();
    puertos.extend([9100, 80, 443, 631, 515]);
    puertos.dedup();
    puertos.iter().any(|p| {
        format!("{host}:{p}")
            .to_socket_addrs()
            .ok()
            .and_then(|mut a| a.next())
            .is_some_and(|a| TcpStream::connect_timeout(&a, Duration::from_millis(1200)).is_ok())
    })
}

/// Comprueba a la vez qué impresoras (no dadas de baja) responden y lo apunta. Devuelve cuántas responden.
pub fn comprobar_impresoras(st: &Estado) -> R<usize> {
    let lista: Vec<(i64, String)> = st.con(|c| {
        Ok(c.prepare("SELECT id, ip FROM impresoras WHERE COALESCE(ip,'')<>'' AND COALESCE(estado,'')<>'Baja'")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?)
    })?;
    // sin la base de datos bloqueada: cada impresora en su hilo
    let hilos: Vec<_> = lista
        .into_iter()
        .map(|(id, ip)| std::thread::spawn(move || (id, host_de(&ip).is_some_and(|(h, p)| responde(&h, p)))))
        .collect();
    let res: Vec<(i64, bool)> = hilos.into_iter().filter_map(|h| h.join().ok()).collect();
    let ahora = ahora();
    st.con(|c| {
        let tx = c.transaction()?;
        for (id, ok) in &res {
            tx.execute(
                "UPDATE impresoras SET red_ok=?, red_comprobado=?, red_visto=CASE WHEN ? THEN ? ELSE red_visto END WHERE id=?",
                params![*ok as i64, ahora, *ok, ahora, id],
            )?;
        }
        tx.commit()?;
        Ok(res.iter().filter(|x| x.1).count())
    })
}

#[cfg(test)]
mod pruebas_impresoras {
    use super::*;
    #[test]
    fn direccion_de_la_impresora() {
        assert_eq!(host_de(" 192.168.1.50 "), Some(("192.168.1.50".into(), None)));
        assert_eq!(host_de("http://192.168.1.50:8080/conf"), Some(("192.168.1.50".into(), Some(8080))));
        assert_eq!(host_de("https://impresora1/"), Some(("impresora1".into(), None)));
        assert_eq!(host_de(""), None);
    }
    #[test]
    fn responde_si_hay_algo_escuchando() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let p = l.local_addr().unwrap().port();
        assert!(responde("127.0.0.1", Some(p)));
        assert!(!responde("nombre-que-no-existe.invalid", None));
    }
}
