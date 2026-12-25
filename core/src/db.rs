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
CREATE TABLE IF NOT EXISTS opciones(id INTEGER PRIMARY KEY, lista TEXT NOT NULL, valor TEXT NOT NULL, orden INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sims(
  id INTEGER PRIMARY KEY, numero TEXT NOT NULL, icc TEXT, activo_id INTEGER, persona_id INTEGER, desbloqueo_enc TEXT,
  pin_enc TEXT, puk_enc TEXT, fecha_alta TEXT, notas TEXT, extras TEXT, creado TEXT, modificado TEXT);
CREATE INDEX IF NOT EXISTS sims_activo ON sims(activo_id);
CREATE TABLE IF NOT EXISTS impresoras(
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, departamento TEXT, marca TEXT, modelo TEXT, serial TEXT, tipo TEXT,
  color INTEGER DEFAULT 0, ip TEXT, sede TEXT, cola TEXT, proveedor_id INTEGER, estado TEXT DEFAULT 'Activa',
  renting INTEGER DEFAULT 0, cuota REAL, contrato_fin TEXT, notas TEXT, extras TEXT,
  red_ok INTEGER, red_comprobado TEXT, red_visto TEXT, creado TEXT, modificado TEXT);
"#;

/// Listas de los desplegables que se editan en Ajustes.
pub const LISTAS: &[(&str, &str)] = &[
    ("documento", "Tipos de documento"),
    ("marca", "Marcas"),
    ("so", "Sistemas operativos"),
    ("ubicacion", "Ubicaciones y plantas"),
    ("departamento", "Departamentos"),
    ("cargo", "Cargos"),
];

const DOCUMENTOS: &[&str] = &["Hoja de entrega firmada", "Hoja de alta", "Factura", "Garantía", "Albarán", "Contrato", "Otro"];

/// Campos que se guardan cifrados: (tabla, campo que manda la interfaz, columna, nombre para el histórico).
const SECRETOS: &[(&str, &str, &str, &str)] = &[
    ("licencias", "password", "password_enc", "contraseña"),
    ("sims", "desbloqueo", "desbloqueo_enc", "código de desbloqueo"),
    ("sims", "pin", "pin_enc", "PIN"),
    ("sims", "puk", "puk_enc", "PUK"),
];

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

/// Columnas añadidas después de la 1.0: cuentas del Directorio Activo (2.0), equipos de préstamo y tipos con SIM (2.2).
fn migrar(c: &Connection) -> R<()> {
    const NUEVAS: &[(&str, &str, &str)] = &[
        ("personas", "origen", "TEXT DEFAULT 'local'"),
        ("personas", "ad_sam", "TEXT"),
        ("personas", "ad_guid", "TEXT"),
        ("personas", "ad_dn", "TEXT"),
        ("personas", "permisos_manual", "INTEGER DEFAULT 0"),
        ("personas", "ultimo_acceso", "TEXT"),
        ("personas", "ad_baja", "INTEGER DEFAULT 0"),
        ("activos", "prestamo", "INTEGER DEFAULT 0"),
        ("categorias", "sim", "INTEGER DEFAULT 0"),
        ("activos", "factura_id", "INTEGER"), // adjunto (factura) del proveedor con el que se compró
        ("prestamos", "aviso_dia", "TEXT"), // recordatorio del día de devolución ya enviado
        ("adjuntos", "equipos", "TEXT"), // documentos del proveedor (garantía, contrato…) ligados a equipos: [ids]
        ("activos", "so", "TEXT"), // hardware (2.8): sistema operativo, versión, CPU, RAM y discos ([{t, c}])
        ("activos", "so_version", "TEXT"),
        ("activos", "cpu", "TEXT"),
        ("activos", "ram", "TEXT"),
        ("activos", "discos", "TEXT"),
    ];
    for (tabla, col, tipo) in NUEVAS {
        let cols: Vec<String> = c.prepare(&format!("PRAGMA table_info({tabla})"))?.query_map([], |r| r.get::<_, String>(1))?.collect::<Result<_, _>>()?;
        if !cols.iter().any(|x| x == col) {
            c.execute_batch(&format!("ALTER TABLE {tabla} ADD COLUMN {col} {tipo}"))?;
        }
    }
    c.execute_batch("CREATE INDEX IF NOT EXISTS personas_adsam ON personas(ad_sam COLLATE NOCASE); CREATE INDEX IF NOT EXISTS personas_adguid ON personas(ad_guid);")?;
    iniciar_opciones(c)?;
    iniciar_marcas(c)?;
    iniciar_sistemas(c)
}

/// La primera vez (2.8.0) llena la lista de sistemas operativos con los habituales.
fn iniciar_sistemas(c: &Connection) -> R<()> {
    if !cfg(c, "sistemas_iniciados").is_empty() {
        return Ok(());
    }
    let tx = c.unchecked_transaction()?;
    let n: i64 = tx.query_row("SELECT COUNT(*) FROM opciones WHERE lista='so'", [], |r| r.get(0))?;
    if n == 0 {
        for (i, v) in ["Windows 11", "Windows 10", "macOS", "Android", "iOS", "iPadOS", "Linux", "ChromeOS"].iter().enumerate() {
            tx.execute("INSERT INTO opciones(lista,valor,orden) VALUES('so',?,?)", params![v, i as i64])?;
        }
    }
    tx.execute("INSERT OR REPLACE INTO config(clave,valor) VALUES('sistemas_iniciados','1')", [])?;
    tx.commit()?;
    Ok(())
}

/// La primera vez rellena los desplegables con lo de siempre y con lo que ya se había escrito a mano.
fn iniciar_opciones(c: &Connection) -> R<()> {
    if !cfg(c, "opciones_iniciadas").is_empty() {
        return Ok(());
    }
    let tx = c.unchecked_transaction()?;
    for (i, d) in DOCUMENTOS.iter().enumerate() {
        tx.execute("INSERT INTO opciones(lista,valor,orden) VALUES('documento',?,?)", params![d, i as i64])?;
    }
    for (lista, sql) in [
        ("ubicacion", "SELECT ubicacion FROM activos UNION SELECT ubicacion FROM personas"),
        ("departamento", "SELECT departamento FROM personas"),
        ("cargo", "SELECT cargo FROM personas"),
    ] {
        let mut vistos: Vec<String> = vec![];
        let vals: Vec<Option<String>> = tx.prepare(sql)?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
        for v in vals.into_iter().flatten() {
            let v = v.trim().to_string();
            if !v.is_empty() && !vistos.iter().any(|x| x.to_lowercase() == v.to_lowercase()) {
                vistos.push(v);
            }
        }
        vistos.sort_by_key(|v| v.to_lowercase());
        for (i, v) in vistos.iter().enumerate() {
            tx.execute("INSERT INTO opciones(lista,valor,orden) VALUES(?,?,?)", params![lista, v, i as i64])?;
        }
    }
    tx.execute("INSERT OR REPLACE INTO config(clave,valor) VALUES('opciones_iniciadas','1')", [])?;
    tx.commit()?;
    Ok(())
}

/// La primera vez (2.7.0) crea la lista de marcas con las que ya se habían escrito en los equipos.
fn iniciar_marcas(c: &Connection) -> R<()> {
    if !cfg(c, "marcas_iniciadas").is_empty() {
        return Ok(());
    }
    let tx = c.unchecked_transaction()?;
    let mut vistos: Vec<String> = tx.prepare("SELECT valor FROM opciones WHERE lista='marca'")?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    let vals: Vec<Option<String>> = tx.prepare("SELECT marca FROM activos")?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    let mut nuevas: Vec<String> = vec![];
    for v in vals.into_iter().flatten() {
        let v = v.trim().to_string();
        if !v.is_empty() && !vistos.iter().any(|x| x.to_lowercase() == v.to_lowercase()) {
            vistos.push(v.clone());
            nuevas.push(v);
        }
    }
    nuevas.sort_by_key(|v| v.to_lowercase());
    for (i, v) in nuevas.iter().enumerate() {
        tx.execute("INSERT INTO opciones(lista,valor,orden) VALUES('marca',?,?)", params![v, i as i64])?;
    }
    tx.execute("INSERT OR REPLACE INTO config(clave,valor) VALUES('marcas_iniciadas','1')", [])?;
    tx.commit()?;
    Ok(())
}

/// La primera vez marca como «admite SIM» los tipos que lo parecen por el nombre. Después se cambia en Ajustes.
fn marcar_tipos_sim(c: &Connection) -> R<()> {
    if !cfg(c, "tipos_sim_iniciados").is_empty() {
        return Ok(());
    }
    const PISTAS: &[&str] = &["móvil", "movil", "tablet", "pda", "mifi", "mi-fi", "router", "teléfono", "telefono", "smartphone", "4g", "5g"];
    let tipos: Vec<(i64, String)> = c.prepare("SELECT id, nombre FROM categorias")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?;
    let tx = c.unchecked_transaction()?;
    for (id, nombre) in tipos {
        let n = nombre.to_lowercase();
        if PISTAS.iter().any(|p| n.contains(p)) {
            tx.execute("UPDATE categorias SET sim=1 WHERE id=?", [id])?;
        }
    }
    tx.execute("INSERT OR REPLACE INTO config(clave,valor) VALUES('tipos_sim_iniciados','1')", [])?;
    tx.commit()?;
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
    marcar_tipos_sim(&c)?;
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
        (
            "condiciones_prestamo",
            "El equipo se presta de forma temporal y para uso profesional. El/la usuario/a se compromete a cuidarlo y a devolverlo en buen estado, con todos sus accesorios, en la fecha indicada. Cualquier incidencia, pérdida o daño se comunicará al departamento de IT.",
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
    Spec { tabla: "categorias", cols: &["nombre", "icono", "color", "orden", "sim"], ver: "", guardar: "ajustes", eliminar: "ajustes", entidad: "categoría", tiempos: false },
    Spec {
        tabla: "activos",
        cols: &["codigo", "nombre", "categoria_id", "marca", "modelo", "serial", "foto", "fecha_alta", "estado", "ticket", "proveedor_id", "fecha_compra", "precio", "garantia_hasta", "ubicacion", "notas", "persona_id", "extras", "prestamo", "factura_id", "so", "so_version", "cpu", "ram", "discos"],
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
    Spec {
        tabla: "sims",
        cols: &["numero", "icc", "activo_id", "persona_id", "desbloqueo_enc", "pin_enc", "puk_enc", "fecha_alta", "notas", "extras"],
        ver: "sims",
        guardar: "sims",
        eliminar: "sims",
        entidad: "línea SIM",
        tiempos: true,
    },
    Spec {
        tabla: "impresoras",
        cols: &["nombre", "departamento", "marca", "modelo", "serial", "tipo", "color", "ip", "sede", "cola", "proveedor_id", "estado", "renting", "cuota", "contrato_fin", "notas", "extras"],
        ver: "impresoras",
        guardar: "impresoras",
        eliminar: "impresoras",
        entidad: "impresora",
        tiempos: true,
    },
    Spec { tabla: "opciones", cols: &["lista", "valor", "orden"], ver: "", guardar: "desplegables_crear", eliminar: "desplegables_eliminar", entidad: "opción de desplegable", tiempos: false },
    Spec { tabla: "prestamos", cols: &[], ver: "prestamos", guardar: "-", eliminar: "prestamos", entidad: "préstamo", tiempos: false },
    Spec { tabla: "adjuntos", cols: &[], ver: "", guardar: "-", eliminar: "-", entidad: "adjunto", tiempos: false },
];

pub fn spec(t: &str) -> R<&'static Spec> {
    SPECS.iter().find(|s| s.tabla == t).ok_or_else(|| Fallo(format!("Tabla desconocida: {t}")))
}

fn etiqueta(sp: &Spec, f: &Fila) -> String {
    let n = ["nombre", "concepto", "partida", "numero", "valor"].iter().find_map(|k| f.get(*k)).map(|v| norm(Some(v))).unwrap_or_default();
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
        "opciones" => "lista, orden, valor COLLATE NOCASE",
        _ => "id",
    };
    let mut v = filas(c, &format!("SELECT * FROM {} ORDER BY {orden}", sp.tabla), &[])?;
    if sp.tabla == "adjuntos" && !op.puede("sims") {
        v.retain(|f| norm(f.get("entidad")) != "sim");
    }
    for f in v.iter_mut() {
        match sp.tabla {
            "personas" => {
                f.remove("pass_hash");
                if op.rol != "superadmin" {
                    f.remove("permisos");
                }
            }
            "activos" if !op.puede("finanzas") => {
                f.remove("precio");
                f.remove("proveedor_id");
                f.remove("fecha_compra");
                f.remove("factura_id");
            }
            _ => {}
        }
        for (_, campo, col, _) in SECRETOS.iter().filter(|s| s.0 == sp.tabla) {
            let p = f.remove(*col).and_then(|x| x.as_str().map(String::from)).unwrap_or_default();
            f.insert(campo.to_string(), Value::String(if p.is_empty() { String::new() } else { descifrar(k, &p) }));
        }
    }
    Ok(v)
}

/// La factura de un activo es un adjunto de su proveedor: sin proveedor se toma el de la factura,
/// y si se cambia de proveedor, la factura del anterior se suelta.
fn preparar_factura(c: &Connection, d: &mut Fila, viejo: Option<&Fila>) -> R<()> {
    let id_de = |v: Option<&Value>| v.and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.trim().parse().ok())));
    let prov_viejo = id_de(viejo.and_then(|v| v.get("proveedor_id")));
    let prov = if d.contains_key("proveedor_id") { id_de(d.get("proveedor_id")) } else { prov_viejo };
    if d.contains_key("factura_id") {
        let Some(fid) = id_de(d.get("factura_id")) else {
            d.insert("factura_id".into(), Value::Null);
            return Ok(());
        };
        let de: Option<i64> = c
            .query_row("SELECT entidad_id FROM adjuntos WHERE id=? AND entidad='proveedor'", [fid], |r| r.get(0))
            .optional()?;
        let Some(p) = de else { return fallo("Esa factura ya no existe en el proveedor") };
        match prov {
            None => {
                d.insert("proveedor_id".into(), json!(p));
            }
            Some(x) if x != p => return fallo("La factura es de otro proveedor"),
            _ => {}
        }
        d.insert("factura_id".into(), json!(fid));
    } else if d.contains_key("proveedor_id") && prov != prov_viejo && id_de(viejo.and_then(|v| v.get("factura_id"))).is_some() {
        d.insert("factura_id".into(), Value::Null);
    }
    Ok(())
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
            for k in ["precio", "proveedor_id", "fecha_compra", "factura_id"] {
                d.remove(k);
            }
        }
        preparar_factura(c, &mut d, viejo.as_ref())?;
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
    if sp.tabla == "impresoras" && viejo.is_none() && norm(d.get("estado")).is_empty() {
        d.insert("estado".into(), json!("Activa"));
    }
    if sp.tabla == "personas" && viejo.is_none() {
        if norm(d.get("fecha_alta")).is_empty() {
            d.insert("fecha_alta".into(), json!(hoy()));
        }
        d.entry("activo").or_insert(json!(1));
    }
    for (_, campo, col, _) in SECRETOS.iter().filter(|s| s.0 == sp.tabla) {
        if let Some(p) = d.remove(*campo) {
            let s = p.as_str().map(|x| x.trim().to_string()).unwrap_or_else(|| norm(Some(&p)));
            d.insert(col.to_string(), if s.is_empty() { Value::Null } else { json!(cifrar(k, &s)?) });
        } else {
            d.remove(*col);
        }
    }
    if sp.tabla == "sims" {
        preparar_sim(c, &mut d, id, viejo.as_ref())?;
    }
    let renombrada = if sp.tabla == "opciones" { preparar_opcion(c, &mut d, id, viejo.as_ref())? } else { None };

    let cols: Vec<&str> = sp.cols.iter().copied().filter(|c| d.contains_key(*c)).collect();
    if let Some((lista, antes, ahora)) = &renombrada {
        renombrar_opcion(c, lista, antes, ahora)?;
    }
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

    // con otra IP, lo que se sabía de la red ya no vale
    if sp.tabla == "impresoras" && viejo.as_ref().is_some_and(|v| norm(v.get("ip")) != norm(d.get("ip"))) && d.contains_key("ip") {
        c.execute("UPDATE impresoras SET red_ok=NULL, red_comprobado=NULL, red_visto=NULL WHERE id=?", [nuevo_id])?;
    }

    // ---- histórico ----
    let ahora_f = fila(c, sp.tabla, nuevo_id)?.unwrap_or_default();
    let nom = etiqueta(sp, &ahora_f);
    let (act, per) = match sp.tabla {
        "activos" => (Some(nuevo_id), None),
        "personas" => (None, Some(nuevo_id)),
        "sims" => vinculos_sim(c, &ahora_f),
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
                if let Some(sec) = SECRETOS.iter().find(|s| s.0 == sp.tabla && s.2 == *col) {
                    if norm(v.get(*col)) != norm(ahora_f.get(*col)) {
                        cambios.push(sec.3.to_string());
                    }
                    continue;
                }
                if norm(v.get(*col)) != norm(ahora_f.get(*col)) && !["persona_id", "estado"].contains(col) {
                    cambios.push(match *col {
                        "activo_id" => "equipo".to_string(),
                        "prestamo" => "equipo de préstamo".to_string(),
                        "icc" => "ICC".to_string(),
                        "factura_id" => "factura".to_string(),
                        "ip" => "IP".to_string(),
                        "so" => "sistema operativo".to_string(),
                        "so_version" => "versión del sistema".to_string(),
                        "cpu" => "CPU".to_string(),
                        "ram" => "RAM".to_string(),
                        "color" => "color o B/N".to_string(),
                        "cola" => "cola de impresión".to_string(),
                        "contrato_fin" => "fin de contrato".to_string(),
                        "proveedor_id" => "proveedor".to_string(),
                        x => x.replace('_', " "),
                    });
                }
            }
            if sp.tabla == "sims" && norm(v.get("persona_id")) != norm(ahora_f.get("persona_id")) {
                cambios.push("usuario".to_string());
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
            c.execute("DELETE FROM adjuntos WHERE entidad='prestamo' AND entidad_id IN (SELECT id FROM prestamos WHERE activo_id=?)", [id])?;
            c.execute("DELETE FROM prestamos WHERE activo_id=?", [id])?;
            // las líneas que llevaba el equipo se quedan con su usuario
            c.execute("UPDATE sims SET persona_id=?, activo_id=NULL WHERE activo_id=?", params![f.get("persona_id").and_then(|v| v.as_i64()), id])?;
            ent_adj = Some("activo");
        }
        "sims" => {
            ent_adj = Some("sim");
        }
        "impresoras" => {
            ent_adj = Some("impresora");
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
            c.execute("UPDATE sims SET persona_id=NULL WHERE persona_id=?", [id])?;
            ent_adj = Some("persona");
        }
        "proveedores" => {
            c.execute("UPDATE activos SET proveedor_id=NULL, factura_id=NULL WHERE proveedor_id=?", [id])?;
            c.execute("UPDATE licencias SET proveedor_id=NULL WHERE proveedor_id=?", [id])?;
            c.execute("UPDATE gastos SET proveedor_id=NULL WHERE proveedor_id=?", [id])?;
            ent_adj = Some("proveedor"); // sus facturas y documentos se van con él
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
            ent_adj = Some("prestamo"); // su hoja sigue en la ficha del usuario y del equipo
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
    let (act, per) = match sp.tabla {
        "activos" => (Some(id), None),
        "personas" => (None, Some(id)),
        "sims" => vinculos_sim(c, &f),
        _ => (None, None),
    };
    c.execute(&format!("DELETE FROM {} WHERE id=?", sp.tabla), [id])?;
    log(c, &op.nombre, sp.entidad, id, act, per, "Eliminación", &format!("Eliminado {} «{nom}»", sp.entidad))?;
    Ok(huerfanos.into_iter().filter(|a| archivo_libre(c, a)).collect())
}

