"""Endpoints do Portal do Candidato: cadastro, login, acompanhamento (/me), inscrição e uploads."""

import re
import uuid
from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.exceptions import PermissionDenied, ValidationError
from django.core.files.storage import default_storage
from django.db import transaction
from django.http import HttpRequest, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from ninja import File, Form, Router, Schema, UploadedFile
from ninja.errors import HttpError
from ninja.responses import Status

from apps.accounts.models import RoleAssignment, SystemRole
from apps.core_audit.lgpd import (
    encrypt_sensitive_text,
    hash_cpf_lookup,
    only_digits,
    validate_cpf_digits,
)
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import Cargo, Certame, CertameStatus, EtapaCronograma
from apps.financeiro.models import Cobranca, MetodoPagamento
from apps.inscricoes.auth import CandidatoBearerAuth, issue_candidate_session_token
from apps.inscricoes.models import (
    AtendimentoEspecializado,
    CandidatoProfile,
    CategoriaDocumento,
    DocumentoCandidato,
    Inscricao,
    SolicitacaoIsencao,
)
from apps.inscricoes.validators import CandidatoContatoEnderecoValidator

router = Router(tags=["Portal do Candidato & Inscrições"])
candidato_auth = CandidatoBearerAuth()
User = get_user_model()


class CandidatoCadastroIn(Schema):
    nome_completo: str
    nome_social: str = ""
    cpf: str
    email: str
    data_nascimento: date
    telefone_principal: str = ""
    telefone_secundario: str = ""
    cep: str = ""
    logradouro: str = ""
    numero: str = ""
    complemento: str = ""
    bairro: str = ""
    cidade: str = ""
    uf: str = ""
    senha: str


class CandidatoContatoEnderecoIn(Schema):
    telefone_principal: str = ""
    telefone_secundario: str = ""
    cep: str = ""
    logradouro: str = ""
    numero: str = ""
    complemento: str = ""
    bairro: str = ""
    cidade: str = ""
    uf: str = ""


class CandidatoLoginIn(Schema):
    identificador: str  # CPF (com ou sem máscara) ou e-mail
    senha: str


class CandidatoPerfilOut(Schema):
    id: str
    nome_exibicao: str
    nome_completo: str
    nome_social: str
    cpf_mascarado: str
    email: str
    data_nascimento: str
    telefone_principal: str = ""
    telefone_secundario: str = ""
    cep: str = ""
    logradouro: str = ""
    numero: str = ""
    complemento: str = ""
    bairro: str = ""
    cidade: str = ""
    uf: str = ""
    cadastro_contato_endereco_completo: bool = False
    contato_endereco_atualizado_em: str = ""
    possui_foto: bool
    foto_sha256: str
    possui_documento_foto: bool
    doc_identidade_tipo: str
    doc_identidade_sha256: str
    cadastro_verificado: bool
    verificado_em: str


class CandidatoAuthOut(Schema):
    token: str
    expires_in_seconds: int
    candidato: CandidatoPerfilOut


class CobrancaResumoOut(Schema):
    nosso_numero: str
    txid_pix: str
    metodo: str
    valor_nominal: Decimal
    status: str
    vencimento_em: str
    observacao_conciliacao: str = ""


class DocumentoEnviadoOut(Schema):
    id: str
    categoria: str
    categoria_label: str = ""
    content_type: str = "application/pdf"
    tamanho_bytes: int
    arquivo_sha256: str
    created_at: str


class MinhaInscricaoOut(Schema):
    id: str
    protocolo: str
    certame_codigo: str
    certame_slug: str
    certame_titulo: str
    orgao_sigla: str
    cargo_codigo: str
    cargo_nome: str
    taxa_inscricao: Decimal
    modalidade_solicitada: str
    status: str
    edital_visivel_externamente: bool = True
    comprovante_pagamento_enviado: bool = False
    isencao_status: str
    exige_titulos_na_inscricao: bool
    metodos_pagamento_aceitos: list[str]
    cci_sha256: str
    created_at: str
    cobranca: CobrancaResumoOut | None
    documentos: list[DocumentoEnviadoOut]


