# Cambios de Inventario

Numeración `MAYOR.MENOR.PARCHE`: parche para arreglos, menor para funciones nuevas, mayor para cambios incompatibles.
El apartado de cada versión es lo que verán los usuarios en «Ayuda → Acerca de».

## 2.8.1 (2026-12-30)

- Préstamos: si un equipo se devuelve tarde (o aún no se ha devuelto), su barra del calendario sale en verde los días previstos y en rojo los días de retraso, con «⏰ N días tarde». El retraso también se ve en la lista de vencidos.
- Impresoras: nuevo filtro por departamento, junto al de sede, para localizar enseguida la impresora de cada departamento.

## 2.8.0 (2026-12-25)

- Impresoras: pestaña nueva, debajo de Préstamos, con su permiso propio. Muestra cada impresora con su departamento, marca y modelo, IP (al pincharla se abre su página de configuración), color o B/N, sede, proveedor y estado. Su ficha lleva el contrato, otros documentos y el historial.
- Impresoras: arriba se ven las sedes y el servidor donde están instalados sus drivers (se indican en Ajustes → Impresoras), con la ruta para copiarla.
- Impresoras: un punto verde o rojo dice si la impresora responde en la red. El servidor lo comprueba cada 5 minutos; con «🔄 Comprobar red» se comprueba al momento. Las que no responden y los contratos (renting) que terminan salen en los avisos de Inicio.
- Impresoras: botón «📊 Excel» para exportar o importar. Las busca también el buscador de arriba, por nombre, IP o departamento, y salen en la ficha de su proveedor.
- Activos: pestaña «🧩 Hardware» en ordenadores, portátiles, móviles, tablets y servidores: sistema operativo y versión, procesador, memoria RAM y uno o varios discos (SSD, M.2, HDD…). En la lista sale el icono del sistema junto al nombre. Los sistemas operativos se mantienen en Ajustes → Desplegables. Se exporta y se importa en Excel.
- Proveedor: la columna «Factura» de los dispositivos comprados pasa a ser «Documentos». Muestra todos los documentos del equipo (factura, garantía, contrato…) con su icono; el nombre sale al pasar el ratón por encima.
- Inicio: «Buenos días ☀️» (de 6:00 a 12:59), «Buenas tardes ⛅» (de 13:00 a 19:59) y «Buenas noches 🌙» (de 20:00 a 5:59), con la hora al lado de la fecha.

## 2.7.0 (2026-12-24)

- Activos: pinchando en el estado de un equipo en la lista se abre directamente «Cambiar estado».
- Marca: ahora es un desplegable, como la ubicación, y se mantiene en Ajustes → Desplegables. La primera vez se rellena con las marcas que ya tenían los equipos. En los desplegables de Ajustes, «＋ Añadir otra…» crea una opción nueva sin salir del formulario.
- Proveedor: la ficha va por apartados plegables: dispositivos comprados, documentos (para adjuntar) y un apartado por tipo (facturas de compra primero, luego garantías, contratos…). Solo se ven los que tienen algo. Cada documento lleva en su caja «Equipos…», guardar copia y quitar.
- Garantías, contratos y demás documentos del proveedor se ligan a varios equipos y salen en la ficha de cada uno.
- Préstamos: hoja de préstamo para firmar (al crear el préstamo o desde su ficha), que se guarda en la pestaña Préstamos («Hojas de préstamo firmadas»), en el usuario y en el equipo. Condiciones propias en Ajustes → Empresa.
- Préstamos: el calendario muestra «Usuario · Equipo» en lugar del número de serie, y los apartados de la derecha se pueden plegar.
- Préstamos: el mismo día de la devolución se envía un recordatorio por correo a IT y, si está activado, al usuario (además del aviso diario si se pasa la fecha).

## 2.6.0 (2026-12-24)

- Hoja de entrega y devolución: se elige el tipo de documento con el que se guarda (los de Ajustes → Desplegables). Propone la entrega, el anexo si la persona ya tiene alguna, o la devolución.
- Devolución: salen todos los equipos de la persona; los que no devuelve quedan tachados en la hoja. De cada equipo devuelto se indica si vuelve bien, con daños o si le falta algo, con su nota, que queda también en el historial del equipo.
- Los equipos que vuelven con daños pasan a «Reparación» en lugar de «Disponible» (se puede desmarcar). Nota general al final de la hoja.

## 2.5.0 (2026-12-24)

