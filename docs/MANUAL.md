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
| Tarjetas SIM | Líneas de teléfono: equipo y usuario de cada una, PIN, PUK, contrato y tarjetas libres |
| Impresoras | Impresoras por departamento: IP con enlace a su configuración, color o B/N, sede y servidor de drivers, si responden en la red y su contrato |
| Gestión financiera | Presupuestos, costes, proveedores y licencias |
| Datos | Gráficas, exportar a Excel e importar |
| Histórico | Todos los movimientos |
| Ajustes | Empresa, correo, tipos de activo, desplegables, tarjetas SIM, sedes de las impresoras, accesos, Directorio Activo y servidor |
| Ayuda | Versiones instaladas, actualizaciones y este manual |

Cada persona ve solo las pestañas para las que tiene permiso. El buscador de arriba (`Ctrl+K`) busca en equipos, personas, números de teléfono e impresoras desde cualquier sitio. Con varios resultados, «Ver todo lo que coincide» abre Activos, Fichas de usuario, Tarjetas SIM o Impresoras con la lista filtrada; la etiqueta 🔎 con la búsqueda la quita. Si una pantalla tiene muchos datos, se desplaza con la rueda del ratón.

### Tarjetas SIM

- Cada línea va **en un equipo** (móvil, tablet, router…) y el usuario sale de ese equipo: si el equipo se reasigna, la línea pasa con él. Una línea sin equipo se puede asignar directamente a un usuario.
- El PIN es obligatorio al dar de alta una línea. El PIN, el PUK y el código de desbloqueo se guardan cifrados. En la lista salen ocultos: 👁 los muestra y 📋 los copia.
- El contrato de la línea se adjunta al crearla o después, en la pestaña «Contrato y documentos» de su ficha.
- Arriba se ven las **tarjetas libres** (las que nos han dado menos las líneas dadas de alta) y el contacto del proveedor. Los dos se cambian solo en **Ajustes → Tarjetas SIM**; el proveedor se elige de los de Gestión financiera → Proveedores. Cuando quedan dos o menos, sale un aviso en Inicio.
- La ficha del equipo y la ficha del usuario muestran sus líneas; al borrar un equipo, su línea queda a nombre del usuario que lo tenía.
- Las líneas se dan de alta en la pestaña Tarjetas SIM. Solo pueden ir en equipos cuyo tipo tenga marcado **«Admite tarjeta SIM»** en Ajustes → Tipos de activo (Móvil y Tablet vienen marcados; marca también PDA, Mi-Fi, router…).
- En la ficha de esos equipos, el botón **«📶 Línea SIM»** muestra las líneas que lleva y un desplegable con las libres para ponerle una; también se le pueden quitar.
- La lista tiene la columna **Dpto.** (el departamento del usuario de la línea) y un filtro por departamento.
- El botón **«📊 Excel»** de la pestaña saca todas las líneas a un Excel con su equipo, usuario, PIN, PUK y código de desbloqueo ya marcados (el archivo lleva los códigos sin cifrar: guárdalo en un sitio seguro), o importa una lista de líneas.

### Impresoras

- Cada impresora lleva su departamento o zona, marca, modelo, nº de serie, tipo (multifunción, láser…), si imprime en **color o B/N**, su **IP**, la **sede** y el nombre con el que está compartida en el servidor de impresión.
- Pinchando en la IP se abre en el navegador su página de configuración.
- Para localizar una enseguida, arriba se filtra por **departamento** y por **sede** (la lista sale ordenada por departamento).
- **Drivers**: en **Ajustes → Impresoras** se indica cada sede con su servidor de impresión (p. ej. `\\servidor`). La pestaña lo muestra arriba, y cada ficha da la ruta completa (`\\servidor\nombre`) con 📋 para copiarla. Pegada en Ejecutar (Win+R), instala la impresora.
- **¿Responde?** El punto verde o rojo dice si la impresora contesta en la red. El servidor lo comprueba solo cada 5 minutos (por los puertos de impresión y de su página web: no hace falta ping). **🔄 Comprobar red** lo hace al momento. Si una impresora activa no responde, sale un aviso en Inicio.
- **Contrato**: proveedor, si es de renting, cuota al mes y fin de contrato. En los 60 días antes de que termine, sale un aviso en Inicio. El contrato y otros documentos se adjuntan en su ficha. Las impresoras salen también en la ficha de su proveedor.
- Una impresora que ya no se usa se pone en estado **Baja**: deja de comprobarse y sale aparte, en el filtro «De baja».
- **📊 Excel** exporta la lista o importa una. Las que ya existen, por IP o nº de serie, se actualizan. El color se reconoce si la columna dice «Color» o «B/N».
- Se necesita el permiso **Impresoras**.

