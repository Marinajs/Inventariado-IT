# Cambios de Inventario

Numeración `MAYOR.MENOR.PARCHE`: parche para arreglos, menor para funciones nuevas, mayor para cambios incompatibles.
El apartado de cada versión es lo que verán los usuarios en «Ayuda → Acerca de».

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
