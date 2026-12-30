# 🌱 VoluntALIA - API de gestión de voluntarios

VoluntALIA es una API construida con **Node.js** y **PostgreSQL** que permite gestionar voluntarios de manera sencilla y organizada.  
Su propósito es servir como base para aplicaciones que requieran registrar, autenticar y administrar voluntarios dentro de una organización.  

---

## 🚀 Tecnologías utilizadas
- **Node.js** + **Express** → Backend de la API  
- **PostgreSQL** → Base de datos relacional  
- **Sequelize** → ORM para modelado y migraciones  
- **JWT** → Autenticación segura con tokens  

---

## ⚙️ Requisitos previos
Antes de iniciar, asegúrate de tener instalado:

1. [Node.js](https://nodejs.org/) (v24)  
2. [Docker Desktop](https://www.docker.com/products/docker-desktop/)  
3. [Git](https://git-scm.com/)  

---

## 🔑 Variables de entorno

Copia `.env.example` a `.env` y rellena los valores:

```bash
cp .env.example .env
```

`.env` nunca debe subirse a git (ya está en `.gitignore`).

`ACCESS_TOKEN_SECRET` y `REFRESH_TOKEN_SECRET` deben ser dos valores aleatorios distintos de al menos 32 caracteres. Con valores cortos o los del ejemplo, la API no arranca. Para generar uno:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## 🚀 Despliegue completo con Docker

`docker-compose.yml` levanta PostgreSQL, la API y la web. El repositorio del frontend debe estar en `../voluntalia` (o en la ruta que indiques en `WEB_PATH`).

1. Crea `.env.deploy` a partir de `.env.example`, con secretos y contraseña propios. No reutilices el `.env` de desarrollo. Git lo ignora.

   | Variable | Uso |
   |---|---|
   | `PGPASSWORD`, `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET` | Obligatorias |
   | `FRONTEND_URL` | Dirección pública de la web. Por defecto, `http://localhost:8081` |
   | `WEB_PORT`, `WEB_BIND` | Puerto e interfaz de la web. Por defecto, `8081` y `127.0.0.1` |
   | `TRUST_PROXY` | Proxies delante de la API. `1` es el Nginx de la web; `2` si añades otro delante para HTTPS |

   El correo está apagado salvo que definas `EMAIL_ENABLED=true` y las variables de `Email_configuration.md`.

2. Crea las tablas y los datos de referencia. Repítelo al actualizar a una versión con migraciones nuevas:
   ```bash
   docker compose --env-file .env.deploy run --rm --build migrate
   ```

3. Arranca:
   ```bash
   docker compose --env-file .env.deploy up -d --build --wait
   ```

4. La primera vez, crea el primer coordinador:
   ```bash
   docker compose --env-file .env.deploy run --rm -e COORDINATOR_NAME="Nombre" -e COORDINATOR_EMAIL="correo@ejemplo.org" -e COORDINATOR_PASSWORD="..." api npm run create-coordinator
   ```

La web queda en `http://localhost:8081`, solo accesible desde ese equipo porque es HTTP sin cifrar. Para publicarla, pon delante un proxy con HTTPS que envíe `X-Forwarded-For` y usa `TRUST_PROXY=2`. La API y la base no publican puertos.

**Copias de seguridad.** Los datos están en los volúmenes `voluntalia_db_data` y `voluntalia_files`; `docker compose down -v` los borra. Para copiarlos (en PowerShell 5, usa `cmd /c` para la primera orden: su `>` estropea los archivos binarios):

```bash
docker compose --env-file .env.deploy exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > voluntalia.dump
docker compose --env-file .env.deploy cp api:/data/files ./copia-archivos
```

## 🐘 Configuración de PostgreSQL con Docker (manual)

1. Descarga e instala **Docker Desktop** desde la [página oficial](https://www.docker.com/products/docker-desktop/).  
2. Abre una terminal y ejecuta el siguiente comando para levantar un contenedor de PostgreSQL en el puerto `5432`:

   ```bash
   docker run --name voluntalia-db      -e POSTGRES_USER=postgres      -e POSTGRES_PASSWORD=masterkey      -e POSTGRES_DB=voluntalia-test      -p 127.0.0.1:5432:5432      -v voluntalia_dev_data:/var/lib/postgresql      -d postgres:19
   ```

   📌 Esto creará una base de datos llamada `voluntalia-test` lista para conectarse desde la API.

3. (Opcional) Si quieres entrar al contenedor:  
   ```bash
   docker exec -it voluntalia-db psql -U postgres -d voluntalia-test
   ```
4. UI Base de datos: En mi caso he utilizado [DBeaver](https://dbeaver.io/download/) porque es facil de instalar, la interfaz es muy fácil de entender y para crear las conexiones con la base de datos no tienes ningún problema


## 🛠️ Preparación de la base de datos

1. Partimos de que estás usando DBeaver, Crea un nuevo script de la base de datos y asegúrate de que tu base de datos tenga habilitada la extensión `uuid-ossp`:  

   ```sql
   CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
   ```

2. Ejecuta las migraciones de Sequelize, desde la raiz del proyecto, sino has hecho un `npm install` es el momento:  
   ```bash
   npx sequelize-cli db:migrate
   ```

3. Carga los datos de referencia (categorías y tipos de recurso). Son necesarios en cualquier entorno y se pueden cargar varias veces sin duplicar:  
   ```bash
   npx sequelize-cli db:seed:all
   ```

4. (Opcional, solo en desarrollo) Carga los datos de demostración: usuarios, skills, proyectos, actividades, horas y notificaciones. Las cuentas y su contraseña están en `src/seeders-demo/`; como son públicas, no los cargues nunca en un entorno accesible. Con `NODE_ENV=production` el comando se niega a ejecutarse:  
   ```bash
   npm run seed:demo
   ```

---

5. (Opcional) Solo un coordinador puede dar de alta usuarios. Para crear el primer coordinador en una base sin datos de ejemplo, define `COORDINATOR_NAME`, `COORDINATOR_EMAIL` y `COORDINATOR_PASSWORD` en el entorno y ejecuta:
   ```bash
   npm run create-coordinator
   ```

---

## 🧪 Pruebas

Las pruebas escriben datos, así que usan su propia base de datos. Su nombre debe terminar en `_autotest`; con otro nombre no se ejecutan.

```bash
docker run --name voluntalia-autotest-pg -e POSTGRES_PASSWORD=autotest -e POSTGRES_DB=voluntalia_autotest -p 127.0.0.1:55432:5432 -d postgres:19
docker exec voluntalia-autotest-pg psql -U postgres -d voluntalia_autotest -c 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp"'
PGHOST=127.0.0.1 PGPORT=55432 PGDATABASE=voluntalia_autotest PGUSER=postgres PGPASSWORD=autotest npx sequelize-cli db:migrate
npm test
```

Para usar otro servidor, define `TEST_PGHOST`, `TEST_PGPORT`, `TEST_PGDATABASE`, `TEST_PGUSER` y `TEST_PGPASSWORD`. Las pruebas nunca envían correos.

`npm run lint` revisa el código con ESLint. GitHub Actions ejecuta el linter y las pruebas en cada pull request y en `main` (`.github/workflows/ci.yml`).

---

## 🔧 Ajustes adicionales en el sistema

### &nbsp;&nbsp;&nbsp;&nbsp; :email:  Correo

La API envía con Resend el correo de bienvenida y el de recuperar contraseña. Es opcional y está apagado por defecto; `Email_configuration.md` explica cómo activarlo.

Nosotros ya tenemos configuraciones para esto, las podéis crear vosotros o nos la pedís.

### &nbsp;&nbsp;&nbsp;&nbsp; 📂 Manage files

`Manage_files_configuration.md` explica dónde se guardan los archivos subidos y cómo se entregan.

### &nbsp;&nbsp;&nbsp;&nbsp; 📮 Postman

`VoluntALIA.postman_collection.json` trae todos los endpoints de la API ya organizados por recurso (Auth, User, Notification, Document, Activity, Skill, WorkLog, Dashboard), listos para importar en Postman y probar sin escribir las peticiones a mano.

Tras iniciar sesión, copia `accessToken` y `refreshToken` de la respuesta en las variables `token` y `refresh_token` de la colección: todas las peticiones los usan. No guardes tokens reales en el archivo del repositorio.

---

## ▶️ Ejecución del proyecto

Con todo configurado, ya puedes iniciar el servidor de desarrollo:  

```bash
npm run dev
```

La API estará corriendo en:  
👉 [http://localhost:4000](http://localhost:4000)

---
