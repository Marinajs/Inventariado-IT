//! Base de datos SQLite del servidor y CRUD genérico con histórico.
use crate::comun::*;
use rusqlite::{params, params_from_iter, types::Value as SV, types::ValueRef, Connection, OptionalExtension};
use serde_json::{json, Map, Value};
use std::path::Path;
use std::time::Duration;

pub type Fila = Map<String, Value>;

const ESQUEMA: &str = r#"
CREATE TABLE IF NOT EXISTS config(clave TEXT PRIMARY KEY, valor TEXT);
CREATE TABLE IF NOT EXISTS categorias(id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, icono TEXT, color TEXT, orden INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS personas(
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, apellidos TEXT, foto TEXT, usuario TEXT, email TEXT, telefono TEXT,
  departamento TEXT, cargo TEXT, ubicacion TEXT, fecha_alta TEXT, fecha_baja TEXT, activo INTEGER DEFAULT 1,
  notas TEXT, extras TEXT, login TEXT, pass_hash TEXT, rol TEXT, permisos TEXT, creado TEXT, modificado TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS personas_login ON personas(login COLLATE NOCASE) WHERE login IS NOT NULL;
CREATE TABLE IF NOT EXISTS proveedores(
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, cif TEXT, contacto TEXT, email TEXT, telefono TEXT, web TEXT,
  notas TEXT, creado TEXT, modificado TEXT);
CREATE TABLE IF NOT EXISTS activos(
  id INTEGER PRIMARY KEY, codigo TEXT, nombre TEXT NOT NULL, categoria_id INTEGER, marca TEXT, modelo TEXT,
  serial TEXT, foto TEXT, fecha_alta TEXT, estado TEXT DEFAULT 'Disponible', ticket TEXT, proveedor_id INTEGER,
  fecha_compra TEXT, precio REAL, garantia_hasta TEXT, ubicacion TEXT, notas TEXT, persona_id INTEGER,
  extras TEXT, creado TEXT, modificado TEXT);
CREATE INDEX IF NOT EXISTS activos_persona ON activos(persona_id);
CREATE TABLE IF NOT EXISTS prestamos(
  id INTEGER PRIMARY KEY, activo_id INTEGER NOT NULL, persona_id INTEGER NOT NULL, desde TEXT NOT NULL,
  hasta TEXT NOT NULL, motivo TEXT, estado TEXT DEFAULT 'programado', devuelto TEXT, aviso_ultimo TEXT,
  notas TEXT, operador TEXT, creado TEXT);
CREATE TABLE IF NOT EXISTS licencias(
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, proveedor_id INTEGER, coste REAL, periodo TEXT DEFAULT 'mes',
  url TEXT, usuario TEXT, password_enc TEXT, puestos INTEGER, renovacion TEXT, activa INTEGER DEFAULT 1,
  notas TEXT, creado TEXT, modificado TEXT);
CREATE TABLE IF NOT EXISTS presupuestos(id INTEGER PRIMARY KEY, anio INTEGER NOT NULL, partida TEXT NOT NULL, importe REAL, notas TEXT);
CREATE TABLE IF NOT EXISTS gastos(
  id INTEGER PRIMARY KEY, fecha TEXT, concepto TEXT NOT NULL, proveedor_id INTEGER, importe REAL, partida TEXT,
  factura TEXT, notas TEXT);
CREATE TABLE IF NOT EXISTS adjuntos(
  id INTEGER PRIMARY KEY, entidad TEXT NOT NULL, entidad_id INTEGER NOT NULL, nombre TEXT, archivo TEXT NOT NULL,
  tipo TEXT, tamano INTEGER, fecha TEXT, operador TEXT);
CREATE INDEX IF NOT EXISTS adjuntos_ent ON adjuntos(entidad, entidad_id);
CREATE TABLE IF NOT EXISTS historico(
  id INTEGER PRIMARY KEY, fecha TEXT, operador TEXT, entidad TEXT, entidad_id INTEGER, activo_id INTEGER,
  persona_id INTEGER, accion TEXT, detalle TEXT);
CREATE INDEX IF NOT EXISTS hist_activo ON historico(activo_id);
CREATE INDEX IF NOT EXISTS hist_persona ON historico(persona_id);
"#;

const CATEGORIAS: &[(&str, &str, &str)] = &[
    ("PC Torre", "🖥️", "#257de0"),
    ("PC Portátil", "💻", "#6a4ce2"),
    ("Monitor", "📺", "#00b894"),
    ("Teclado", "⌨️", "#f2a600"),
    ("Ratón", "🖱️", "#f47230"),
    ("Auriculares", "🎧", "#ee7fac"),
    ("Móvil", "📱", "#008a17"),
    ("Tablet", "📲", "#ec4647"),
    ("Impresora", "🖨️", "#2370cd"),
    ("Docking / Cargador", "🔌", "#9887ef"),
    ("Red / Servidor", "🗄️", "#0f4a96"),
    ("Otro", "📦", "#888888"),
];

/// Columnas añadidas después de la 1.0 (cuentas del Directorio Activo).
fn migrar(c: &Connection) -> R<()> {
    let cols: Vec<String> = c.prepare("PRAGMA table_info(personas)")?.query_map([], |r| r.get::<_, String>(1))?.collect::<Result<_, _>>()?;
    for (col, tipo) in [("origen", "TEXT DEFAULT 'local'"), ("ad_sam", "TEXT"), ("ad_guid", "TEXT"), ("ad_dn", "TEXT"), ("permisos_manual", "INTEGER DEFAULT 0"), ("ultimo_acceso", "TEXT"), ("ad_baja", "INTEGER DEFAULT 0")] {
        if !cols.iter().any(|x| x == col) {
            c.execute_batch(&format!("ALTER TABLE personas ADD COLUMN {col} {tipo}"))?;
        }
    }
    c.execute_batch("CREATE INDEX IF NOT EXISTS personas_adsam ON personas(ad_sam COLLATE NOCASE); CREATE INDEX IF NOT EXISTS personas_adguid ON personas(ad_guid);")?;
    Ok(())
}

pub fn abrir(dir: &Path) -> R<Connection> {
    std::fs::create_dir_all(dir.join("adjuntos"))?;
    let c = Connection::open(dir.join("inventario.db"))?;
    c.busy_timeout(Duration::from_secs(20))?;
    // la base de datos la abre solo el servidor, en su disco local
    c.pragma_update(None, "journal_mode", "WAL")?;
    c.pragma_update(None, "synchronous", "NORMAL")?;
    c.execute_batch(ESQUEMA)?;
    migrar(&c)?;
    let n: i64 = c.query_row("SELECT COUNT(*) FROM categorias", [], |r| r.get(0))?;
    if n == 0 {
        for (i, (nom, ic, col)) in CATEGORIAS.iter().enumerate() {
            c.execute("INSERT INTO categorias(nombre,icono,color,orden) VALUES(?,?,?,?)", params![nom, ic, col, i as i64])?;
        }
    }
    let defs = [
        ("prefijo_codigo", "INV-"),
        ("empresa_nombre", "Mi empresa"),
        ("smtp_puerto", "587"),
        ("smtp_seguridad", "starttls"),
        ("avisar_usuario", "1"),
        (
            "condiciones_entrega",
            "El/la usuario/a recibe el material descrito en perfecto estado de funcionamiento y se compromete a hacer un uso adecuado del mismo, conforme a la política de uso de equipos de la empresa, y a devolverlo cuando le sea requerido o al finalizar su relación laboral.",
        ),
    ];
    for (k, v) in defs {
        c.execute("INSERT OR IGNORE INTO config(clave,valor) VALUES(?,?)", params![k, v])?;
    }
    Ok(c)
}

// ---------- conversión JSON <-> SQLite ----------

pub fn a_sql(v: Option<&Value>) -> SV {
    match v {
        None | Some(Value::Null) => SV::Null,
        Some(Value::Bool(b)) => SV::Integer(*b as i64),
        Some(Value::Number(n)) => n.as_i64().map(SV::Integer).unwrap_or_else(|| SV::Real(n.as_f64().unwrap_or(0.0))),
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() {
                SV::Null
            } else {
                SV::Text(t.to_string())
            }
        }
        Some(x) => SV::Text(x.to_string()),
    }
}

/// Forma textual para comparar valores viejos y nuevos (null == "").
fn norm(v: Option<&Value>) -> String {
    match a_sql(v) {
        SV::Null => String::new(),
        SV::Integer(i) => i.to_string(),
        SV::Real(f) => {
            if f.fract() == 0.0 {
                (f as i64).to_string()
            } else {
                f.to_string()
            }
        }
        SV::Text(t) => t,
        SV::Blob(_) => String::new(),
    }
}

pub fn filas(c: &Connection, sql: &str, p: &[SV]) -> R<Vec<Fila>> {
    let mut st = c.prepare(sql)?;
    let nombres: Vec<String> = st.column_names().iter().map(|s| s.to_string()).collect();
    let mut rs = st.query(params_from_iter(p.iter()))?;
    let mut out = vec![];
    while let Some(r) = rs.next()? {
        let mut m = Map::new();
        for (i, n) in nombres.iter().enumerate() {
            let v = match r.get_ref(i)? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(x) => json!(x),
                ValueRef::Real(f) => json!(f),
                ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
                ValueRef::Blob(_) => Value::Null,
            };
            m.insert(n.clone(), v);
        }
        out.push(m);
    }
    Ok(out)
}