/// Una línea: número obligatorio y sin repetir; si va en un equipo, su usuario es el del equipo.
fn preparar_sim(c: &Connection, d: &mut Fila, id: Option<i64>, viejo: Option<&Fila>) -> R<()> {
    let num = if d.contains_key("numero") { norm(d.get("numero")) } else { viejo.map(|v| norm(v.get("numero"))).unwrap_or_default() };
    if num.is_empty() {
        return fallo("El número móvil es obligatorio");
    }
    let cifras = |x: &str| x.chars().filter(|c| c.is_ascii_digit()).collect::<String>();
    let mio = cifras(&num);
    if !mio.is_empty() {
        let otros: Vec<String> = c.prepare("SELECT numero FROM sims WHERE id<>?")?.query_map([id.unwrap_or(0)], |r| r.get(0))?.collect::<Result<_, _>>()?;
        if otros.iter().any(|o| cifras(o) == mio) {
            return fallo(format!("Ya hay una línea con el número {num}"));
        }
    }
    let activo = if d.contains_key("activo_id") { norm(d.get("activo_id")) } else { viejo.map(|v| norm(v.get("activo_id"))).unwrap_or_default() };
    if !activo.is_empty() {
        d.insert("persona_id".into(), Value::Null);
    }
    if viejo.is_none() && norm(d.get("fecha_alta")).is_empty() {
        d.insert("fecha_alta".into(), json!(hoy()));
    }
    Ok(())
}