- Facturas de compra: la factura que se adjunta en el proveedor se liga a los equipos de esa compra. Desde el proveedor («🔗 Equipos…»), seleccionando varios activos («🧾 Factura…») o en la edición de un activo. Sale en la ficha del activo, en el proveedor y en el Excel.
- Accesos y permisos: se dan y se cambian solo en Ajustes → «Quién entra en la app», y solo el Súper Admin. La ficha de usuario ya no tiene la pestaña «Acceso y permisos».
- Tarjetas SIM: botón «📊 Excel» para exportar todas las líneas con su PIN, PUK y código de desbloqueo, o importarlas. Ya no tiene buscador propio: se usa el de arriba, que también abre la lista filtrada.
- Al borrar un proveedor se borran también sus documentos.

## 2.4.0 (2026-12-24)

- Activos y Fichas de usuario ya no tienen buscador propio: se usa el de arriba (`Ctrl+K`). Con varios resultados, «Ver todo lo que coincide» abre la lista filtrada.
- Botón «📊 Excel» también en Activos, para importar o exportar equipos.
- La pestaña Tarjetas SIM pasa a estar justo debajo de Fichas de usuario.
- El PIN es obligatorio al dar de alta una línea SIM.
- Campos extra: sale una sola fila vacía; «＋ Añadir campo» añade más.
- Acceso y permisos: «Personalizado» pasa a ser «Usuario», que empieza sin ningún permiso. En Admin y en Usuario se pueden marcar o quitar casillas sin que cambie el rol.

## 2.3.0 (2026-12-23)

- Tipos de activo: casilla «Admite tarjeta SIM». Móvil y Tablet vienen marcados; solo sus equipos pueden llevar línea.
- Botón «Línea SIM» de la ficha del equipo: elige una de las líneas libres en un desplegable, o quita las que lleva. Las líneas nuevas se crean en la pestaña Tarjetas SIM.
- Tarjetas SIM: columna «Dpto.» con filtro por departamento, y «Número móvil» en lugar de «Número».
- Departamento y cargo de la ficha de usuario se eligen de un desplegable (Ajustes → Desplegables).
- Ajustes → Desplegables avisa de los valores que tienen las fichas y no están en la lista, y los añade con un clic.
- Importar desde Excel: si el usuario, equipo o línea ya existe, se actualiza en vez de repetirse (o se salta, a elegir). También se importan líneas SIM, y los departamentos, cargos y ubicaciones nuevos pasan a los desplegables.
- Botón «📊 Excel» en Fichas de usuario para importar o exportar usuarios.

## 2.2.0 (2026-12-23)

- Pestaña nueva «Tarjetas SIM»: número, ICC, equipo y usuario de cada línea, PIN, PUK y código de desbloqueo cifrados, contrato adjunto e historial.
- Arriba, las tarjetas SIM libres y el contacto del proveedor; se cambian en Ajustes → Tarjetas SIM. Aviso en Inicio cuando quedan pocas.
- Las líneas salen en la ficha del equipo, en la del usuario, en la hoja de entrega, en el buscador (`Ctrl+K`), en las gráficas y en el Excel.
- Equipos de préstamo: casilla y etiqueta «PRE», filtro en Activos y marcado de varios a la vez. Al crear un préstamo solo salen ellos.
- Ajustes → Desplegables: tipos de documento, ubicaciones y plantas, departamentos y cargos se añaden, ordenan, renombran y quitan. Permisos propios para añadir y para quitar.
- La ubicación del equipo y del usuario se elige de un desplegable.
- Panel de iconos al crear o editar un tipo de activo: clic y cambiado.
- Fondo suave de rombos en «Asignado a» y en los equipos de la ficha de usuario.
- Arreglado: con muchos datos la pantalla se cortaba y no se podía bajar.

## 2.1.0 (2026-12-20)

- Actualizaciones automáticas de la app y del servidor, firmadas, desde GitHub.
- Menú «Ayuda» con «Acerca de»: el Súper Admin busca e instala actualizaciones, también en el servidor.
- Directorio Activo: se activa desde Ajustes, detecta el dominio y sus controladores y admite varios.
- Consola del servidor: lista de grupos de seguridad del dominio para darles permisos.
- Se tiene en cuenta el grupo principal de cada cuenta (normalmente «Usuarios del dominio»).
- Un grupo indicado por su DN completo ya no se confunde con otro del mismo nombre en otra OU.
- El instalador del servidor repone la versión anterior si la nueva no arranca y conserva la carpeta de datos elegida.

## 2.0.0

- Instalación cliente/servidor con Directorio Activo y consola web.