pub fn fila(c: &Connection, tabla: &str, id: i64) -> R<Option<Fila>> {
    Ok(filas(c, &format!("SELECT * FROM {tabla} WHERE id=?"), &[SV::Integer(id)])?.into_iter().next())
}

pub fn cfg(c: &Connection, k: &str) -> String {
    c.query_row("SELECT valor FROM config WHERE clave=?", [k], |r| r.get::<_, Option<String>>(0))
        .optional()
        .ok()
        .flatten()
        .flatten()
        .unwrap_or_default()
}

pub fn nombre_persona(c: &Connection, id: i64) -> String {
    c.query_row("SELECT TRIM(nombre || ' ' || COALESCE(apellidos,'')) FROM personas WHERE id=?", [id], |r| r.get(0))
        .unwrap_or_else(|_| format!("usuario #{id}"))
}

#[allow(dead_code)]
pub fn nombre_activo(c: &Connection, id: i64) -> String {
    c.query_row(
        "SELECT nombre || CASE WHEN serial IS NOT NULL THEN ' (S/N ' || serial || ')' ELSE '' END FROM activos WHERE id=?",
        [id],
        |r| r.get(0),
    )
    .unwrap_or_else(|_| format!("activo #{id}"))
}

#[allow(clippy::too_many_arguments)]
pub fn log(
    c: &Connection,
    op: &str,
    entidad: &str,
    entidad_id: i64,
    activo_id: Option<i64>,
    persona_id: Option<i64>,
    accion: &str,
    detalle: &str,
) -> R<()> {
    c.execute(
        "INSERT INTO historico(fecha,operador,entidad,entidad_id,activo_id,persona_id,accion,detalle) VALUES(?,?,?,?,?,?,?,?)",
        params![ahora(), op, entidad, entidad_id, activo_id, persona_id, accion, detalle],
    )?;
    Ok(())
}

