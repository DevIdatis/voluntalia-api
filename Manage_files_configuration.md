# 📂 Archivos subidos

La API guarda los archivos en la carpeta indicada por `PIVOT` y los entrega ella misma, siempre con sesión iniciada:

`GET /document/:id/download` (con `Authorization: Bearer <token>`)

No hace falta ningún servidor de archivos aparte.

| Entorno | `PIVOT` |
|---|---|
| Local | Una carpeta de tu equipo, por ejemplo `C:\tmp\files`. Se crea sola |
| Docker | `/data/files`, en el volumen `files` de `docker-compose.yml`. Sobrevive a recrear los contenedores |

`FILES_PATH` es el prefijo con el que se guarda la dirección de cada archivo en la base de datos y debe terminar en `/files`. Si un archivo no está en `PIVOT`, la API intenta leerlo de esa dirección; sirve para instalaciones antiguas con un servidor de archivos propio.

Los documentos reservados (`restricted`) solo los ven COORDINATOR y LEGAL: la API no los lista ni los descarga para un voluntario. Un servidor de archivos propio no hace esa comprobación, así que no debe ser accesible desde fuera de la API.

Se admiten PDF, Office, PNG, JPEG, WebP y texto, de hasta 20 MB. La API comprueba que el contenido corresponda al tipo declarado.
