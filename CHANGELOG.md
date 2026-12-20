# Cambios de Inventario

Numeración `MAYOR.MENOR.PARCHE`: parche para arreglos, menor para funciones nuevas, mayor para cambios incompatibles.
El apartado de cada versión es lo que verán los usuarios en «Ayuda → Acerca de».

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