// ---------- especificación de tablas editables ----------

pub struct Spec {
    pub tabla: &'static str,
    pub cols: &'static [&'static str],
    pub ver: &'static str,
    pub guardar: &'static str,
    pub eliminar: &'static str,
    pub entidad: &'static str,
    pub tiempos: bool,
}

pub const SPECS: &[Spec] = &[
    Spec { tabla: "categorias", cols: &["nombre", "icono", "color", "orden"], ver: "", guardar: "ajustes", eliminar: "ajustes", entidad: "categoría", tiempos: false },
    Spec {
        tabla: "activos",
        cols: &["codigo", "nombre", "categoria_id", "marca", "modelo", "serial", "foto", "fecha_alta", "estado", "ticket", "proveedor_id", "fecha_compra", "precio", "garantia_hasta", "ubicacion", "notas", "persona_id", "extras"],
        ver: "",
        guardar: "activos_crear",
        eliminar: "activos_eliminar",
        entidad: "activo",
        tiempos: true,
    },
    Spec {
        tabla: "personas",
        cols: &["nombre", "apellidos", "foto", "usuario", "email", "telefono", "departamento", "cargo", "ubicacion", "fecha_alta", "fecha_baja", "activo", "notas", "extras"],
        ver: "",
        guardar: "personas_crear",
        eliminar: "personas_eliminar",
        entidad: "usuario",
        tiempos: true,
    },
    Spec { tabla: "proveedores", cols: &["nombre", "cif", "contacto", "email", "telefono", "web", "notas"], ver: "finanzas", guardar: "finanzas", eliminar: "finanzas", entidad: "proveedor", tiempos: true },
    Spec {
        tabla: "licencias",
        cols: &["nombre", "proveedor_id", "coste", "periodo", "url", "usuario", "password_enc", "puestos", "renovacion", "activa", "notas"],
        ver: "licencias",
        guardar: "licencias",
        eliminar: "licencias",
        entidad: "licencia",
        tiempos: true,
    },
    Spec { tabla: "presupuestos", cols: &["anio", "partida", "importe", "notas"], ver: "finanzas", guardar: "finanzas", eliminar: "finanzas", entidad: "presupuesto", tiempos: false },
    Spec { tabla: "gastos", cols: &["fecha", "concepto", "proveedor_id", "importe", "partida", "factura", "notas"], ver: "finanzas", guardar: "finanzas", eliminar: "finanzas", entidad: "gasto", tiempos: false },
    Spec { tabla: "prestamos", cols: &[], ver: "prestamos", guardar: "-", eliminar: "prestamos", entidad: "préstamo", tiempos: false },
    Spec { tabla: "adjuntos", cols: &[], ver: "", guardar: "-", eliminar: "-", entidad: "adjunto", tiempos: false },
];

