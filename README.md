# Inventario

Inventario del departamento de IT con **instalación cliente/servidor**:

- **Servidor** (`inventario-servidor`): servicio de Windows para Windows Server. Guarda la base de datos SQLite, las fotos y los documentos, expone una API HTTPS y una **consola web de administración** (`https://servidor:8443/admin`). Valida usuarios locales y del **Directorio Activo**, incluido el acceso automático con la sesión de Windows.
- **Cliente** (`Inventario`): app de escritorio (Tauri 2) que se conecta al servidor. Al abrirla se entra con la sesión de Windows, con un usuario del AD o con un usuario local.

Rust + SQLite + HTML/CSS/JS sin dependencias.

📖 **[Manual completo](docs/MANUAL.md)**: instalación, uso, Directorio Activo, actualizaciones y cómo publicar versiones · [Cambios de cada versión](CHANGELOG.md)

## Qué hace

| Pestaña | Contenido |
|---|---|
| **Inicio** | Saludo según la hora, resumen, avisos (préstamos vencidos o que empiezan, garantías y licencias que caducan, equipos estropeados, impresoras que no responden o cuyo contrato termina), accesos rápidos y últimos movimientos. |
| **Activos** | Fichas ilimitadas: nombre, tipo (PC torre, portátil, monitor, teclado, ratón, auriculares, móvil, tablet…), foto, S/N, código interno automático, fecha de alta, estado (Disponible, En uso, Préstamo, Reparación, Estropeado, Punto limpio, Extraviado), ticket de Freshdesk con enlace, compra y garantía, **hardware** (sistema operativo, CPU, RAM y discos, con iconos), notas y **campos extra que no se ven si están vacíos**. Pinchando en el estado se cambia directamente. Filtros de colores por tipo y estado, vista tabla o tarjetas, selección múltiple (asignar, cambiar estado, hoja de entrega, etiquetas QR), duplicar, documentos adjuntos e historial. |
| **Fichas de usuario** | Nombre, apellidos, foto, usuario, correo, departamento, cargo, campos extra. Equipos asignados, documentos (hoja de alta…), historial, préstamos. **Baja guiada**: cada equipo pasa a Disponible, a otro estado o a otro usuario, y todo queda en el histórico. |
| **Hoja de entrega / devolución** | Se eligen usuario y equipos y se **firma con el dedo, el ratón o el lápiz** (usuario y técnico). Se elige el **tipo de documento** (de Ajustes → Desplegables; propone entrega, anexo si ya tiene alguna, o devolución). En la devolución salen todos sus equipos: los que no devuelve van **tachados** y de los demás se indica cómo vuelven (Bien, Con daños, Falta algo) con su nota; los que vuelven con daños pueden pasar a «Reparación». Se guarda en la ficha del usuario y de cada equipo, y se puede imprimir o guardar en PDF. |
| **Préstamos** | Solo equipos Disponibles, usuario, fechas y motivo. Calendario mensual con una barra de color por préstamo («Usuario · Equipo») y **hoja de préstamo** para firmar, que se guarda en la propia pestaña. Al llegar el día el equipo pasa solo a «Préstamo»; el mismo día de la devolución se envía un recordatorio y, si no se devuelve, un aviso cada día, a IT y, si se quiere, al usuario. Devolver (Disponible, Reparación o Estropeado), ampliar o cancelar. |
| **Impresoras** | Lista por departamento con marca y modelo, **IP que abre su configuración**, color o B/N, sede y **servidor donde están sus drivers** (ruta para copiar), proveedor, renting y fin de contrato. Un punto verde o rojo dice si responde en la red (el servidor lo comprueba cada 5 minutos), con aviso en Inicio si no. Excel de entrada y salida. |
| **Gestión financiera** | Resumen por año (presupuesto frente a gasto por partida), proveedores (al pulsar uno se ven los dispositivos comprados con fecha y precio), presupuestos, costes y **licencias** (coste al mes y al año, web, usuario y contraseña cifrada con botones de ver y copiar). |
| **Datos** | Gráficas (estado, estado por tipo, tipos, usuarios por departamento, altas y gasto de los últimos 12 meses; cada una con su tabla). **Exportar a Excel** eligiendo qué conjuntos y qué campos (todo, o por ejemplo nombre y S/N pero no el usuario). **Importar** desde Excel con emparejado de columnas y plantilla. |
| **Histórico** | Todos los movimientos, filtrables por acción, persona y fechas. |
| **Ajustes** | Empresa y logo de las hojas, condiciones de entrega, prefijo de código, dominio de Freshdesk, correo SMTP de avisos (con prueba), tipos de activo (emoji y color), quién entra en la app, Directorio Activo, servidor y copia de seguridad. |
| **Ayuda** | «Acerca de» con las versiones de la app y del servidor. El Súper Admin busca e instala actualizaciones en los dos. |

## Usuarios y Directorio Activo

En la consola web del servidor (solo Súper Admin):

