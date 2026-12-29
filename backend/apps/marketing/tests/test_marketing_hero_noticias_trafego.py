"""Testes do Módulo de Marketing: Palco do Hero, Notícias, Contingência, Tráfego LGPD e B2G."""

from __future__ import annotations

import json

import pytest
from django.contrib.auth import get_user_model
from django.test import Client

from apps.accounts.auth import issue_staff_session_token
from apps.accounts.models import RoleAssignment, SystemRole
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import (
    Certame,
    CertameStatus,
    EsferaAdministrativa,
    OrgaoContratante,
)

User = get_user_model()


def _create_staff_token(username: str, role: str) -> str:
    u = User.objects.create_user(
        username=username,
        email=f"{username}@s2projetos.com.br",
        password="StrongStaffPassword!2027",
    )
    RoleAssignment.objects.create(
        user=u,
        role=role,
        assigned_by_id="system:test",
        active=True,
    )
    return issue_staff_session_token(user_id=u.pk, username=u.username)


@pytest.mark.django_db
def test_marketing_hero_noticias_contingencia_edital_trafego_lgpd_e_b2g():
    client = Client()
    token_mkt = _create_staff_token("operador.mkt", SystemRole.MARKETING_COMUNICACAO)
    token_auditor = _create_staff_token("auditor.mkt", SystemRole.AUDITOR_CONTROLE_INTERNO)
    token_avaliador = _create_staff_token("avaliador.mkt", SystemRole.AVALIADOR)

    # 1. Notícia de exemplo (Aviso Oficial) já nasce ativa; ao arquivar, vitrine usa fallback limpo
    r_vit_seed = client.get("/api/v1/marketing/vitrine")
    assert r_vit_seed.status_code == 200
    assert len(r_vit_seed.json()["noticias_hero"]) >= 1

    from apps.marketing.models import PublicacaoMarketing

    for seeded in PublicacaoMarketing.objects.filter(archived_at__isnull=True):
        seeded.archive()

    r_vit_ini = client.get("/api/v1/marketing/vitrine")
    assert r_vit_ini.status_code == 200
    vit_ini = r_vit_ini.json()
    assert vit_ini["institucional"]["nome_fantasia"] == "S2 Projetos"
    assert vit_ini["destaques_hero"] == []
    assert vit_ini["noticias_hero"] == []
    assert len(vit_ini["institucional"]["compromissos_padrao"]) == 3

    # 2. RBAC: AVALIADOR bloqueado; AUDITOR lê mas não grava; MARKETING_COMUNICACAO grava
    assert (
        client.get(
            "/api/v1/gestao/marketing/",
            HTTP_AUTHORIZATION=f"Bearer {token_avaliador}",
        ).status_code
        == 403
    )
    assert (
        client.get(
            "/api/v1/gestao/marketing/",
            HTTP_AUTHORIZATION=f"Bearer {token_auditor}",
        ).status_code
        == 200
    )
    assert (
        client.put(
            "/api/v1/gestao/marketing/configuracao",
            data=json.dumps({"nome_fantasia": "S2", "hero_titulo_padrao": "Titulo valido longo"}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {token_auditor}",
        ).status_code
        == 403
    )

    # 3. Atualização de Dados Oficiais da Empresa + validação de segurança nos IDs de Tags
    r_bad_tag = client.put(
        "/api/v1/gestao/marketing/configuracao",
        data=json.dumps(
            {
                "nome_fantasia": "S2 Projetos",
                "hero_titulo_padrao": "Capacidade técnica e segurança jurídica para seleções.",
                "gtm_container_id": "INVALID-SCRIPT<script>",
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    assert r_bad_tag.status_code == 422

    r_cfg_ok = client.put(
        "/api/v1/gestao/marketing/configuracao",
        data=json.dumps(
            {
                "nome_fantasia": "S2 Projetos",
                "razao_social": "S2 Projetos Concursos e Seleções Ltda",
                "cnpj": "12.345.678/0001-90",
                "cidade_uf": "Teresina / PI",
                "email_institucional": "institucional@s2projetos.com.br",
                "email_suporte_candidato": "suporte@s2projetos.com.br",
                "telefone_whatsapp": "(86) 99900-1122",
                "hero_titulo_padrao": "Capacidade técnica e segurança jurídica em certames.",
                "gtm_container_id": "GTM-S2PROJ1",
                "ga4_measurement_id": "G-S2ANALYTICS",
                "meta_pixel_id": "9988776655",
                "banner_consentimento_ativo": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    assert r_cfg_ok.status_code == 200
    assert r_cfg_ok.json()["ferramentas_trafego"]["possui_tags_ativas"] is True

    # 4. Criação de Destaque Principal do Hero vinculado a um Edital + Notícia do Mural
    orgao = OrgaoContratante.objects.create(
        nome="Prefeitura Municipal Exemplo Marketing",
        sigla="PMEM",
        cnpj="55666777000199",
        uf="PI",
        esfera=EsferaAdministrativa.MUNICIPAL,
    )
    certame = Certame.objects.create(
        orgao=orgao,
        codigo="PMEM-2027-01",
        slug="pmem-2027-01",
        titulo="Concurso Público Prefeitura Exemplo 2027",
        numero_edital="001/2027",
        status=CertameStatus.INSCRICOES_ABERTAS,
        visivel_externamente=True,
        elaborado_por_id="staff:gestor",
        edital_pdf_key="editais/pmem-2027-01/v1/edital.pdf",
        edital_pdf_sha256="c" * 64,
    )

    r_dest = client.post(
        "/api/v1/gestao/marketing/publicacoes",
        data=json.dumps(
            {
                "titulo": "Inscrições Abertas: Concurso Prefeitura Exemplo 2027",
                "categoria": "INSCRICOES_ABERTAS",
                "selo_editorial": "Inscrições Abertas • Edital 001/2027",
                "resumo_hero": "Vagas imediatas e cadastro de reserva com inscrições online.",
                "conteudo_completo": "O edital completo encontra-se disponível para consulta.",
                "posicao_vitrine": "HERO_DESTAQUE",
                "certame_codigo": certame.codigo,
                "cta_texto": "Ver Edital e Inscrever-se",
                "utm_campaign": "pmem_2027_lancamento",
                "ordem_prioridade": 1,
                "visivel_externamente": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    assert r_dest.status_code == 201
    dest_slug = r_dest.json()["slug"]

    r_not = client.post(
        "/api/v1/gestao/marketing/publicacoes",
        data=json.dumps(
            {
                "titulo": "Comunicado Oficial: Atendimento e Suporte aos Candidatos",
                "categoria": "COMUNICADO_OFICIAL",
                "selo_editorial": "Comunicado Oficial",
                "resumo_hero": "Confira os canais oficiais de orientação em horário de Brasília.",
                "conteudo_completo": (
                    "A central de atendimento funciona em dias úteis das 8h às 18h."
                ),
                "posicao_vitrine": "HERO_NOTICIA",
                "ordem_prioridade": 2,
                "visivel_externamente": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    assert r_not.status_code == 201

    # Verifica que o palco do Hero destaca a campanha e lista todas as notícias ativas no mural
    vit_ativa = client.get("/api/v1/marketing/vitrine").json()
    assert len(vit_ativa["destaques_hero"]) == 1
    assert vit_ativa["destaques_hero"][0]["slug"] == dest_slug
    assert len(vit_ativa["noticias_hero"]) == 2
    assert client.get(f"/api/v1/marketing/noticias/{dest_slug}").status_code == 200

    # 5. Contingência Automática: se o Edital ficar Indisponível, a campanha vinculada sai da
    # vitrine e a notícia ativa remanescente assume dinamicamente o palco do Hero!
    certame.alterar_visibilidade_externa(
        visivel=False,
        motivo="Suspensão temporária para retificação de anexo do edital.",
        actor_id="staff:homologador",
        actor_role=SystemRole.HOMOLOGADOR,
    )
    vit_contingencia = client.get("/api/v1/marketing/vitrine").json()
    assert all(d["slug"] != dest_slug for d in vit_contingencia["destaques_hero"])
    assert len(vit_contingencia["destaques_hero"]) == 1
    assert client.get(f"/api/v1/marketing/noticias/{dest_slug}").status_code == 404

    # Mas na Prévia SSR Administrativa continua visível para conferência interna
    prev_staff = client.get(
        "/api/v1/gestao/marketing/preview-vitrine",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    ).json()
    assert len(prev_staff["destaques_hero"]) == 1
    assert prev_staff["destaques_hero"][0]["esta_ativa_agora"] is False

    # 6. Telemetria First-Party Anônima + Solicitação B2G de Órgão Público
    for _ in range(3):
        r_ev = client.post(
            "/api/v1/marketing/trafego/evento",
            data=json.dumps(
                {
                    "tipo_evento": "VISITA_VITRINE",
                    "utm_source": "instagram",
                    "utm_medium": "social_cpc",
                    "utm_campaign": "pmem_2027_lancamento",
                    "dispositivo": "mobile",
                    "slug_referencia": "home",
                }
            ),
            content_type="application/json",
        )
        assert r_ev.status_code == 200

    r_b2g = client.post(
        "/api/v1/marketing/proposta-orgao",
        data=json.dumps(
            {
                "orgao_nome": "Câmara Municipal de Parnaíba",
                "municipio_uf": "Parnaíba / PI",
                "nome_contato": "Dr. Roberto Mendes",
                "cargo_contato": "Procurador Legislativo",
                "email_institucional": "procuradoria@camara.leg.br",
                "telefone": "(86) 3322-0011",
                "escopo_demanda": "Concurso público para 15 vagas efetivas da Câmara Municipal.",
                "utm_source": "linkedin",
                "utm_campaign": "b2g_camaras_2027",
            }
        ),
        content_type="application/json",
    )
    assert r_b2g.status_code == 201
    prot_b2g = r_b2g.json()["protocolo"]
    assert prot_b2g.startswith("B2G-")

    # Panorama administrativo consolida tráfego e leads B2G
    pan = client.get(
        "/api/v1/gestao/marketing/",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    ).json()
    assert pan["trafego_30d"]["visitas_vitrine"] == 3
    assert pan["trafego_30d"]["solicitacoes_b2g"] == 1
    assert pan["trafego_30d"]["dispositivos"]["mobile"] == 3
    assert pan["solicitacoes_b2g"]["contadores"]["novas"] == 1
    assert AuditLogEntry.objects.filter(action="MARKETING_CONFIG_UPDATED").exists()
    assert AuditLogEntry.objects.filter(action="MARKETING_PUBLICACAO_CREATED").count() == 2
    assert AuditLogEntry.objects.filter(action="B2G_PROPOSAL_REQUESTED").exists()


@pytest.mark.django_db
def test_marketing_imagem_social_opcional_magic_bytes_contingencia_e_auditoria():
    from django.core.files.uploadedfile import SimpleUploadedFile

    client = Client()
    token_mkt = _create_staff_token("editor.midia", SystemRole.MARKETING_COMUNICACAO)

    # 1. Bloqueio estrito contra SVG / HTML disfarçado de imagem (prevenção de XSS)
    fake_svg = SimpleUploadedFile(
        "malicioso.png",
        b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>",
        content_type="image/png",
    )
    r_svg = client.post(
        "/api/v1/gestao/marketing/upload-imagem-social",
        data={"arquivo": fake_svg},
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    assert r_svg.status_code == 422

    # 2. Upload válido de PNG real (1x1 transparente) gera SHA-256 e trilha AuditLogEntry
    valid_png = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01"
        b"\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    png_file = SimpleUploadedFile("card_utm.png", valid_png, content_type="image/png")
    r_up = client.post(
        "/api/v1/gestao/marketing/upload-imagem-social",
        data={"arquivo": png_file},
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    assert r_up.status_code == 201
    sha_img = r_up.json()["sha256"]
    assert len(sha_img) == 64
    assert AuditLogEntry.objects.filter(action="MARKETING_SOCIAL_IMAGE_UPLOADED").exists()

    # Prévia autenticada funciona antes mesmo de vincular/liberar
    r_prev_img = client.get(
        f"/api/v1/gestao/marketing/midia/{sha_img}",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    assert r_prev_img.status_code == 200
    assert r_prev_img["Content-Type"] == "image/png"

    # Antes de vincular a uma publicação pública ativa, rota pública não expõe a mídia
    assert client.get(f"/api/v1/marketing/midia/{sha_img}").status_code == 404

    # 3. Criar publicação COM imagem opcional e validar rota pública + metadados
    r_pub_img = client.post(
        "/api/v1/gestao/marketing/publicacoes",
        data=json.dumps(
            {
                "titulo": "Comunicado Oficial com Imagem para Redes Sociais e UTM",
                "categoria": "COMUNICADO_OFICIAL",
                "selo_editorial": "Comunicado Oficial",
                "resumo_hero": "Resumo oficial utilizado nos cards do WhatsApp e LinkedIn.",
                "conteudo_completo": "Conteúdo completo do comunicado oficial para candidatos.",
                "posicao_vitrine": "HERO_NOTICIA",
                "imagem_social_sha256": sha_img,
                "imagem_social_alt": "Banner oficial S2 Projetos",
                "visivel_externamente": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    assert r_pub_img.status_code == 201
    pub_data = r_pub_img.json()
    assert pub_data["possui_imagem_social"] is True
    assert pub_data["imagem_social_url"] == f"/api/marketing/midia/{sha_img}"
    assert pub_data["imagem_social_alt"] == "Banner oficial S2 Projetos"

    r_pub_media = client.get(f"/api/v1/marketing/midia/{sha_img}")
    assert r_pub_media.status_code == 200
    assert r_pub_media["Content-Type"] == "image/png"
    assert r_pub_media["X-Content-Type-Options"] == "nosniff"

    # 4. Remover a imagem opcional mantém a notícia válida em modo somente texto
    pub_id = pub_data["id"]
    r_rem = client.put(
        f"/api/v1/gestao/marketing/publicacoes/{pub_id}",
        data=json.dumps(
            {
                "titulo": "Comunicado Oficial com Imagem para Redes Sociais e UTM",
                "categoria": "COMUNICADO_OFICIAL",
                "selo_editorial": "Comunicado Oficial",
                "resumo_hero": "Resumo oficial utilizado nos cards do WhatsApp e LinkedIn.",
                "conteudo_completo": "Conteúdo completo do comunicado oficial para candidatos.",
                "posicao_vitrine": "HERO_NOTICIA",
                "remover_imagem_social": True,
                "visivel_externamente": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    assert r_rem.status_code == 200
    assert r_rem.json()["possui_imagem_social"] is False
    assert r_rem.json()["imagem_social_url"] == ""
    assert client.get(f"/api/v1/marketing/midia/{sha_img}").status_code == 404


@pytest.mark.django_db
def test_lgpd_consentimento_estatisticas_usuarios_e_performance_web_vitals():
    client = Client()
    token_mkt = _create_staff_token("analista.perf", SystemRole.MARKETING_COMUNICACAO)

    # 1. Decisões granulares de consentimento LGPD
    for dec in (
        "ACEITE_COMPLETO",
        "ACEITE_COMPLETO",
        "PERSONALIZADO_ESTATISTICAS",
        "APENAS_ESSENCIAIS",
    ):
        r_c = client.post(
            "/api/v1/marketing/telemetria/consentimento",
            data=json.dumps({"decisao": dec}),
            content_type="application/json",
        )
        assert r_c.status_code == 200

    assert (
        client.post(
            "/api/v1/marketing/telemetria/consentimento",
            data=json.dumps({"decisao": "DECISAO_INVALIDA"}),
            content_type="application/json",
        ).status_code
        == 400
    )

    # 2. Amostras anônimas de Web Vitals (TTFB/LCP) e perfil técnico de usuários
    amostras = [
        ("home", "mobile", "rapida_wifi_4g", 180, 1250, 900),
        ("home", "mobile", "movel_lenta_3g_2g", 420, 2100, 1500),
        ("edital_detalhe", "mobile", "movel_lenta_3g_2g", 950, 3400, 2600),
        ("noticias_lista", "desktop", "rapida_wifi_4g", 120, 800, 620),
    ]
    for rota, disp, conn, ttfb, lcp, dom in amostras:
        r_p = client.post(
            "/api/v1/marketing/telemetria/performance",
            data=json.dumps(
                {
                    "rota_grupo": rota,
                    "dispositivo": disp,
                    "tipo_conexao": conn,
                    "ttfb_ms": ttfb,
                    "lcp_ms": lcp,
                    "dom_interactive_ms": dom,
                }
            ),
            content_type="application/json",
        )
        assert r_p.status_code == 200

    # Bloqueia tentativa de enviar rota restrita (/candidato ou inválida)
    assert (
        client.post(
            "/api/v1/marketing/telemetria/performance",
            data=json.dumps({"rota_grupo": "candidato_privado", "ttfb_ms": 100}),
            content_type="application/json",
        ).status_code
        == 400
    )

    # 3. Painel consolidado do PerformanceInsightEngine em /gestao/marketing
    r_stats = client.get(
        "/api/v1/gestao/marketing/estatisticas-performance?dias=7",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    assert r_stats.status_code == 200
    painel = r_stats.json()
    assert painel["janela_dias"] == 7
    assert painel["consentimento_lgpd"]["aceite_completo"] == 2
    assert painel["consentimento_lgpd"]["personalizado_estatisticas"] == 1
    assert painel["consentimento_lgpd"]["apenas_essenciais"] == 1
    assert painel["consentimento_lgpd"]["taxa_adesao_estatisticas_pct"] == 75.0
    assert painel["perfil_usuarios"]["dispositivos"]["mobile"] == 3
    assert painel["perfil_usuarios"]["dispositivos"]["desktop"] == 1
    assert painel["perfil_usuarios"]["dispositivos"]["mobile_pct"] == 75.0
    assert painel["performance_sistema"]["total_amostras"] == 4
    assert len(painel["performance_sistema"]["por_rota"]) == 3
    assert len(painel["recomendacoes_otimizacao"]) >= 2


@pytest.mark.django_db
def test_geolocalizacao_anonima_k_anonimato_afinidade_certame_e_priorizacao_uf():
    from apps.marketing.models import MetricaGeograficaDiaria

    client = Client()
    token_mkt = _create_staff_token("geo.mkt", SystemRole.MARKETING_COMUNICACAO)

    # 1. Sem cabeçalho X-S2-Geo-Allowed (ex.: visitante escolheu Apenas Essenciais),
    # mesmo com cabeçalhos Cloudflare na requisição, NENHUMA métrica geográfica é gravada!
    r_no_consent = client.post(
        "/api/v1/marketing/trafego/evento",
        data=json.dumps(
            {
                "tipo_evento": "VISITA_VITRINE",
                "utm_source": "instagram",
                "utm_campaign": "campanha_teste",
                "slug_referencia": "home",
            }
        ),
        content_type="application/json",
        HTTP_CF_IPCOUNTRY="BR",
        HTTP_CF_REGION_CODE="PI",
        HTTP_CF_IPCITY="Parnaíba",
    )
    assert r_no_consent.status_code == 200
    assert r_no_consent.json()["uf_detectada"] == ""
    assert MetricaGeograficaDiaria.objects.count() == 0

    # 2. Com consentimento LGPD ativo (X-S2-Geo-Allowed=1):
    # - 6 acessos de Parnaíba/PI (>= 5: exibido individualmente)
    # - 2 acessos de Cocal/PI (< 5: agrupado em "Demais localidades — PI" por k-anonimato!)
    # - Tentativa de injetar IP bruto no nome da cidade é sanitizada para vazio!
    for _ in range(6):
        r_ok = client.post(
            "/api/v1/marketing/trafego/evento",
            data=json.dumps(
                {
                    "tipo_evento": "LEITURA_NOTICIA",
                    "utm_source": "whatsapp",
                    "utm_campaign": "aviso_buriti_2027",
                    "slug_referencia": "aviso-oficial-processo-seletivo-buriti-dos-lopes-pi",
                }
            ),
            content_type="application/json",
            HTTP_X_S2_GEO_ALLOWED="1",
            HTTP_X_S2_EDGE_COUNTRY="BR",
            HTTP_X_S2_EDGE_UF="PI",
            HTTP_X_S2_EDGE_CITY="Parnaíba",
        )
        assert r_ok.status_code == 200
        assert r_ok.json()["uf_detectada"] == "PI"
        assert r_ok.json()["macro_regiao"] == "NORDESTE"

    for _ in range(2):
        client.post(
            "/api/v1/marketing/trafego/evento",
            data=json.dumps(
                {
                    "tipo_evento": "VISITA_VITRINE",
                    "utm_source": "instagram",
                    "utm_campaign": "aviso_buriti_2027",
                    "slug_referencia": "home",
                }
            ),
            content_type="application/json",
            HTTP_X_S2_GEO_ALLOWED="1",
            HTTP_X_S2_EDGE_COUNTRY="BR",
            HTTP_X_S2_EDGE_UF="Piauí",
            HTTP_X_S2_EDGE_CITY="Cocal",
        )

    # Sanitização anti-PII: IP disfarçado em cabeçalho de cidade nunca entra no banco
    client.post(
        "/api/v1/marketing/trafego/evento",
        data=json.dumps({"tipo_evento": "VISITA_VITRINE", "slug_referencia": "home"}),
        content_type="application/json",
        HTTP_X_S2_GEO_ALLOWED="1",
        HTTP_X_S2_EDGE_UF="MA",
        HTTP_X_S2_EDGE_CITY="200.150.10.25",
    )
    assert not MetricaGeograficaDiaria.objects.filter(
        cidade_polo__icontains="200.150"
    ).exists()

    # 3. Verifica consolidação com k-anonimato e afinidade territorial em /gestao/marketing
    r_pan = client.get(
        "/api/v1/gestao/marketing/estatisticas-performance?dias=30",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    assert r_pan.status_code == 200
    geo = r_pan.json()["geolocalizacao"]
    assert geo["uf_lider"] == "PI (Piauí)"
    assert geo["ufs_alcancadas_count"] == 2
    assert geo["uf_maior_interesse_certame"] == "PI (Piauí)"

    labels_cidades = [c["cidade_label"] for c in geo["cidades_polo"]]
    assert "Parnaíba / PI" in labels_cidades
    assert any("Demais localidades — PI" in lbl for lbl in labels_cidades)
    assert all("Cocal" not in lbl for lbl in labels_cidades)

    # 4. Priorização regional opcional no .hero-banner por UF do visitante (?uf=MA)
    client.post(
        "/api/v1/gestao/marketing/publicacoes",
        data=json.dumps(
            {
                "titulo": "Comunicado Oficial Processo Seletivo Araioses-MA",
                "categoria": "COMUNICADO_OFICIAL",
                "selo_editorial": "Comunicado MA",
                "resumo_hero": "Informações preliminares do certame regional no Maranhão.",
                "conteudo_completo": "Texto oficial completo da publicação regional do Maranhão.",
                "posicao_vitrine": "HERO_DESTAQUE",
                "ordem_prioridade": 50,
                "visivel_externamente": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    client.put(
        "/api/v1/gestao/marketing/configuracao",
        data=json.dumps(
            {
                "nome_fantasia": "S2 Projetos",
                "hero_titulo_padrao": "Capacidade técnica e segurança jurídica para seleções.",
                "banner_consentimento_ativo": True,
                "priorizar_hero_por_uf_visitante": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_mkt}",
    )
    vit_ma = client.get("/api/v1/marketing/vitrine?uf=MA").json()
    assert vit_ma["uf_priorizada"] == "MA"
    assert "Araioses-MA" in vit_ma["destaques_hero"][0]["titulo"]