pub fn spec(t: &str) -> R<&'static Spec> {
    SPECS.iter().find(|s| s.tabla == t).ok_or_else(|| Fallo(format!("Tabla desconocida: {t}")))
}

fn etiqueta(sp: &Spec, f: &Fila) -> String {
    let n = f.get("nombre").or_else(|| f.get("concepto")).or_else(|| f.get("partida")).map(|v| norm(Some(v))).unwrap_or_default();
    if sp.tabla == "personas" {
        format!("{} {}", n, norm(f.get("apellidos"))).trim().to_string()
    } else {
        n
    }
}

/// Lista una tabla tal y como la ve el operador (sin hashes; contraseñas descifradas solo con permiso).
pub fn listar(c: &Connection, op: &Operador, sp: &Spec, k: &[u8; 32]) -> R<Vec<Fila>> {
    let orden = match sp.tabla {
        "categorias" => "orden, nombre",
        "prestamos" => "desde DESC",
        _ => "id",
    };
    let mut v = filas(c, &format!("SELECT * FROM {} ORDER BY {orden}", sp.tabla), &[])?;
    for f in v.iter_mut() {
        match sp.tabla {
            "personas" => {
                f.remove("pass_hash");
                if !op.puede("ajustes") {
                    f.remove("permisos");
                }
            }
            "activos" if !op.puede("finanzas") => {
                f.remove("precio");
                f.remove("proveedor_id");
                f.remove("fecha_compra");
            }
            "licencias" => {
                let p = f.remove("password_enc").and_then(|x| x.as_str().map(String::from)).unwrap_or_default();
                f.insert("password".into(), Value::String(if p.is_empty() { String::new() } else { descifrar(k, &p) }));
            }
            _ => {}
        }
    }
    Ok(v)
}

