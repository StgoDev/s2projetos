from __future__ import annotations

from django.conf import settings
from django.contrib import admin
from django.core.cache import cache
from django.db import connection
from django.http import JsonResponse
from django.urls import path
from ninja import NinjaAPI

from apps.accounts.api import router as gestao_auth_router
from apps.avaliacao.api import router as avaliacao_router
from apps.avaliacao.gestao_api import router as gestao_avaliacao_router
from apps.convocacao.api import router as convocacao_router
from apps.convocacao.gestao_api import router as gestao_convocacao_router
from apps.core_audit.gestao_api import router as gestao_auditoria_router
from apps.editais.api import router as editais_router
from apps.editais.gestao_api import router as gestao_editais_router
from apps.financeiro.api import router as financeiro_router
from apps.inscricoes.api import router as inscricoes_router
from apps.inscricoes.gestao_api import router as gestao_inscricoes_router
from apps.marketing.api import router as marketing_router
from apps.marketing.gestao_api import router as gestao_marketing_router
from apps.recursos.api import router as recursos_router
from apps.recursos.gestao_api import router as gestao_recursos_router

api = NinjaAPI(
    title="s2projetos.com.br API",
    version="1.0.0",
    description="API Headless de Gestão de Concursos Públicos e Processos Seletivos",
)

# Rotas públicas e do Portal do Candidato
api.add_router("/editais/", editais_router)
api.add_router("/inscricoes/", inscricoes_router)
api.add_router("/financeiro/", financeiro_router)
api.add_router("/avaliacao/", avaliacao_router)
api.add_router("/recursos/", recursos_router)
api.add_router("/convocacao/", convocacao_router)
api.add_router("/marketing/", marketing_router)

# Rotas administrativas Headless consumidas exclusivamente pelo Next.js BFF (/gestao)
api.add_router("/gestao/auth/", gestao_auth_router)
api.add_router("/gestao/editais/", gestao_editais_router)
api.add_router("/gestao/inscricoes/", gestao_inscricoes_router)
api.add_router("/gestao/avaliacao/", gestao_avaliacao_router)
api.add_router("/gestao/recursos/", gestao_recursos_router)
api.add_router("/gestao/convocacao/", gestao_convocacao_router)
api.add_router("/gestao/auditoria/", gestao_auditoria_router)
api.add_router("/gestao/marketing/", gestao_marketing_router)


@api.get("/status", auth=None)
def api_status(request):
    return {"service": "s2projetos-backend", "status": "ok"}


def healthcheck_view(request):
    checks: dict[str, str] = {}
    healthy = True

    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1;")
            cursor.fetchone()
        checks["database"] = "ok"
    except Exception:
        checks["database"] = "error"
        healthy = False

    try:
        cache.set("s2_healthcheck_probe", "1", timeout=5)
        checks["redis"] = "ok" if cache.get("s2_healthcheck_probe") == "1" else "error"
        if checks["redis"] != "ok":
            healthy = False
    except Exception:
        checks["redis"] = "error"
        healthy = False

    status_code = 200 if healthy else 503
    return JsonResponse(
        {"status": "healthy" if healthy else "degraded", "checks": checks},
        status=status_code,
    )


urlpatterns = [
    path("health", healthcheck_view, name="healthcheck_root"),
    path("health/", healthcheck_view, name="healthcheck_root_slash"),
    path("api/health/", healthcheck_view, name="healthcheck"),
    path("api/v1/", api.urls),
]

if getattr(settings, "ENABLE_DJANGO_SUPERADMIN", False):
    urlpatterns.insert(0, path("admin/", admin.site.urls))