### Hardware de los equipos

- En los ordenadores, portátiles, móviles, tablets y servidores, la ficha tiene la pestaña **🧩 Hardware**: sistema operativo y versión, procesador (CPU), memoria RAM y disco(s), por ejemplo «M.2 NVMe 512 GB + HDD 1 TB». Se rellenan en el formulario del equipo, apartado Hardware. Los periféricos (monitores, teclados…) no lo muestran.
- En la lista de Activos sale el icono del sistema junto al nombre: 🪟 Windows, 🍎 macOS, 🤖 Android, 📱 iOS, 🐧 Linux. Al pasar el ratón se ven el sistema, la CPU y la RAM.
- El buscador de Activos encuentra también por sistema, procesador o memoria.
- Los sistemas operativos son un desplegable de **Ajustes → Desplegables**.
- En Excel salen como columnas y se pueden importar. Los discos se escriben, por ejemplo, «SSD 512 GB + HDD 1 TB».

### Documentos del proveedor

La ficha del proveedor va por apartados que se abren y cierran pinchando en el título (se recuerda cómo los dejaste): **Dispositivos comprados**, **Documentos** (aquí se elige el tipo y se adjunta) y debajo un apartado por cada tipo de documento que tenga: primero **Facturas de compra** y luego los demás (Garantía, Contratos…) en el orden de Ajustes → Desplegables. Solo salen los apartados que tienen algo; si no hay nada, solo se ve Documentos.

Cada documento tiene en su misma caja **«🔗 Equipos…»**, **💾** (guardar una copia) y **🗑** (quitar). Una garantía o un contrato se puede ligar a varios equipos: sale en la ficha de cada uno, con su tipo, y queda en el historial. En «Dispositivos comprados», la columna **Documentos** muestra con su icono todos los de cada equipo (🧾 factura, 🛡️ garantía, 📝 contrato…). Al pasar el ratón se ve el nombre, y al pincharlo se abre.

### Facturas de compra

La factura se adjunta en el proveedor (**Gestión financiera → Proveedores →** su ficha → Documentos, con el tipo de facturas) y se liga a los equipos de esa compra. Así, si se compran 60 portátiles con una factura y luego 3 con otra, cada equipo lleva la suya:

- En la ficha del proveedor, apartado **Facturas de compra**, el botón **«🔗 Equipos…»** abre la lista de equipos para marcar los de esa factura (con filtro y «Marcar los visibles»). Primero salen los ya ligados y los de ese proveedor sin factura.
- En Activos, selecciona varios equipos y pulsa **«🧾 Factura…»** en la barra de arriba de la lista.
- En un solo equipo, al editarlo: campo **«Factura de la compra»** al lado del proveedor.

La factura sale en la ficha del activo (se abre con un clic), en la tabla de compras del proveedor (con cuántos equipos lleva cada factura) y en el Excel de activos. Si se cambia el proveedor de un equipo, pierde la factura del anterior; si se borra la factura, los equipos se quedan sin ella. Solo lo ve y lo cambia quien tiene el permiso de Gestión financiera.

### Hojas de entrega y devolución

Desde la ficha del usuario («✍️ Hoja de entrega», «Hoja de devolución»), desde un equipo o seleccionando varios en Activos. Se firman en pantalla con el dedo, el ratón o el lápiz.

- **Tipo de documento:** se elige en el desplegable (la lista es la de Ajustes → Desplegables → Tipos de documento). Se propone solo: la entrega, el **anexo** si la persona ya tiene alguna hoja de entrega, o la devolución. Con ese tipo se guarda en Documentos.
- **Devolución:** salen todos los equipos que tiene. Los que no devuelve se desmarcan y salen **tachados** en la hoja («No lo devuelve»). De cada uno que devuelve se marca cómo vuelve, **Bien**, **Con daños** o **Falta algo**, con una nota (obligatoria si no está bien), que queda también en el historial del equipo.
- Los devueltos se quitan al usuario y pasan a «Disponible»; los que vuelven con daños, a **«Reparación»** (se puede desmarcar).
- Abajo hay una **nota general** que se imprime en la hoja.

### Equipos de préstamo