class CandidatoPainelOut(Schema):
    candidato: CandidatoPerfilOut
    inscricoes: list[MinhaInscricaoOut]


class CargoDisponivelOut(Schema):
    codigo: str
    nome: str
    escolaridade: str
    carga_horaria: str
    remuneracao_inicial: Decimal
    taxa_inscricao: Decimal
    vagas_imediatas: int
    cadastro_reserva: int


class EditalAbertoCandidatoOut(Schema):
    codigo: str
    slug: str
    titulo: str
    orgao_nome: str
    orgao_sigla: str
    numero_edital: str
    modalidade_certame: str
    metodos_pagamento_aceitos: list[str]
    exige_titulos_na_inscricao: bool
    contato_oficial_email: str
    inscricoes_ate: str
    cargos: list[CargoDisponivelOut]


class NovaInscricaoIn(Schema):
    certame_slug: str
    cargo_codigo: str
    modalidade_solicitada: str = "AC"
    metodo_pagamento_escolhido: str = ""
    solicitar_isencao: bool = False
    hipotese_isencao: str = ""
    solicitar_atendimento_especial: bool = False
    tipo_atendimento_especial: str = ""
    descricao_atendimento_especial: str = ""
    declaracao_veracidade: bool = False


class InscricaoStatusOut(Schema):
    protocolo: str
    certame_codigo: str
    cargo_codigo: str
    candidato_nome: str
    cpf_mascarado: str
    modalidade_solicitada: str
    status: str
    cci_sha256: str


def _serialize_perfil(cand: CandidatoProfile) -> CandidatoPerfilOut:
    return CandidatoPerfilOut(
        id=str(cand.pk),
        nome_exibicao=cand.nome_exibicao,
        nome_completo=cand.nome_completo,
        nome_social=cand.nome_social,
        cpf_mascarado=cand.cpf_mascarado,
        email=cand.email,
        data_nascimento=cand.data_nascimento.isoformat(),
        telefone_principal=cand.telefone_principal_formatado,
        telefone_secundario=cand.telefone_secundario_formatado,
        cep=cand.cep_formatado,
        logradouro=cand.endereco_logradouro,
        numero=cand.endereco_numero,
        complemento=cand.endereco_complemento,
        bairro=cand.endereco_bairro,
        cidade=cand.endereco_cidade,
        uf=cand.endereco_uf,
        cadastro_contato_endereco_completo=cand.cadastro_contato_endereco_completo,
        contato_endereco_atualizado_em=(
            cand.contato_endereco_atualizado_em.isoformat()
            if cand.contato_endereco_atualizado_em
            else ""
        ),
        possui_foto=cand.possui_foto,
        foto_sha256=cand.foto_sha256,
        possui_documento_foto=cand.possui_documento_foto,
        doc_identidade_tipo=cand.doc_identidade_tipo,
        doc_identidade_sha256=cand.doc_identidade_sha256,
        cadastro_verificado=cand.cadastro_verificado,
        verificado_em=cand.verificado_em.isoformat() if cand.verificado_em else "",
    )