/// Inserta o actualiza una fila (dentro de una transacción ya abierta) y deja rastro en el histórico.
pub fn guardar(c: &Connection, op: &Operador, sp: &Spec, mut d: Fila, k: &[u8; 32], nota: Option<&str>) -> R<i64> {
    let id = d.get("id").and_then(|v| v.as_i64());
    let viejo = match id {
        Some(id) => Some(fila(c, sp.tabla, id)?.ok_or_else(|| Fallo("El registro ya no existe (¿lo ha borrado otra persona?)".into()))?),
        None => None,
    };
    let antes = |k: &str| viejo.as_ref().map(|v| norm(v.get(k))).unwrap_or_default();

    if sp.tabla == "activos" {
        if !op.puede("finanzas") {
            for k in ["precio", "proveedor_id", "fecha_compra"] {
                d.remove(k);
            }
        }
        let persona_nueva = d.contains_key("persona_id").then(|| norm(d.get("persona_id")));
        if let Some(p) = &persona_nueva {
            if *p != antes("persona_id") && !op.puede("asignar") {
                return fallo("No tienes permiso para asignar equipos a usuarios");
            }
        }
        let persona_final = persona_nueva.clone().unwrap_or_else(|| antes("persona_id"));
        let estado_final = if d.contains_key("estado") { norm(d.get("estado")) } else { antes("estado") };
        if persona_nueva.as_deref().is_some_and(|p| *p != antes("persona_id")) {
            if !persona_final.is_empty() && (estado_final.is_empty() || estado_final == "Disponible") {
                d.insert("estado".into(), json!("En uso"));
            }
            if persona_final.is_empty() && (estado_final == "En uso" || estado_final == "Préstamo") {
                d.insert("estado".into(), json!("Disponible"));
            }
        }
        if viejo.is_none() && norm(d.get("estado")).is_empty() {
            d.insert("estado".into(), json!(if persona_final.is_empty() { "Disponible" } else { "En uso" }));
        }
        if viejo.is_none() && norm(d.get("fecha_alta")).is_empty() {
            d.insert("fecha_alta".into(), json!(hoy()));
        }
    }
    if sp.tabla == "personas" && viejo.is_none() {
        if norm(d.get("fecha_alta")).is_empty() {
            d.insert("fecha_alta".into(), json!(hoy()));
        }
        d.entry("activo").or_insert(json!(1));
    }
    if sp.tabla == "licencias" {
        if let Some(p) = d.remove("password") {
            let s = p.as_str().unwrap_or("").to_string();
            d.insert("password_enc".into(), if s.is_empty() { Value::Null } else { json!(cifrar(k, &s)?) });
        } else {
            d.remove("password_enc");
        }
    }

    let cols: Vec<&str> = sp.cols.iter().copied().filter(|c| d.contains_key(*c)).collect();
    if viejo.is_none() && sp.cols.contains(&"nombre") && norm(d.get("nombre")).is_empty() {
        return fallo("El nombre es obligatorio");
    }
    let mut vals: Vec<SV> = cols.iter().map(|c| a_sql(d.get(*c))).collect();
    let mut nombres: Vec<String> = cols.iter().map(|c| c.to_string()).collect();
    if sp.tiempos {
        nombres.push("modificado".into());
        vals.push(SV::Text(ahora()));
    }
    let nuevo_id = match id {
        Some(id) => {
            if !nombres.is_empty() {
                let set = nombres.iter().map(|n| format!("{n}=?")).collect::<Vec<_>>().join(",");
                vals.push(SV::Integer(id));
                c.execute(&format!("UPDATE {} SET {set} WHERE id=?", sp.tabla), params_from_iter(vals.iter()))?;
            }
            id
        }
        None => {
            if sp.tiempos {
                nombres.push("creado".into());
                vals.push(SV::Text(ahora()));
            }
            let q = vec!["?"; nombres.len()].join(",");
            c.execute(&format!("INSERT INTO {} ({}) VALUES ({q})", sp.tabla, nombres.join(",")), params_from_iter(vals.iter()))?;
            c.last_insert_rowid()
        }
    };

    // código interno automático
    if sp.tabla == "activos" && viejo.is_none() && norm(d.get("codigo")).is_empty() {
        let pre = cfg(c, "prefijo_codigo");
        c.execute("UPDATE activos SET codigo=? || printf('%04d', id) WHERE id=?", params![pre, nuevo_id])?;
    }

    // ---- histórico ----
    let ahora_f = fila(c, sp.tabla, nuevo_id)?.unwrap_or_default();
    let nom = etiqueta(sp, &ahora_f);
    let (act, per) = match sp.tabla {
        "activos" => (Some(nuevo_id), None),
        "personas" => (None, Some(nuevo_id)),
        _ => (None, None),
    };
    let sufijo = nota.filter(|n| !n.trim().is_empty()).map(|n| format!(" · {n}")).unwrap_or_default();
    match &viejo {
        None => {
            log(c, &op.nombre, sp.entidad, nuevo_id, act, per, "Alta", &format!("Alta de {} «{nom}»", sp.entidad))?;
            if sp.tabla == "activos" {
                if let Some(p) = ahora_f.get("persona_id").and_then(|v| v.as_i64()) {
                    log(c, &op.nombre, "activo", nuevo_id, act, Some(p), "Asignación", &format!("Asignado a {}{sufijo}", nombre_persona(c, p)))?;
                }
            }
        }
        Some(v) => {
            let mut cambios = vec![];
            for col in &cols {
                if *col == "password_enc" {
                    if norm(v.get(*col)) != norm(ahora_f.get(*col)) {
                        cambios.push("contraseña".to_string());
                    }
                    continue;
                }
                if norm(v.get(*col)) != norm(ahora_f.get(*col)) && !["persona_id", "estado"].contains(col) {
                    cambios.push(col.replace('_', " "));
                }
            }
            if sp.tabla == "activos" {
                let pv = v.get("persona_id").and_then(|x| x.as_i64());
                let pn = ahora_f.get("persona_id").and_then(|x| x.as_i64());
                if pv != pn {
                    if let Some(p) = pv {
                        log(c, &op.nombre, "activo", nuevo_id, act, Some(p), "Desasignación", &format!("Desasignado de {}{sufijo}", nombre_persona(c, p)))?;
                    }
                    if let Some(p) = pn {
                        log(c, &op.nombre, "activo", nuevo_id, act, Some(p), "Asignación", &format!("Asignado a {}{sufijo}", nombre_persona(c, p)))?;
                    }
                }
                let (ev, en) = (norm(v.get("estado")), norm(ahora_f.get("estado")));
                if ev != en {
                    log(c, &op.nombre, "activo", nuevo_id, act, pn, "Estado", &format!("Estado: {ev} → {en}{sufijo}"))?;
                }
            }
            if !cambios.is_empty() {
                log(c, &op.nombre, sp.entidad, nuevo_id, act, per, "Modificación", &format!("Modificado: {}", cambios.join(", ")))?;
            }
        }
    }
    Ok(nuevo_id)
}

