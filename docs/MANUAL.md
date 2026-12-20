# Manual de Inventario

- [1. Instalar](#1-instalar)
- [2. Uso diario](#2-uso-diario)
- [3. Usuarios y permisos](#3-usuarios-y-permisos)
- [4. Directorio Activo](#4-directorio-activo)
- [5. Actualizaciones](#5-actualizaciones)
- [6. Copias de seguridad](#6-copias-de-seguridad)
- [7. Publicar una versión nueva](#7-publicar-una-versión-nueva)
- [8. Problemas frecuentes](#8-problemas-frecuentes)

## 1. Instalar

Los dos instaladores están en la [última versión publicada](https://github.com/Marinajs/Inventariado-IT/releases/latest).

**Servidor.** Ejecuta `Inventario-Servidor_<versión>_x64-setup.exe` como administrador. Instala el servicio «Inventario - Servidor» y abre el puerto 8443 en el cortafuegos. Al terminar se abre `https://localhost:8443/admin`, donde se crea el primer Súper Admin (solo se puede hacer desde el propio servidor).

**App de escritorio.** Ejecuta `Inventario_<versión>_x64-setup.exe` en cada equipo. La primera vez pide la dirección del servidor, por ejemplo `https://servidor:8443`, y enseña la huella de su certificado: compárala con la de la consola (pestaña «Estado») antes de aceptarla.

**Si vienes de la 2.0.0**, instala la 2.1.0 a mano encima, primero en el servidor y después en los equipos. Se conservan los datos. A partir de ahí las versiones siguientes se instalan solas.

## 2. Uso diario

| Pestaña | Para qué |
|---|---|
| Inicio | Resumen, avisos y últimos movimientos |
| Activos | Fichas de los equipos, estados, etiquetas QR, documentos e historial |
| Fichas de usuario | Personas, equipos asignados, hojas firmadas y baja guiada |
| Préstamos | Calendario de préstamos con avisos por correo |
| Gestión financiera | Presupuestos, costes, proveedores y licencias |
| Datos | Gráficas, exportar a Excel e importar |
| Histórico | Todos los movimientos |
| Ajustes | Empresa, correo, tipos de activo, accesos, Directorio Activo y servidor |
| Ayuda | Versiones instaladas, actualizaciones y este manual |

Cada persona ve solo las pestañas para las que tiene permiso. `Ctrl+K` busca en equipos y personas desde cualquier sitio.

## 3. Usuarios y permisos

Hay dos formas de dar acceso, y se pueden usar a la vez:

- **A mano (usuario local).** En la consola, «Usuarios y permisos» → «＋ Usuario local», o en la app desde la ficha de la persona, pestaña «Acceso y permisos». Funciona aunque el dominio no esté disponible: conserva siempre al menos un Súper Admin local.
- **Con el Directorio Activo.** El rol sale de los grupos de seguridad de cada cuenta.

Roles: **Súper Admin** (todo, incluidas la consola y las actualizaciones), **Admin** (crear y editar fichas, asignar, adjuntar, gráficas y exportar) y **Personalizado** (las casillas que elijas).

## 4. Directorio Activo

### Antes de empezar

1. Crea en el dominio una cuenta normal, sin privilegios, para que el servidor lea el directorio (por ejemplo `svc_inventario`).
2. Comprueba que los controladores admiten conexión cifrada (LDAPS). Necesitan un certificado válido para «Autenticación de servidor» a su nombre; con AD CS lo emite la plantilla «Autenticación Kerberos». Sin cifrado, las contraseñas viajan en claro por la red.

### Activarlo

1. En la app, **Ajustes → Directorio Activo**, marca **Gestionar usuarios con el Directorio Activo**. También se puede hacer en la consola del servidor.
2. Si el servidor está en el dominio se detectan solos el dominio y sus controladores. Si no, escribe el dominio y pulsa **Detectar controladores**, o escribe los nombres separados por comas.
3. Marca los controladores que quieras usar. Se prueban en ese orden: si el primero no responde se usa el siguiente. Se propone la conexión más segura disponible, y los controladores que no la admiten no sirven.
4. Escribe la cuenta de servicio y su contraseña (se guarda cifrada) y pulsa **Guardar y probar**.
5. Opcional: **Crear y actualizar las fichas desde el dominio** y **Entrar con la sesión de Windows**.

### Dar permisos a los grupos

En la consola (`https://servidor:8443/admin`), **Directorio Activo → Detectar grupos de seguridad**:

1. Filtra la lista y pulsa **Dar permisos** en el grupo.
2. Elige su rol más abajo; con «Personalizado» aparecen las casillas.
3. Pulsa **Guardar**.

Cuentan los grupos anidados y el grupo principal. Quien no esté en ningún grupo con permisos no puede entrar. Si alguien está en varios, se suman. Los cambios de grupo se aplican en el siguiente inicio de sesión. Para comprobar a una persona, escribe su usuario en «Probar»: enseña sus grupos y el rol que tendría.

Para una excepción, edita a la persona en «Usuarios y permisos» y marca **Fijar los permisos a mano**.

## 5. Actualizaciones

| | App de escritorio | Servidor |
|---|---|---|
| Cuándo busca | Al abrirla y cada 6 horas | Al arrancar y cada 6 horas |
| Cuándo instala | Al abrirla, antes de entrar | Cuando nadie la usa, o entre las 3 y las 5 de la mañana |
| Dónde se desactiva | Ayuda → Acerca de | Ayuda → Acerca de, o consola → Actualizaciones |

**Instalar en el momento.** Un Súper Admin entra en **Ayuda → Acerca de → Buscar actualizaciones → Instalar**. La app descarga la versión, la envía al servidor, espera a que reinicie y después se actualiza ella. El servidor no necesita Internet para esto. Quien esté conectado tendrá que volver a entrar.

**Seguridad.** Cada versión va firmada. Ni la app ni el servidor instalan nada sin la firma correcta, y nunca vuelven a una versión anterior. Antes de actualizar, el servidor hace una copia de la base de datos. Si la versión nueva no arranca, repone la anterior. Tras dos intentos fallidos con una versión deja de intentarlo solo.

## 6. Copias de seguridad

El servidor copia la base de datos cada día en `C:\ProgramData\Inventario\copias`. Las fotos y documentos están en `adjuntos`, junto a ella, y **no** van en esa copia: incluye toda la carpeta `C:\ProgramData\Inventario` en la copia de seguridad del servidor. La consola explica cómo restaurar.

## 7. Publicar una versión nueva

### Preparación (una sola vez)

En GitHub, **Settings → Secrets and variables → Actions → New repository secret**: nombre `FIRMA_PRIVADA` y, como valor, el contenido completo de `clave-firma.pem`.

En el equipo desde el que publiques, indica una vez quién eres: `git config --global user.name "Nombre"` y `git config --global user.email correo@ejemplo.com`.

Guarda una copia de `clave-firma.pem` en un lugar seguro, por ejemplo un gestor de contraseñas. **Si se pierde, los equipos instalados no aceptarán más actualizaciones** y habrá que reinstalarlos a mano. Si alguien la consigue, podría firmar actualizaciones falsas. No la subas nunca al repositorio.

### Cada versión

1. Sube los cambios a `main`.
2. Escribe en `CHANGELOG.md` el apartado `## X.Y.Z (fecha)`.
3. En Git Bash:

   ```bash
   herramientas/version.sh X.Y.Z
   git push origin main vX.Y.Z
   ```

GitHub compila, firma y publica los instaladores (pestaña «Actions»). Los equipos la reciben solos.

El repositorio debe ser público: los equipos descargan sin contraseña.

## 8. Problemas frecuentes

| Qué pasa | Qué hacer |
|---|---|
| «Todavía no hay ninguna versión publicada con actualización automática» | La última versión de GitHub no tiene `actualizacion.json`: revisa la pestaña «Actions» |
| «La firma de la actualización no es válida» | No la instales. Comprueba que `FIRMA_PRIVADA` es la pareja de `firma/publica.txt` |
| «El servidor es de una versión anterior a la 2.1.0» | Instala la 2.1.0 en el servidor a mano |
| El servidor no se actualiza | Mira «Registro» en la consola, o `C:\ProgramData\Inventario\servidor.log` |
| «No se pudo conectar con ldaps://…» | El controlador no tiene certificado o el puerto 636 está cerrado |
| «no está en ningún grupo con acceso» | Da permisos a uno de sus grupos en la consola, o fíjale los permisos a mano |