def _serialize_inscricao(insc: Inscricao) -> MinhaInscricaoOut:
    cobranca_obj = insc.cobrancas.filter(archived_at__isnull=True).order_by("-created_at").first()
    cobranca_out = None
    if cobranca_obj is not None:
        cobranca_out = CobrancaResumoOut(
            nosso_numero=cobranca_obj.nosso_numero,
            txid_pix=cobranca_obj.txid_pix,
            metodo=cobranca_obj.metodo,
            valor_nominal=cobranca_obj.valor_nominal,
            status=cobranca_obj.status,
            vencimento_em=cobranca_obj.vencimento_em.isoformat(),
            observacao_conciliacao=cobranca_obj.observacao_conciliacao,
        )

    isencao_status = ""
    if hasattr(insc, "solicitacao_isencao") and insc.solicitacao_isencao is not None:
        isencao_status = insc.solicitacao_isencao.status

    docs_list = list(insc.documentos.filter(archived_at__isnull=True).order_by("-created_at"))
    tem_comp_pagamento = any(
        d.categoria == CategoriaDocumento.COMPROVANTE_PAGAMENTO for d in docs_list
    )

    return MinhaInscricaoOut(
        id=str(insc.pk),
        protocolo=insc.protocolo,
        certame_codigo=insc.certame.codigo,
        certame_slug=insc.certame.slug,
        certame_titulo=insc.certame.titulo,
        orgao_sigla=insc.certame.orgao.sigla,
        cargo_codigo=insc.cargo.codigo,
        cargo_nome=insc.cargo.nome,
        taxa_inscricao=insc.cargo.taxa_inscricao,
        modalidade_solicitada=insc.modalidade_solicitada,
        status=insc.status,
        edital_visivel_externamente=bool(insc.certame.visivel_externamente),
        comprovante_pagamento_enviado=tem_comp_pagamento,
        isencao_status=isencao_status,
        exige_titulos_na_inscricao=insc.certame.exige_titulos_na_inscricao,
        metodos_pagamento_aceitos=list(
            insc.certame.metodos_pagamento_aceitos or ["PIX", "BOLETO"]
        ),
        cci_sha256=insc.cci_sha256,
        created_at=insc.created_at.isoformat(),
        cobranca=cobranca_out,
        documentos=[
            DocumentoEnviadoOut(
                id=str(d.pk),
                categoria=d.categoria,
                categoria_label=d.get_categoria_display(),
                content_type=d.content_type,
                tamanho_bytes=d.tamanho_bytes,
                arquivo_sha256=d.arquivo_sha256,
                created_at=d.created_at.isoformat(),
            )
            for d in docs_list
        ],
    )


NOME_CAIXA_ALTA_RE = re.compile(r"^[A-ZÀ-ÖØ-Ý' -]+$")


def _validar_nome_caixa_alta(valor: str, *, campo: str, exigir_sobrenome: bool) -> str:
    normalizado = " ".join((valor or "").split()).upper()
    if not normalizado:
        if exigir_sobrenome:
            raise HttpError(422, f"O campo {campo} é obrigatório.")
        return ""
    if not NOME_CAIXA_ALTA_RE.fullmatch(normalizado):
        raise HttpError(422, f"{campo} deve conter apenas letras e espaços (sem números).")
    if exigir_sobrenome and (len(normalizado) < 5 or " " not in normalizado):
        raise HttpError(422, "Informe seu nome civil completo (nome e sobrenome).")
    return normalizado