/// Borra una fila; devuelve los archivos adjuntos que han quedado huérfanos.
pub fn eliminar(c: &Connection, op: &Operador, sp: &Spec, id: i64) -> R<Vec<String>> {
    let f = fila(c, sp.tabla, id)?.ok_or_else(|| Fallo("El registro ya no existe".into()))?;
    let nom = etiqueta(sp, &f);
    let mut ent_adj = None;
    match sp.tabla {
        "activos" => {
            c.execute("DELETE FROM prestamos WHERE activo_id=?", [id])?;
            ent_adj = Some("activo");
        }
        "personas" => {
            if id == op.id {
                return fallo("No puedes eliminar tu propia ficha");
            }
            if norm(f.get("rol")) == "superadmin" {
                let n: i64 = c.query_row("SELECT COUNT(*) FROM personas WHERE rol='superadmin' AND login IS NOT NULL AND activo=1", [], |r| r.get(0))?;
                if n <= 1 {
                    return fallo("Es el último Súper Admin: no se puede eliminar");
                }
            }
            let ids: Vec<i64> = c.prepare("SELECT id FROM activos WHERE persona_id=?")?.query_map([id], |r| r.get(0))?.collect::<Result<_, _>>()?;
            let mut o2 = op.clone();
            o2.rol = "superadmin".into(); // liberar sus equipos forma parte del borrado
            for a in ids {
                let mut m = Map::new();
                m.insert("id".into(), json!(a));
                m.insert("persona_id".into(), Value::Null);
                guardar(c, &o2, spec("activos")?, m, &[0; 32], Some("usuario eliminado"))?;
            }
            c.execute("DELETE FROM prestamos WHERE persona_id=? AND estado='programado'", [id])?;
            ent_adj = Some("persona");
        }
        "proveedores" => {
            c.execute("UPDATE activos SET proveedor_id=NULL WHERE proveedor_id=?", [id])?;
            c.execute("UPDATE licencias SET proveedor_id=NULL WHERE proveedor_id=?", [id])?;
            c.execute("UPDATE gastos SET proveedor_id=NULL WHERE proveedor_id=?", [id])?;
        }
        "categorias" => {
            let n: i64 = c.query_row("SELECT COUNT(*) FROM activos WHERE categoria_id=?", [id], |r| r.get(0))?;
            if n > 0 {
                return fallo(format!("Hay {n} activos en esta categoría: cámbialos de categoría antes de borrarla"));
            }
        }
        "prestamos" => {
            if norm(f.get("estado")) == "activo" {
                return fallo("El préstamo está en curso: márcalo como devuelto antes de borrarlo");
            }
        }
        _ => {}
    }
    let mut huerfanos = vec![];
    if let Some(e) = ent_adj {
        let arch: Vec<String> = c.prepare("SELECT archivo FROM adjuntos WHERE entidad=? AND entidad_id=?")?.query_map(params![e, id], |r| r.get(0))?.collect::<Result<_, _>>()?;
        c.execute("DELETE FROM adjuntos WHERE entidad=? AND entidad_id=?", params![e, id])?;
        huerfanos = arch;
    }
    if let Some(foto) = f.get("foto").and_then(|v| v.as_str()) {
        huerfanos.push(foto.to_string());
    }
    c.execute(&format!("DELETE FROM {} WHERE id=?", sp.tabla), [id])?;
    let (act, per) = match sp.tabla {
        "activos" => (Some(id), None),
        "personas" => (None, Some(id)),
        _ => (None, None),
    };
    log(c, &op.nombre, sp.entidad, id, act, per, "Eliminación", &format!("Eliminado {} «{nom}»", sp.entidad))?;
    Ok(huerfanos.into_iter().filter(|a| archivo_libre(c, a)).collect())
}

/// ¿Ya no usa nadie este archivo de la carpeta de adjuntos?
pub fn archivo_libre(c: &Connection, a: &str) -> bool {
    let n: i64 = c
        .query_row(
            "SELECT (SELECT COUNT(*) FROM adjuntos WHERE archivo=?1) + (SELECT COUNT(*) FROM activos WHERE foto=?1) + (SELECT COUNT(*) FROM personas WHERE foto=?1) + (SELECT COUNT(*) FROM config WHERE valor=?1)",
            [a],
            |r| r.get(0),
        )
        .unwrap_or(1);
    n == 0
}
