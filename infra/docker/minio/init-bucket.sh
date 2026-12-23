#!/bin/sh
set -eu

BUCKET="${PRIVATE_BUCKET_NAME:-s2-docs-private}"

echo "[minio-init] Conectando ao MinIO em ${MINIO_ENDPOINT}..."
mc alias set s2local "${MINIO_ENDPOINT}" "${MINIO_ROOT_USER}" "${MINIO_ROOT_PASSWORD}"

if mc ls "s2local/${BUCKET}" >/dev/null 2>&1; then
  echo "[minio-init] Bucket '${BUCKET}' ja existe."
else
  echo "[minio-init] Criando bucket privado '${BUCKET}'..."
  mc mb --ignore-existing "s2local/${BUCKET}"
fi

# REGRA INVIOLÁVEL LGPD: bloquear qualquer acesso anônimo/público ao bucket de documentos e laudos
echo "[minio-init] Forcando politica estritamente privada (anonymous=none) em '${BUCKET}'..."
mc anonymous set none "s2local/${BUCKET}"

# Habilita versionamento de objetos para rastreabilidade de retificações/laudos (proíbe perda silenciosa por overwrite)
echo "[minio-init] Habilitando versionamento de objetos em '${BUCKET}'..."
mc version enable "s2local/${BUCKET}" || echo "[minio-init] Aviso: versionamento requer backend erasure-coded ou FS compativel."

POLICY_STATUS="$(mc anonymous get "s2local/${BUCKET}")"
echo "[minio-init] Verificacao concluida: ${POLICY_STATUS}"