@router.post("/auth/cadastro", response={201: CandidatoAuthOut}, auth=None)
@transaction.atomic
def cadastrar_candidato(request: HttpRequest, payload: CandidatoCadastroIn):
    nome = _validar_nome_caixa_alta(
        payload.nome_completo,
        campo="Nome Civil Completo",
        exigir_sobrenome=True,
    )
    nome_social_norm = _validar_nome_caixa_alta(
        payload.nome_social,
        campo="Nome Social",
        exigir_sobrenome=False,
    )

    try:
        clean_cpf = validate_cpf_digits(payload.cpf)
    except ValueError as exc:
        raise HttpError(422, str(exc)) from exc

    email_norm = payload.email.strip().lower()
    if "@" not in email_norm or "." not in email_norm.split("@")[-1]:
        raise HttpError(422, "Informe um endereço de e-mail válido.")

    if len(payload.senha) < 8:
        raise HttpError(422, "A senha deve possuir no mínimo 8 caracteres.")

    try:
        dados_contato_endereco = CandidatoContatoEnderecoValidator.validate(
            telefone_principal=payload.telefone_principal,
            telefone_secundario=payload.telefone_secundario,
            cep=payload.cep,
            logradouro=payload.logradouro,
            numero=payload.numero,
            complemento=payload.complemento,
            bairro=payload.bairro,
            cidade=payload.cidade,
            uf=payload.uf,
        )
    except ValueError as exc:
        raise HttpError(422, str(exc)) from exc

    hoje = timezone.localdate()
    idade_anos = hoje.year - payload.data_nascimento.year - (
        (hoje.month, hoje.day) < (payload.data_nascimento.month, payload.data_nascimento.day)
    )
    if payload.data_nascimento >= hoje or idade_anos < 14 or idade_anos > 115:
        raise HttpError(
            422,
            "Informe uma data de nascimento válida (idade mínima de 14 anos para cadastro).",
        )

    cpf_digest = hash_cpf_lookup(clean_cpf)
    if CandidatoProfile.objects.filter(cpf_hash=cpf_digest).exists():
        raise HttpError(409, "Já existe cadastro ativo para o CPF informado. Faça login.")

    if CandidatoProfile.objects.filter(email=email_norm).exists():
        raise HttpError(409, "Já existe cadastro utilizando este endereço de e-mail.")

    username = f"cand_{uuid.uuid4().hex[:16]}"
    user = User.objects.create_user(
        username=username,
        email=email_norm,
        password=payload.senha,
    )
    grupo_cand, _ = Group.objects.get_or_create(name=SystemRole.CANDIDATO)
    user.groups.add(grupo_cand)

    RoleAssignment.objects.create(
        user=user,
        role=SystemRole.CANDIDATO,
        mfa_enforced=False,
        assigned_by_id="system:self_registration",
    )

    perfil = CandidatoProfile.criar_com_cpf(
        user=user,
        nome_completo=nome,
        nome_social=nome_social_norm,
        cpf=clean_cpf,
        email=email_norm,
        data_nascimento=payload.data_nascimento,
        contato_endereco=dados_contato_endereco,
    )

    AuditLogEntry.objects.create(
        actor_id=f"cand:{perfil.pk}",
        actor_role=SystemRole.CANDIDATO,
        action="CANDIDATE_ACCOUNT_REGISTERED",
        entity_type="CandidatoProfile",
        entity_id=str(perfil.pk),
        diff_payload={
            "cpf_mascarado": perfil.cpf_mascarado,
            "uf": dados_contato_endereco.uf,
            "cidade": dados_contato_endereco.cidade,
            "contato_endereco_completo": True,
        },
    )

    token = issue_candidate_session_token(perfil)
    return Status(
        201,
        CandidatoAuthOut(
            token=token,
            expires_in_seconds=28800,
            candidato=_serialize_perfil(perfil),
        ),
    )


@router.post("/auth/login", response=CandidatoAuthOut, auth=None)
def autenticar_candidato(request: HttpRequest, payload: CandidatoLoginIn):
    ident = payload.identificador.strip()
    perfil: CandidatoProfile | None = None

    if "@" in ident:
        perfil = (
            CandidatoProfile.objects.select_related("user")
            .filter(email=ident.lower(), archived_at__isnull=True, anonymized_at__isnull=True)
            .first()
        )
    else:
        digits = only_digits(ident)
        if len(digits) == 11:
            try:
                cpf_digest = hash_cpf_lookup(digits)
                perfil = (
                    CandidatoProfile.objects.select_related("user")
                    .filter(
                        cpf_hash=cpf_digest,
                        archived_at__isnull=True,
                        anonymized_at__isnull=True,
                    )
                    .first()
                )
            except ValueError:
                perfil = None

    if (
        perfil is None
        or perfil.user is None
        or not perfil.user.is_active
        or not perfil.user.check_password(payload.senha)
    ):
        raise HttpError(401, "CPF/e-mail ou senha inválidos.")

    AuditLogEntry.objects.create(
        actor_id=f"cand:{perfil.pk}",
        actor_role=SystemRole.CANDIDATO,
        action="CANDIDATE_AUTHENTICATED",
        entity_type="CandidatoProfile",
        entity_id=str(perfil.pk),
        diff_payload={"cpf_mascarado": perfil.cpf_mascarado},
    )

    token = issue_candidate_session_token(perfil)
    return CandidatoAuthOut(
        token=token,
        expires_in_seconds=28800,
        candidato=_serialize_perfil(perfil),
    )


