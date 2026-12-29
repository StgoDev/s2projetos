"""Configurações base do backend s2projetos.com.br (Django + DRF + Django Ninja)."""

from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "dev-only-insecure-placeholder-change-me")
DEBUG = _env_bool("DJANGO_DEBUG", default=True)
_BASE_HOSTS = ["localhost", "127.0.0.1", "backend", "s2projetos.com.br", "www.s2projetos.com.br"]
ALLOWED_HOSTS = list(
    dict.fromkeys(
        _BASE_HOSTS
        + [
            h.strip()
            for h in os.environ.get("DJANGO_ALLOWED_HOSTS", "").split(",")
            if h.strip()
        ]
    )
)

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "storages",
    "apps.core_audit",
    "apps.accounts",
    "apps.editais",
    "apps.inscricoes",
    "apps.financeiro",
    "apps.avaliacao",
    "apps.recursos",
    "apps.convocacao",
    "apps.marketing",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# PostgreSQL preparado para PgBouncer (transaction pooling: CONN_MAX_AGE=0 e sem cursores)
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("POSTGRES_DB", "s2projetos_dev"),
        "USER": os.environ.get("POSTGRES_USER", "s2projetos_app"),
        "PASSWORD": os.environ.get("POSTGRES_PASSWORD", "CHANGE_ME_local_pg_pass_dev_only"),
        "HOST": os.environ.get("POSTGRES_HOST", "db"),
        "PORT": os.environ.get("POSTGRES_PORT", "5432"),
        "CONN_MAX_AGE": int(os.environ.get("DB_CONN_MAX_AGE", "0")),
        "DISABLE_SERVER_SIDE_CURSORS": _env_bool("DB_DISABLE_SERVER_SIDE_CURSORS", default=True),
    }
}

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": os.environ.get(
            "REDIS_CACHE_URL",
            "redis://:CHANGE_ME_local_redis_pass_dev_only@redis:6379/0",
        ),
    }
}

# Celery / Filas Assíncronas (idempotência e ack tardio para resiliência)
CELERY_BROKER_URL = os.environ.get(
    "CELERY_BROKER_URL",
    "redis://:CHANGE_ME_local_redis_pass_dev_only@redis:6379/1",
)
CELERY_RESULT_BACKEND = os.environ.get(
    "CELERY_RESULT_BACKEND",
    "redis://:CHANGE_ME_local_redis_pass_dev_only@redis:6379/2",
)
CELERY_TASK_ACKS_LATE = True
CELERY_TASK_REJECT_ON_WORKER_LOST = True
CELERY_TIMEZONE = "America/Sao_Paulo"
CELERY_ENABLE_UTC = True

# Localização oficial para editais e prazos recursais
LANGUAGE_CODE = "pt-br"
TIME_ZONE = os.environ.get("TZ", "America/Sao_Paulo")
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# Limites explícitos para upload de PDFs normativos de editais (25 MB + margem multipart)
DATA_UPLOAD_MAX_MEMORY_SIZE = 26 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 26 * 1024 * 1024

# Storage S3/MinIO: estritamente PRIVADO para documentos, recursos e laudos médicos (LGPD)
AWS_S3_ENDPOINT_URL = os.environ.get("AWS_S3_ENDPOINT_URL", "http://minio:9000")
AWS_ACCESS_KEY_ID = os.environ.get("AWS_ACCESS_KEY_ID", "s2minioadmin")
AWS_SECRET_ACCESS_KEY = os.environ.get(
    "AWS_SECRET_ACCESS_KEY",
    "CHANGE_ME_local_minio_pass_dev_only",
)
AWS_STORAGE_BUCKET_NAME = os.environ.get("AWS_STORAGE_BUCKET_NAME", "s2-docs-private")
AWS_NORMATIVE_EDITAIS_BUCKET_NAME = os.environ.get(
    "AWS_NORMATIVE_EDITAIS_BUCKET_NAME",
    "s2-editais-normativos",
)
AWS_S3_REGION_NAME = os.environ.get("AWS_S3_REGION_NAME", "us-east-1")
AWS_DEFAULT_ACL = None
AWS_QUERYSTRING_AUTH = True
AWS_QUERYSTRING_EXPIRE = int(os.environ.get("PRESIGNED_URL_TTL_SECONDS", "120"))
AWS_S3_FILE_OVERWRITE = False

STORAGES = {
    "default": {
        "BACKEND": "storages.backends.s3.S3Storage",
        "OPTIONS": {
            "bucket_name": AWS_STORAGE_BUCKET_NAME,
            "default_acl": None,
            "querystring_auth": True,
            "querystring_expire": AWS_QUERYSTRING_EXPIRE,
            "file_overwrite": False,
        },
    },
    "editais_normativos": {
        "BACKEND": "storages.backends.s3.S3Storage",
        "OPTIONS": {
            "bucket_name": AWS_NORMATIVE_EDITAIS_BUCKET_NAME,
            "default_acl": None,
            "querystring_auth": True,
            "querystring_expire": AWS_QUERYSTRING_EXPIRE,
            "file_overwrite": False,
        },
    },
    "staticfiles": {
        "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage",
    },
}

# E-mail local (Mailpit)
EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
EMAIL_HOST = os.environ.get("EMAIL_HOST", "mailpit")
EMAIL_PORT = int(os.environ.get("EMAIL_PORT", "1025"))
EMAIL_USE_TLS = _env_bool("EMAIL_USE_TLS", default=False)
EMAIL_USE_SSL = _env_bool("EMAIL_USE_SSL", default=False)
DEFAULT_FROM_EMAIL = os.environ.get("DEFAULT_FROM_EMAIL", "nao-responda@s2projetos.local")

_BASE_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://s2projetos.com.br",
    "https://www.s2projetos.com.br",
]

CORS_ALLOWED_ORIGINS = list(
    dict.fromkeys(
        _BASE_ORIGINS
        + [
            origin.strip()
            for origin in os.environ.get("DJANGO_CORS_ALLOWED_ORIGINS", "").split(",")
            if origin.strip()
        ]
    )
)

CSRF_TRUSTED_ORIGINS = list(
    dict.fromkeys(
        _BASE_ORIGINS
        + [
            origin.strip()
            for origin in os.environ.get("DJANGO_CSRF_TRUSTED_ORIGINS", "").split(",")
            if origin.strip()
        ]
    )
)

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
USE_X_FORWARDED_HOST = _env_bool("DJANGO_USE_X_FORWARDED_HOST", default=False)

REST_FRAMEWORK = {
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
}

AUDIT_HMAC_PEPPER = os.environ.get("AUDIT_HMAC_PEPPER", "dev-audit-pepper")
# Django Admin nativo desabilitado por padrão em produção; toda operação ocorre via Next.js /gestao
ENABLE_DJANGO_SUPERADMIN = _env_bool("ENABLE_DJANGO_SUPERADMIN", default=DEBUG)
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
