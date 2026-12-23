FROM postgres:16-alpine

RUN printf '%s\n' \
    "CREATE EXTENSION IF NOT EXISTS pgcrypto;" \
    "CREATE EXTENSION IF NOT EXISTS citext;" \
    "CREATE EXTENSION IF NOT EXISTS btree_gist;" \
    "CREATE SCHEMA IF NOT EXISTS audit;" \
    > /docker-entrypoint-initdb.d/01-extensions.sql