@router.get("/editais-abertos", response=list[EditalAbertoCandidatoOut], auth=None)
def listar_editais_com_inscricoes_abertas(request: HttpRequest):
    certames = (
        Certame.objects.select_related("orgao")
        .filter(
            status=CertameStatus.INSCRICOES_ABERTAS,
            visivel_externamente=True,
            archived_at__isnull=True,
        )
        .order_by("-publicado_em", "-created_at")
    )
    saida: list[EditalAbertoCandidatoOut] = []
    now = timezone.now()

    for certame in certames:
        etapa = (
            EtapaCronograma.objects.filter(
                certame=certame,
                codigo_etapa="INSCRICAO",
                superseded_by__isnull=True,
                archived_at__isnull=True,
                publicada=True,
            )
            .order_by("-inicio_em")
            .first()
        )
        if etapa is None or not etapa.is_open(now):
            continue

        cargos = certame.cargos.filter(archived_at__isnull=True).order_by("codigo")
        saida.append(
            EditalAbertoCandidatoOut(
                codigo=certame.codigo,
                slug=certame.slug,
                titulo=certame.titulo,
                orgao_nome=certame.orgao.nome,
                orgao_sigla=certame.orgao.sigla,
                numero_edital=certame.numero_edital,
                modalidade_certame=certame.modalidade_certame,
                metodos_pagamento_aceitos=list(
                    certame.metodos_pagamento_aceitos or ["PIX", "BOLETO"]
                ),
                exige_titulos_na_inscricao=certame.exige_titulos_na_inscricao,
                contato_oficial_email=certame.contato_oficial_email,
                inscricoes_ate=etapa.fim_em.isoformat(),
                cargos=[
                    CargoDisponivelOut(
                        codigo=cg.codigo,
                        nome=cg.nome,
                        escolaridade=cg.escolaridade,
                        carga_horaria=cg.carga_horaria,
                        remuneracao_inicial=cg.remuneracao_inicial,
                        taxa_inscricao=cg.taxa_inscricao,
                        vagas_imediatas=cg.vagas_imediatas,
                        cadastro_reserva=cg.cadastro_reserva,
                    )
                    for cg in cargos
                ],
            )
        )
    return saida


@router.get("/me", response=CandidatoPainelOut, auth=candidato_auth)
def obter_painel_do_candidato(request: HttpRequest):
    candidato: CandidatoProfile = request.auth
    inscricoes = (
        Inscricao.objects.select_related(
            "certame",
            "certame__orgao",
            "cargo",
            "solicitacao_isencao",
        )
        .prefetch_related("cobrancas", "documentos")
        .filter(candidato=candidato, archived_at__isnull=True)
        .order_by("-created_at")
    )
    return CandidatoPainelOut(
        candidato=_serialize_perfil(candidato),
        inscricoes=[_serialize_inscricao(i) for i in inscricoes],
    )


@router.put("/me/contato-endereco", response=CandidatoPerfilOut, auth=candidato_auth)
@transaction.atomic
def atualizar_meu_contato_endereco(
    request: HttpRequest,
    payload: CandidatoContatoEnderecoIn,
):
    """Completa ou atualiza endereço residencial e telefones do candidato (Fernet + LGPD)."""
    candidato: CandidatoProfile = request.auth
    try:
        dados = CandidatoContatoEnderecoValidator.validate(
            telefone_principal=payload.telefone_principal,
            telefone_secundario=payload.telefone_secundario,
            cep=payload.cep,
            logradouro=payload.logradouro,
            numero=payload.numero,
            complemento=payload.complemento,
            bairro=payload.bairro,
            cidade=payload.cidade,
            uf=payload.uf,
        )
    except ValueError as exc:
        raise HttpError(422, str(exc)) from exc

    candidato.aplicar_contato_endereco(
        dados,
        salvar=True,
        registrar_auditoria=True,
        actor_id=f"cand:{candidato.pk}",
    )
    return _serialize_perfil(candidato)


@router.post("/me/verificacao/foto", response=CandidatoPerfilOut, auth=candidato_auth)
def enviar_foto_verificacao_candidato(
    request: HttpRequest,
    arquivo: UploadedFile = File(...),  # noqa: B008
):
    """Recebe foto PNG/JPEG do candidato e armazena em `s2-docs-private`."""
    candidato: CandidatoProfile = request.auth
    try:
        candidato.salvar_foto_verificacao(file_bytes=arquivo.read())
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc
    return _serialize_perfil(candidato)