/// Equipo y usuario de una línea, para que salga en el historial de los dos.
fn vinculos_sim(c: &Connection, f: &Fila) -> (Option<i64>, Option<i64>) {
    let a = f.get("activo_id").and_then(|v| v.as_i64());
    let p = match a {
        Some(a) => c.query_row("SELECT persona_id FROM activos WHERE id=?", [a], |r| r.get::<_, Option<i64>>(0)).ok().flatten(),
        None => f.get("persona_id").and_then(|v| v.as_i64()),
    };
    (a, p)
}

/// Comprueba una opción de desplegable. Devuelve (lista, valor anterior, valor nuevo) si se renombra.
fn preparar_opcion(c: &Connection, d: &mut Fila, id: Option<i64>, viejo: Option<&Fila>) -> R<Option<(String, String, String)>> {
    let lista = if d.contains_key("lista") { norm(d.get("lista")) } else { viejo.map(|v| norm(v.get("lista"))).unwrap_or_default() };
    if !LISTAS.iter().any(|l| l.0 == lista) {
        return fallo("Desplegable desconocido");
    }
    if viejo.is_some_and(|v| norm(v.get("lista")) != lista) {
        return fallo("Una opción no se puede pasar a otro desplegable");
    }
    let valor = if d.contains_key("valor") { norm(d.get("valor")) } else { viejo.map(|v| norm(v.get("valor"))).unwrap_or_default() };
    if valor.is_empty() {
        return fallo("Escribe el texto de la opción");
    }
    let repe: i64 = c.query_row("SELECT COUNT(*) FROM opciones WHERE lista=? AND valor=? COLLATE NOCASE AND id<>?", params![lista, valor, id.unwrap_or(0)], |r| r.get(0))?;
    if repe > 0 {
        return fallo(format!("«{valor}» ya está en la lista"));
    }
    if viejo.is_none() && norm(d.get("orden")).is_empty() {
        let n: i64 = c.query_row("SELECT COALESCE(MAX(orden),-1)+1 FROM opciones WHERE lista=?", [&lista], |r| r.get(0))?;
        d.insert("orden".into(), json!(n));
    }
    let antes = viejo.map(|v| norm(v.get("valor"))).unwrap_or_default();
    Ok((!antes.is_empty() && antes != valor).then_some((lista, antes, valor)))
}