- **Usuarios locales**: usuario y contraseña propios del inventario (Argon2). El primer Súper Admin se crea desde el propio servidor (`https://localhost:8443/admin`).
- **Directorio Activo** (se activa también desde Ajustes en la app): detecta el dominio y sus controladores, uno o varios, LDAP / StartTLS / LDAPS, DN base, cuenta de servicio de solo lectura y dominio NetBIOS.
  - **Grupos → rol**: se listan los grupos de seguridad del dominio; cada uno (por nombre o DN, también anidados) da un rol: Súper Admin, Admin o Usuario (con las casillas que se elijan). Quien no está en ningún grupo no entra.
  - **Ajuste por usuario**: a una cuenta del AD se le pueden fijar los permisos a mano (en la consola o en la app, Ajustes → Quién entra en la app).
  - **Acceso con Windows (SSO)**: el cliente usa la sesión de Windows (Negotiate: Kerberos, o NTLM si se conecta por IP) y no pide contraseña. Requiere el servidor en el dominio.
  - **Sincronización**: cada X minutos crea y actualiza las fichas de usuario de una OU (o filtro LDAP) con nombre, correo, departamento, cargo y teléfono. Las cuentas deshabilitadas pasan a baja **sin tocar sus equipos** (queda en el histórico) y se reactivan si se vuelven a habilitar.
- Puerto HTTPS, certificado (autofirmado propio o PEM de la CA de la empresa), duración de las sesiones, sesiones abiertas, copias de seguridad diarias y registro.

## Permisos (como Snipe-IT)

El acceso se da en **Ajustes → Quién entra en la app**, y solo lo puede dar, quitar o cambiar un **Súper Admin** (nadie cambia el suyo propio):

- **Súper Admin**: todo.
- **Admin**: crear y editar fichas de activos y usuarios, asignar, adjuntar, ver gráficas y exportar a Excel. Sin licencias, finanzas (tampoco ve precios ni proveedores en las fichas), préstamos, borrar, importar, histórico general ni ajustes.
- **Usuario**: empieza sin ningún permiso (solo consulta); se le pueden marcar las casillas que necesite.

En Admin y en Usuario se pueden marcar o quitar casillas sin que cambie el rol.

Los permisos se comprueban en el servidor en cada petición, no solo en la interfaz. Debe quedar siempre al menos un Súper Admin.

## Instalación

### Servidor (Windows Server)

1. Ejecuta `Inventario-Servidor_<versión>_x64-setup.exe` como administrador. Instala y arranca el servicio **«Inventario - Servidor»** (inicio automático, se reinicia solo si falla) y abre el puerto 8443 en el cortafuegos.
2. Al terminar se abre la consola en `https://localhost:8443/admin`: crea el primer Súper Admin.
3. Si se quiere, configura el Directorio Activo, los grupos y la sincronización.

Los datos quedan en `C:\ProgramData\Inventario`, con permisos solo para SYSTEM y Administradores:

| Archivo | Contenido |
|---|---|
| `inventario.db` | base de datos SQLite (WAL) |
| `adjuntos\` | fotos, documentos y hojas firmadas |
| `copias\` | copias diarias de la base de datos |
| `clave.bin` | clave AES que cifra las contraseñas de licencias, SMTP y la cuenta de servicio del AD |
| `cert.pem`, `clave.pem` | certificado HTTPS |
| `servidor.json` | puerto |
| `servidor.log` | registro |

También se puede manejar desde la línea de órdenes: `inventario-servidor instalar [--puerto N] [--datos CARPETA]`, `desinstalar`, `huella`, `abrir` y `consola` (en primer plano, para pruebas).

### Cliente

Instala `Inventario_<versión>_x64-setup.exe` en cada puesto de IT. La primera vez pide la dirección del servidor (por ejemplo `https://servidor:8443`). Si el certificado es el autofirmado del servidor, enseña su huella para compararla con la de la consola; si es de la CA de la empresa, conecta directamente.

## Actualizaciones

La app y el servidor buscan versiones nuevas en las publicaciones de este repositorio y las instalan solos. Cada versión va firmada (Ed25519) y no se instala nada sin la firma correcta. Si el servidor no arranca con la versión nueva, se repone la anterior. Detalles en el [manual](docs/MANUAL.md#5-actualizaciones).

## Compilar

Las versiones oficiales las compila y publica GitHub Actions al subir una etiqueta `vX.Y.Z` ([cómo hacerlo](docs/MANUAL.md#7-publicar-una-versión-nueva)). Para compilar a mano:

```powershell
cargo build --release -p inventario-servidor                    # servidor
makensis /DVERSION=2.1.0 instalador\servidor.nsi                # instalador del servidor
cd src-tauri; cargo tauri build                                  # cliente e instalador NSIS
```

Estructura:

- `core\`: lógica compartida (esquema, CRUD con histórico, permisos, préstamos, Excel, correo).
- `servidor\`: API (axum + rustls), consola web (`consola\`), Directorio Activo (`ad.rs`, ldap3), SSO (`sspi.rs`), servicio de Windows.
- `src-tauri\`: cliente (HTTPS con la huella fijada, SSO de Windows, caché de adjuntos).
- `ui\`: interfaz del cliente.

## Licencia

MIT.