@router.get("/me/verificacao/foto", auth=candidato_auth)
def obter_minha_foto_verificacao(request: HttpRequest):
    """Stream privado da foto do próprio candidato autenticado (anti-IDOR)."""
    candidato: CandidatoProfile = request.auth
    if not candidato.possui_foto:
        raise HttpError(404, "Candidato ainda não enviou foto de identificação.")
    try:
        with default_storage.open(candidato.foto_storage_key, "rb") as fp:
            img_bytes = fp.read()
    except OSError as exc:
        raise HttpError(404, "Foto não localizada no armazenamento privado.") from exc

    resp = HttpResponse(img_bytes, content_type=candidato.foto_content_type or "image/jpeg")
    resp["Cache-Control"] = "private, no-store, max-age=0"
    resp["X-Content-Type-Options"] = "nosniff"
    return resp


@router.post("/me/verificacao/documento", response=CandidatoPerfilOut, auth=candidato_auth)
def enviar_documento_com_foto_candidato(
    request: HttpRequest,
    tipo_documento: str = Form("RG_CIN"),  # noqa: B008
    arquivo: UploadedFile = File(...),  # noqa: B008
):
    """Recebe documento oficial com foto (PDF/PNG/JPEG) e armazena em `s2-docs-private`."""
    candidato: CandidatoProfile = request.auth
    try:
        candidato.salvar_documento_com_foto(
            file_bytes=arquivo.read(),
            tipo_documento=tipo_documento,
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc
    return _serialize_perfil(candidato)


@router.get("/me/verificacao/documento", auth=candidato_auth)
@transaction.atomic
def visualizar_meu_documento_com_foto(request: HttpRequest):
    """Stream privado e auditado do documento oficial com foto para conferência do titular."""
    candidato: CandidatoProfile = request.auth
    if not candidato.possui_documento_foto:
        raise HttpError(404, "Documento oficial com foto ainda não enviado.")
    try:
        with default_storage.open(candidato.doc_identidade_storage_key, "rb") as fp:
            doc_bytes = fp.read()
    except OSError as exc:
        raise HttpError(404, "Documento não localizado no armazenamento privado.") from exc

    AuditLogEntry.objects.create(
        actor_id=f"cand:{candidato.pk}",
        actor_role=SystemRole.CANDIDATO,
        action="DOCUMENT_ACCESSED",
        entity_type="CandidatoProfile",
        entity_id=str(candidato.pk),
        after_hash=candidato.doc_identidade_sha256,
        diff_payload={"categoria": "DOC_IDENTIDADE_VERIFICACAO"},
    )
    mime = candidato.doc_identidade_content_type or "application/pdf"
    ext = "pdf" if mime == "application/pdf" else ("png" if mime == "image/png" else "jpg")
    resp = HttpResponse(doc_bytes, content_type=mime)
    resp["Content-Disposition"] = f'inline; filename="documento-identidade.{ext}"'
    resp["Cache-Control"] = "private, no-store, max-age=0"
    resp["X-Content-Type-Options"] = "nosniff"
    return resp


@router.delete("/me/verificacao/foto", response=CandidatoPerfilOut, auth=candidato_auth)
def remover_foto_verificacao_candidato(request: HttpRequest):
    """Remove foto de verificação do perfil do candidato mediante confirmação prévia."""
    candidato: CandidatoProfile = request.auth
    candidato.remover_artefato_verificacao(alvo="foto")
    return _serialize_perfil(candidato)


@router.delete("/me/verificacao/documento", response=CandidatoPerfilOut, auth=candidato_auth)
def remover_documento_verificacao_candidato(request: HttpRequest):
    """Remove documento com foto de verificação do perfil do candidato mediante confirmação."""
    candidato: CandidatoProfile = request.auth
    candidato.remover_artefato_verificacao(alvo="documento")
    return _serialize_perfil(candidato)


def _resolver_metodo_pagamento(certame: Certame, preferido: str) -> str:
    aceitos = [
        m.upper()
        for m in (certame.metodos_pagamento_aceitos or ["PIX", "BOLETO"])
        if m.upper() in MetodoPagamento.values
    ] or [MetodoPagamento.BOLETO]

    pref = (preferido or "").strip().upper()
    if pref and pref in aceitos:
        return pref
    if MetodoPagamento.PIX in aceitos:
        return MetodoPagamento.PIX
    return aceitos[0]


@router.post("/me/inscrever", response={201: MinhaInscricaoOut}, auth=candidato_auth)
@transaction.atomic
def criar_inscricao_do_candidato(request: HttpRequest, payload: NovaInscricaoIn):
    candidato: CandidatoProfile = request.auth

    if not candidato.cadastro_contato_endereco_completo:
        raise HttpError(
            422,
            "Antes de concluir sua inscrição, preencha obrigatoriamente seus dados de Endereço "
            "Residencial e Telefone de Contato na Área do Candidato.",
        )

    if not payload.declaracao_veracidade:
        raise HttpError(
            422,
            "É obrigatório declarar ciência e concordância com as normas do edital.",
        )

    certame = get_object_or_404(
        Certame.objects.select_related("orgao"),
        slug=payload.certame_slug,
        archived_at__isnull=True,
    )
    if not certame.visivel_externamente:
        raise HttpError(
            422,
            "Este edital encontra-se temporariamente indisponível para novas inscrições.",
        )
    cargo = get_object_or_404(
        Cargo,
        certame=certame,
        codigo=payload.cargo_codigo,
        archived_at__isnull=True,
    )

    if Inscricao.objects.filter(
        certame=certame,
        cargo=cargo,
        candidato=candidato,
        archived_at__isnull=True,
    ).exists():
        raise HttpError(
            409,
            f"Você já possui inscrição ativa para o cargo {cargo.nome} neste certame.",
        )

    if payload.solicitar_isencao and not payload.hipotese_isencao.strip():
        raise HttpError(422, "Selecione a hipótese legal para solicitação de isenção de taxa.")

    if payload.solicitar_atendimento_especial and not payload.tipo_atendimento_especial.strip():
        raise HttpError(422, "Informe o recurso de acessibilidade/atendimento especial necessário.")

    try:
        inscricao = Inscricao.realizar_inscricao(
            certame=certame,
            cargo=cargo,
            candidato=candidato,
            modalidade_solicitada=payload.modalidade_solicitada,
            solicitar_isencao=payload.solicitar_isencao,
            respostas_formulario={"aceite_termos_edital": True},
            actor_id=f"cand:{candidato.pk}",
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    if payload.solicitar_isencao:
        SolicitacaoIsencao.objects.create(
            inscricao=inscricao,
            hipotese_legal=payload.hipotese_isencao.strip(),
        )
    elif cargo.taxa_inscricao > Decimal("0.00"):
        etapa = (
            EtapaCronograma.objects.filter(
                certame=certame,
                codigo_etapa="INSCRICAO",
                superseded_by__isnull=True,
                archived_at__isnull=True,
            )
            .order_by("-fim_em")
            .first()
        )
        vencimento = (
            etapa.fim_em
            if etapa is not None
            else timezone.now() + timedelta(days=5)
        )
        metodo_cobranca = _resolver_metodo_pagamento(certame, payload.metodo_pagamento_escolhido)
        txid_val = (
            f"PIX{uuid.uuid4().hex[:20].upper()}"
            if metodo_cobranca == MetodoPagamento.PIX
            else ""
        )
        Cobranca.objects.create(
            inscricao=inscricao,
            nosso_numero=f"NN-{uuid.uuid4().hex[:12].upper()}",
            txid_pix=txid_val,
            metodo=metodo_cobranca,
            valor_nominal=cargo.taxa_inscricao,
            vencimento_em=vencimento,
        )

    if payload.solicitar_atendimento_especial:
        AtendimentoEspecializado.objects.create(
            inscricao=inscricao,
            tipo_recurso=payload.tipo_atendimento_especial.strip(),
            descricao_necessidade_encrypted=encrypt_sensitive_text(
                payload.descricao_atendimento_especial.strip()
            ),
        )

    inscricao_recarregada = (
        Inscricao.objects.select_related(
            "certame",
            "certame__orgao",
            "cargo",
            "solicitacao_isencao",
        )
        .prefetch_related("cobrancas", "documentos")
        .get(pk=inscricao.pk)
    )
    return Status(201, _serialize_inscricao(inscricao_recarregada))


@router.post(
    "/me/{inscricao_id}/documentos",
    response={201: DocumentoEnviadoOut},
    auth=candidato_auth,
)
@transaction.atomic
def anexar_documento_privado_candidato(
    request: HttpRequest,
    inscricao_id: str,
    categoria: str = Form(CategoriaDocumento.TITULOS),  # noqa: B008
    arquivo: UploadedFile = File(...),  # noqa: B008
):
    """Armazena PDF de Títulos, Isenção ou Laudo PcD exclusivamente em `s2-docs-private`."""
    candidato: CandidatoProfile = request.auth
    inscricao = get_object_or_404(
        Inscricao,
        pk=inscricao_id,
        candidato=candidato,
        archived_at__isnull=True,
    )
    cat_upper = categoria.strip().upper()
    if cat_upper not in CategoriaDocumento.values:
        raise HttpError(422, "Categoria documental inválida.")

    raw_bytes = arquivo.read()
    try:
        doc = DocumentoCandidato.armazenar_upload_privado(
            inscricao=inscricao,
            categoria=cat_upper,
            file_bytes=raw_bytes,
            actor_id=f"cand:{candidato.pk}",
            actor_role=SystemRole.CANDIDATO,
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    return Status(
        201,
        DocumentoEnviadoOut(
            id=str(doc.pk),
            categoria=doc.categoria,
            categoria_label=doc.get_categoria_display(),
            content_type=doc.content_type,
            tamanho_bytes=doc.tamanho_bytes,
            arquivo_sha256=doc.arquivo_sha256,
            created_at=doc.created_at.isoformat(),
        ),
    )


@router.get(
    "/me/{inscricao_id}/documentos/{doc_id}/abrir",
    auth=candidato_auth,
)
def visualizar_documento_da_minha_inscricao(
    request: HttpRequest,
    inscricao_id: str,
    doc_id: str,
):
    """Stream privado e auditado de documento enviado pelo próprio candidato (anti-IDOR)."""
    candidato: CandidatoProfile = request.auth
    doc = get_object_or_404(
        DocumentoCandidato.objects.select_related("inscricao"),
        pk=doc_id,
        inscricao_id=inscricao_id,
        archived_at__isnull=True,
    )
    try:
        raw_bytes = doc.ler_bytes_auditado(
            actor_id=f"cand:{candidato.pk}",
            actor_role=SystemRole.CANDIDATO,
            actor_candidato_id=candidato.pk,
        )
    except PermissionDenied as exc:
        raise HttpError(403, str(exc)) from exc
    except OSError as exc:
        raise HttpError(404, "Arquivo não localizado no cofre privado.") from exc

    mime = doc.content_type or "application/pdf"
    ext = "pdf" if mime == "application/pdf" else ("png" if mime == "image/png" else "jpg")
    resp = HttpResponse(raw_bytes, content_type=mime)
    resp["Content-Disposition"] = f'inline; filename="comprovante-{doc.categoria.lower()}.{ext}"'
    resp["Cache-Control"] = "private, no-store, max-age=0"
    resp["X-Content-Type-Options"] = "nosniff"
    return resp


@router.get("/protocolo/{protocolo}", response=InscricaoStatusOut, auth=None)
def consultar_protocolo_publico(request: HttpRequest, protocolo: str):
    insc = get_object_or_404(
        Inscricao.objects.select_related("certame", "cargo", "candidato"),
        protocolo=protocolo,
        archived_at__isnull=True,
    )
    return InscricaoStatusOut(
        protocolo=insc.protocolo,
        certame_codigo=insc.certame.codigo,
        cargo_codigo=insc.cargo.codigo,
        candidato_nome=insc.candidato.nome_exibicao,
        cpf_mascarado=insc.candidato.cpf_mascarado,
        modalidade_solicitada=insc.modalidade_solicitada,
        status=insc.status,
        cci_sha256=insc.cci_sha256,
    )