Marca la casilla «Equipo de préstamo» en el activo (o selecciona varios en la lista y pulsa «🔁 De préstamo…»). Llevan la etiqueta **PRE**, tienen su filtro en Activos y son los únicos que aparecen al crear un préstamo; la casilla «Mostrar también los demás equipos Disponibles» permite prestar otro en un caso puntual.

En el calendario cada préstamo sale como «Usuario · Equipo». Al crear un préstamo se ofrece firmar la **hoja de préstamo** (equipo, fechas, motivo, observaciones y condiciones, que se cambian en Ajustes → Empresa); también está en la ficha del préstamo. Las hojas firmadas se van guardando en **Préstamos**, en el apartado «Hojas de préstamo firmadas» arriba a la derecha, y en los documentos del usuario y del equipo. Los apartados de la derecha se pueden plegar.

En el calendario, un préstamo que se ha pasado de fecha sale en **verde** los días previstos y en **rojo** los días de retraso, con «⏰ N días tarde».

Avisos por correo: el **mismo día de la devolución** se manda un recordatorio, y si pasa el día sin devolverse, un aviso de préstamo vencido cada día. Van a IT (Ajustes → Correo) y, si está marcado «avisar también al usuario», a él. Si se amplía el plazo, vuelven a empezar.

### Desplegables

En **Ajustes → Desplegables** se mantienen las listas: tipos de documento, marcas, ubicaciones y plantas, departamentos y cargos. Se pueden añadir, ordenar (▲▼), renombrar (✏️) y quitar (🗑). Al renombrar una opción, se cambia también en los equipos, fichas y documentos que la usan; al quitarla, los registros que la tenían la conservan. Marca, ubicación, departamento y cargo se eligen de un desplegable; con «＋ Añadir otra…», al final del desplegable, se crea una nueva sin salir del formulario (con el permiso de desplegables). Si una ficha tiene un valor que no está en la lista (escrito antes a mano, del Directorio Activo o de un Excel) se conserva, y en el apartado de esa lista sale un aviso con el botón «Añadirlos».

### Iconos de los tipos de activo

En Ajustes → Tipos de activo, al crear o editar un tipo, pulsa el icono: se abre un panel de iconos y con un clic se cambia. Si no está el que buscas, escríbelo o pégalo en la casilla de al lado.

### Importar y exportar en Excel

En **Datos → Importar desde Excel** se cargan **activos**, **usuarios** (fichas de usuario) y **líneas SIM**; «Descargar plantilla» da un Excel con las columnas de cada uno. Desde Activos, Fichas de usuario y Tarjetas SIM, el botón «📊 Excel» lleva directo. Si una fila ya existe (mismo usuario o correo; mismo código o nº de serie; mismo número de línea) se elige qué hacer: **actualizar** sus datos (las celdas vacías no borran nada), saltarla o crear otra. Los departamentos, cargos y ubicaciones nuevos se pueden añadir a la vez a los desplegables. En **Datos → Exportar a Excel** se saca cualquiera de las listas.

## 3. Usuarios y permisos

Hay dos formas de dar acceso, y se pueden usar a la vez:

- **A mano (usuario local).** En la consola, «Usuarios y permisos» → «＋ Usuario local», o en la app en **Ajustes → Quién entra en la app** («＋ Dar acceso…» o pulsando en la persona). Solo el Súper Admin da, quita y cambia accesos y permisos, y nadie puede cambiar el suyo propio. Funciona aunque el dominio no esté disponible: conserva siempre al menos un Súper Admin local.
- **Con el Directorio Activo.** El rol sale de los grupos de seguridad de cada cuenta.

Roles: **Súper Admin** (todo, incluidas la consola y las actualizaciones), **Admin** (crear y editar fichas, asignar, adjuntar, gráficas y exportar) y **Usuario** (sin permisos: solo consulta). En Admin y en Usuario puedes marcar o quitar casillas y el rol se mantiene.

Permisos nuevos de la versión 2.2.0, que **no** van incluidos en el rol Admin y hay que dar aparte (en Ajustes → Quién entra en la app, o a un grupo del Directorio Activo): **Tarjetas SIM** (ver y editar las líneas, con sus códigos), **Desplegables: añadir y cambiar** y **Desplegables: quitar**. Quien tiene solo los de desplegables ve en Ajustes únicamente ese apartado.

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
2. Elige su rol más abajo; con «Usuario» aparecen las casillas para elegir qué puede hacer.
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