/// Al renombrar una opción se cambia también en los registros que la usaban.
fn renombrar_opcion(c: &Connection, lista: &str, antes: &str, ahora: &str) -> R<()> {
    let sitios: &[(&str, &str)] = match lista {
        "documento" => &[("adjuntos", "tipo")],
        "marca" => &[("activos", "marca"), ("impresoras", "marca")],
        "so" => &[("activos", "so")],
        "ubicacion" => &[("activos", "ubicacion"), ("personas", "ubicacion")],
        "departamento" => &[("personas", "departamento"), ("impresoras", "departamento")],
        "cargo" => &[("personas", "cargo")],
        _ => &[],
    };
    for (t, col) in sitios {
        c.execute(&format!("UPDATE {t} SET {col}=? WHERE {col}=?"), params![ahora, antes])?;
    }
    Ok(())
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

#[cfg(test)]
mod pruebas {
    use super::*;

    fn base() -> (Connection, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("inv-prueba-{}", uuid::Uuid::new_v4().simple()));
        (abrir(&dir).unwrap(), dir)
    }
    fn alta(c: &Connection, tabla: &str, v: Value) -> R<i64> {
        guardar(c, &Operador::sistema(), spec(tabla)?, v.as_object().unwrap().clone(), &[7; 32], None)
    }
    fn texto(c: &Connection, sql: &str, id: i64) -> Option<String> {
        c.query_row(sql, [id], |r| r.get(0)).unwrap()
    }

    #[test]
    fn desplegables_iniciales_con_lo_escrito_a_mano() {
        let dir = std::env::temp_dir().join(format!("inv-prueba-{}", uuid::Uuid::new_v4().simple()));
        {
            // una base de datos de la 2.1 con ubicaciones escritas a mano y sin la tabla de opciones
            std::fs::create_dir_all(&dir).unwrap();
            let c = Connection::open(dir.join("inventario.db")).unwrap();
            c.execute_batch(ESQUEMA).unwrap();
            c.execute_batch("DROP TABLE opciones; INSERT INTO activos(nombre,ubicacion) VALUES('PC','SEDE - Planta -1'),('PC2','sede - planta -1'),('PC3',' ');
                INSERT INTO personas(nombre,departamento,cargo,ubicacion) VALUES('Ana','IT','Técnica','SEDE - Planta 2');").unwrap();
        }
        let c = abrir(&dir).unwrap();
        let l = |lista: &str| -> Vec<String> { c.prepare("SELECT valor FROM opciones WHERE lista=? ORDER BY orden").unwrap().query_map([lista], |r| r.get(0)).unwrap().map(|x| x.unwrap()).collect() };
        assert_eq!(l("ubicacion"), ["SEDE - Planta -1", "SEDE - Planta 2"]);
        assert_eq!(l("departamento"), ["IT"]);
        assert_eq!(l("documento").len(), DOCUMENTOS.len());
        let cols: Vec<String> = c.prepare("PRAGMA table_info(activos)").unwrap().query_map([], |r| r.get(1)).unwrap().map(|x| x.unwrap()).collect();
        assert!(cols.iter().any(|x| x == "prestamo"));
        // al volver a abrir no se repiten
        drop(c);
        let c = abrir(&dir).unwrap();
        let n: i64 = c.query_row("SELECT COUNT(*) FROM opciones WHERE lista='ubicacion'", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 2);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn opciones_sin_repetir_y_renombrar_cambia_los_registros() {
        let (c, dir) = base();
        let id = alta(&c, "opciones", json!({"lista": "ubicacion", "valor": "Planta 1"})).unwrap();
        assert!(alta(&c, "opciones", json!({"lista": "ubicacion", "valor": "planta 1"})).is_err());
        assert!(alta(&c, "opciones", json!({"lista": "inventada", "valor": "x"})).is_err());
        assert!(alta(&c, "opciones", json!({"lista": "ubicacion", "valor": "  "})).is_err());
        let a = alta(&c, "activos", json!({"nombre": "PC", "ubicacion": "Planta 1"})).unwrap();
        alta(&c, "opciones", json!({"id": id, "valor": "Planta 1 (norte)"})).unwrap();
        assert_eq!(texto(&c, "SELECT ubicacion FROM activos WHERE id=?", a).as_deref(), Some("Planta 1 (norte)"));
        // la nueva va al final de su lista
        let n = alta(&c, "opciones", json!({"lista": "ubicacion", "valor": "Planta 2"})).unwrap();
        let (o1, o2): (i64, i64) = c.query_row("SELECT (SELECT orden FROM opciones WHERE id=?1), (SELECT orden FROM opciones WHERE id=?2)", [id, n], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert!(o2 > o1);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn impresoras_activas_y_la_red_se_olvida_al_cambiar_la_ip() {
        let (c, dir) = base();
        let m = alta(&c, "opciones", json!({"lista": "marca", "valor": "Kyocera"})).unwrap();
        let i = alta(&c, "impresoras", json!({"nombre": "Kyocera ECOSYS P3055dn", "marca": "Kyocera", "ip": "10.0.0.5", "color": 0})).unwrap();
        assert_eq!(texto(&c, "SELECT estado FROM impresoras WHERE id=?", i).as_deref(), Some("Activa"));
        c.execute("UPDATE impresoras SET red_ok=1, red_visto='2026-12-25 10:00:00' WHERE id=?", [i]).unwrap();
        // otro cambio no toca lo de la red; otra IP sí
        alta(&c, "impresoras", json!({"id": i, "notas": "Almacén"})).unwrap();
        assert_eq!(texto(&c, "SELECT CAST(red_ok AS TEXT) FROM impresoras WHERE id=?", i).as_deref(), Some("1"));
        alta(&c, "impresoras", json!({"id": i, "ip": "10.0.0.6"})).unwrap();
        assert_eq!(texto(&c, "SELECT CAST(red_ok AS TEXT) FROM impresoras WHERE id=?", i), None);
        let n: i64 = c.query_row("SELECT COUNT(*) FROM historico WHERE entidad='impresora' AND entidad_id=? AND detalle LIKE '%IP%'", [i], |r| r.get(0)).unwrap();
        assert_eq!(n, 1);
        // renombrar la marca la cambia también en las impresoras
        alta(&c, "opciones", json!({"id": m, "valor": "KYOCERA"})).unwrap();
        assert_eq!(texto(&c, "SELECT marca FROM impresoras WHERE id=?", i).as_deref(), Some("KYOCERA"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn lineas_sim_cifradas_sin_repetir_y_con_el_usuario_del_equipo() {
        let (c, dir) = base();
        let k = [7u8; 32];
        let ana = alta(&c, "personas", json!({"nombre": "Ana"})).unwrap();
        let movil = alta(&c, "activos", json!({"nombre": "Móvil", "persona_id": ana})).unwrap();
        // número obligatorio
        assert!(alta(&c, "sims", json!({"icc": "89340"})).is_err());
        let s = alta(&c, "sims", json!({"numero": "600 123 456", "activo_id": movil, "persona_id": ana, "pin": "1234", "puk": "12345678"})).unwrap();
        // con equipo, el usuario sale del equipo y no se guarda aparte
        assert_eq!(texto(&c, "SELECT CAST(persona_id AS TEXT) FROM sims WHERE id=?", s), None);
        // el PIN no se guarda en claro y se lee descifrado
        let enc = texto(&c, "SELECT pin_enc FROM sims WHERE id=?", s).unwrap();
        assert!(!enc.contains("1234"));
        let lista = listar(&c, &Operador::sistema(), spec("sims").unwrap(), &k).unwrap();
        assert_eq!(lista[0]["pin"], json!("1234"));
        assert_eq!(lista[0]["desbloqueo"], json!(""));
        assert!(!lista[0].contains_key("pin_enc"));
        // el mismo número con otro formato es repetido
        assert!(alta(&c, "sims", json!({"numero": "600123456"})).is_err());
        // cambiar solo las notas no toca el PIN
        alta(&c, "sims", json!({"id": s, "notas": "x"})).unwrap();
        assert_eq!(texto(&c, "SELECT pin_enc FROM sims WHERE id=?", s).unwrap(), enc);
        // sale en el historial del equipo y de la persona
        let n: i64 = c.query_row("SELECT COUNT(*) FROM historico WHERE entidad='línea SIM' AND activo_id=? AND persona_id=?", [movil, ana], |r| r.get(0)).unwrap();
        assert!(n >= 1);
        // si se borra el equipo, la línea se queda con su usuario
        eliminar(&c, &Operador::sistema(), spec("activos").unwrap(), movil).unwrap();
        assert_eq!(texto(&c, "SELECT CAST(persona_id AS TEXT) FROM sims WHERE id=?", s), Some(ana.to_string()));
        assert_eq!(texto(&c, "SELECT CAST(activo_id AS TEXT) FROM sims WHERE id=?", s), None);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn la_contrasena_de_las_licencias_sigue_igual() {
        let (c, dir) = base();
        let k = [7u8; 32];
        alta(&c, "licencias", json!({"nombre": "Office", "password": "secreta"})).unwrap();
        let l = listar(&c, &Operador::sistema(), spec("licencias").unwrap(), &k).unwrap();
        assert_eq!(l[0]["password"], json!("secreta"));
        let _ = std::fs::remove_dir_all(dir);
    }

    /// Migra una COPIA de una base real: INV_COPIA=<carpeta> cargo test -p inventario-core copia_real -- --nocapture
    #[test]
    fn copia_real() {
        let Ok(dir) = std::env::var("INV_COPIA") else { return };
        let c = abrir(Path::new(&dir)).unwrap();
        for t in ["activos", "personas", "categorias", "adjuntos", "opciones", "sims", "prestamos"] {
            let n: i64 = c.query_row(&format!("SELECT COUNT(*) FROM {t}"), [], |r| r.get(0)).unwrap();
            println!("{t}: {n}");
        }
        let mut s = c.prepare("SELECT lista, valor FROM opciones ORDER BY lista, orden").unwrap();
        for f in s.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).unwrap() {
            let (l, v) = f.unwrap();
            println!("  {l}: {v}");
        }
        let op = Operador::sistema();
        for t in ["activos", "personas", "sims", "opciones"] {
            println!("listar {t}: {}", listar(&c, &op, spec(t).unwrap(), &[0; 32]).unwrap().len());
        }
        let mut s = c.prepare("SELECT nombre, sim FROM categorias ORDER BY orden").unwrap();
        for f in s.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))).unwrap() {
            let (n, s) = f.unwrap();
            println!("  tipo {n}: {}", if s == 1 { "admite SIM" } else { "-" });
        }
    }

    #[test]
    fn tipos_con_sim() {
        let (c, dir) = base();
        let sim = |n: &str| c.query_row("SELECT sim FROM categorias WHERE nombre=?", [n], |r| r.get::<_, i64>(0)).unwrap();
        assert_eq!((sim("Móvil"), sim("Tablet"), sim("PC Torre"), sim("Monitor")), (1, 1, 0, 0));
        // solo la primera vez: lo que se cambie en Ajustes se respeta
        c.execute("UPDATE categorias SET sim=0 WHERE nombre='Móvil'", []).unwrap();
        drop(c);
        let c = abrir(&dir).unwrap();
        assert_eq!(c.query_row("SELECT sim FROM categorias WHERE nombre='Móvil'", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
        drop(c);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn marcas_de_los_equipos() {
        let (c, dir) = base();
        alta(&c, "activos", json!({"nombre": "A", "marca": "Dell"})).unwrap();
        alta(&c, "activos", json!({"nombre": "B", "marca": " dell "})).unwrap();
        let a = alta(&c, "activos", json!({"nombre": "C", "marca": "HP"})).unwrap();
        c.execute("DELETE FROM config WHERE clave='marcas_iniciadas'", []).unwrap();
        iniciar_marcas(&c).unwrap();
        iniciar_marcas(&c).unwrap(); // la segunda vez no repite
        let ms: Vec<String> = c.prepare("SELECT valor FROM opciones WHERE lista='marca' ORDER BY orden").unwrap().query_map([], |r| r.get(0)).unwrap().map(|x| x.unwrap()).collect();
        assert_eq!(ms, vec!["Dell", "HP"]);
        // renombrar la marca en Ajustes la cambia en los equipos
        let id: i64 = c.query_row("SELECT id FROM opciones WHERE lista='marca' AND valor='HP'", [], |r| r.get(0)).unwrap();
        alta(&c, "opciones", json!({"id": id, "valor": "Hewlett-Packard"})).unwrap();
        assert_eq!(texto(&c, "SELECT marca FROM activos WHERE id=?", a).as_deref(), Some("Hewlett-Packard"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn factura_del_proveedor() {
        let (c, dir) = base();
        let p1 = alta(&c, "proveedores", json!({"nombre": "Dell"})).unwrap();
        let p2 = alta(&c, "proveedores", json!({"nombre": "HP"})).unwrap();
        let doc = |p: i64| {
            c.execute("INSERT INTO adjuntos(entidad,entidad_id,nombre,archivo,tipo) VALUES('proveedor',?,'f.pdf','x','Factura')", [p]).unwrap();
            c.last_insert_rowid()
        };
        let (f1, f2) = (doc(p1), doc(p2));
        let fac = |id: i64| c.query_row("SELECT factura_id, proveedor_id FROM activos WHERE id=?", [id], |r| Ok((r.get::<_, Option<i64>>(0)?, r.get::<_, Option<i64>>(1)?))).unwrap();
        // sin proveedor: se toma el de la factura
        let a = alta(&c, "activos", json!({"nombre": "Portátil", "factura_id": f1})).unwrap();
        assert_eq!(fac(a), (Some(f1), Some(p1)));
        // factura de otro proveedor: no
        assert!(alta(&c, "activos", json!({"id": a, "proveedor_id": p1, "factura_id": f2})).is_err());
        // cambiar de proveedor suelta la factura del anterior
        alta(&c, "activos", json!({"id": a, "proveedor_id": p2})).unwrap();
        assert_eq!(fac(a), (None, Some(p2)));
        alta(&c, "activos", json!({"id": a, "factura_id": f2})).unwrap();
        assert_eq!(fac(a), (Some(f2), Some(p2)));
        // un documento que no es de un proveedor no vale
        c.execute("INSERT INTO adjuntos(entidad,entidad_id,nombre,archivo) VALUES('activo',?,'foto.jpg','y')", [a]).unwrap();
        assert!(alta(&c, "activos", json!({"id": a, "factura_id": c.last_insert_rowid()})).is_err());
        // sin permiso de finanzas no se ve ni se cambia
        let mut op = Operador::sistema();
        op.rol = "admin".into();
        op.permisos = vec!["activos_crear".into()];
        guardar(&c, &op, spec("activos").unwrap(), json!({"id": a, "factura_id": null}).as_object().unwrap().clone(), &[7; 32], None).unwrap();
        assert_eq!(fac(a).0, Some(f2));
        let lista = listar(&c, &op, spec("activos").unwrap(), &[7; 32]).unwrap();
        assert!(!lista[0].contains_key("factura_id"));
        // al borrar el proveedor, el equipo se queda sin proveedor ni factura y sus documentos se van
        eliminar(&c, &Operador::sistema(), spec("proveedores").unwrap(), p2).unwrap();
        assert_eq!(fac(a), (None, None));
        assert_eq!(c.query_row("SELECT COUNT(*) FROM adjuntos WHERE entidad='proveedor' AND entidad_id=?", [p2], |r| r.get::<_, i64>(0)).unwrap(), 0);
        drop(c);
        let _ = std::fs::remove_dir_all(dir);
    }
}
