#!/bin/sh
# Solo se ejecuta al crear la base. Con NODE_ENV=production la API exige TLS:
# se genera un certificado propio, válido para la red interna de Docker.
set -e

openssl req -new -x509 -days 3650 -nodes -subj "/CN=db" \
  -out "$PGDATA/server.crt" -keyout "$PGDATA/server.key" 2>/dev/null
chmod 600 "$PGDATA/server.key"

psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp"' \
  -c 'ALTER SYSTEM SET ssl = on'
