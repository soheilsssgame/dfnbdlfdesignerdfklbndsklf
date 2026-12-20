#!/bin/sh
set -eu

psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  --set=ON_ERROR_STOP=1 \
  --set=keycloak_password="$KEYCLOAK_DB_PASSWORD" \
  --set=app_password="$APP_DB_PASSWORD" <<'SQL'
CREATE ROLE keycloak LOGIN PASSWORD :'keycloak_password';
CREATE DATABASE keycloak OWNER keycloak;
CREATE ROLE naghshegar_app LOGIN PASSWORD :'app_password';
CREATE DATABASE naghshegar OWNER naghshegar_app;
SQL
