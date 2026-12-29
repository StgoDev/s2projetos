import { cookies } from "next/headers";
import Link from "next/link";
import { InitialSuspendedNotice } from "@/components/SuspendedNotice";
import CandidatoAuthTabs from "./CandidatoAuthTabs";
import CandidatoLogoutButton from "./CandidatoLogoutButton";
import ConsultaProtocoloCard from "./ConsultaProtocoloCard";
import DadosCadastraisContatoEnderecoCard from "./DadosCadastraisContatoEnderecoCard";
import DocumentoUploadBox from "./DocumentoUploadBox";
import SelecionarEditalVisitanteButton from "./SelecionarEditalVisitanteButton";
import VerificacaoCandidatoCard from "./VerificacaoCandidatoCard";

export const dynamic = "force-dynamic";

const SESSION_COOKIE = "s2_candidato_session";

interface CandidatoPerfil {
  id: string;
  nome_exibicao: string;
  nome_completo: string;
  nome_social: string;
  cpf_mascarado: string;
  email: string;
  data_nascimento: string;
  telefone_principal?: string;
  telefone_secundario?: string;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  cadastro_contato_endereco_completo?: boolean;
  possui_foto: boolean;
  foto_sha256: string;
  possui_documento_foto: boolean;
  doc_identidade_tipo: string;
  doc_identidade_sha256: string;
  cadastro_verificado: boolean;
  verificado_em: string;
}

interface CobrancaResumo {
  nosso_numero: string;
  txid_pix: string;
  metodo: string;
  valor_nominal: string;
  status: string;
  vencimento_em: string;
  observacao_conciliacao?: string;
}

interface DocumentoEnviado {
  id: string;
  categoria: string;
  categoria_label?: string;
  content_type?: string;
  tamanho_bytes: number;
  arquivo_sha256: string;
  created_at: string;
}

interface MinhaInscricao {
  id: string;
  protocolo: string;
  certame_codigo: string;
  certame_slug: string;
  certame_titulo: string;
  orgao_sigla: string;
  cargo_codigo: string;
  cargo_nome: string;
  taxa_inscricao: string;
  modalidade_solicitada: string;
  status: string;
  edital_visivel_externamente?: boolean;
  comprovante_pagamento_enviado?: boolean;
  isencao_status: string;
  exige_titulos_na_inscricao: boolean;
  metodos_pagamento_aceitos: string[];
  cci_sha256: string;
  created_at: string;
  cobranca: CobrancaResumo | null;
  documentos: DocumentoEnviado[];
}

interface PainelCandidatoResponse {
  candidato: CandidatoPerfil;
  inscricoes: MinhaInscricao[];
}

interface EditalAberto {
  codigo: string;
  slug: string;
  titulo: string;
  orgao_nome: string;
  orgao_sigla: string;
  numero_edital: string;
  metodos_pagamento_aceitos: string[];
  exige_titulos_na_inscricao: boolean;
  inscricoes_ate: string;
  cargos: {
    codigo: string;
    nome: string;
    escolaridade: string;
    carga_horaria: string;
    remuneracao_inicial: string;
    taxa_inscricao: string;
    vagas_imediatas: number;
    cadastro_reserva: number;
  }[];
}

interface ProtocoloPublico {
  protocolo: string;
  certame_codigo: string;
  cargo_codigo: string;
  candidato_nome: string;
  cpf_mascarado: string;
  modalidade_solicitada: string;
  status: string;
  cci_sha256: string;
}

async function carregarPainelAutenticado(token: string): Promise<PainelCandidatoResponse | null> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const resp = await fetch(`${baseUrl}/inscricoes/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!resp.ok) {
      return null;
    }
    return (await resp.json()) as PainelCandidatoResponse;
  } catch {
    return null;
  }
}

async function carregarEditaisAbertos(): Promise<EditalAberto[]> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const resp = await fetch(`${baseUrl}/inscricoes/editais-abertos`, {
      cache: "no-store",
    });
    if (!resp.ok) {
      return [];
    }
    return (await resp.json()) as EditalAberto[];
  } catch {
    return [];
  }
}

async function buscarProtocoloRapido(protocolo: string): Promise<ProtocoloPublico | null> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const resp = await fetch(
      `${baseUrl}/inscricoes/protocolo/${encodeURIComponent(protocolo.trim())}`,
      { cache: "no-store" }
    );
    if (!resp.ok) {
      return null;
    }
    return (await resp.json()) as ProtocoloPublico;
  } catch {
    return null;
  }
}

function formatarDataNascimentoBr(isoDate: string): string {
  const parts = (isoDate || "").split("-");
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

function obterIniciaisCandidato(nome: string): string {
  const tokens = (nome || "")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 1 && !["DE", "DA", "DO", "DAS", "DOS"].includes(t));
  if (tokens.length === 0) return "S2";
  if (tokens.length === 1) return tokens[0].slice(0, 2).toUpperCase();
  return `${tokens[0][0]}${tokens[tokens.length - 1][0]}`.toUpperCase();
}

export default async function CandidatoPortalPage({
  searchParams,
}: {
  searchParams: Promise<{
    protocolo?: string;
    novo_protocolo?: string;
    inscrever?: string;
    completar_cadastro?: string;
    destino_inscricao?: string;
  }>;
}) {
  const params = await searchParams;
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value || "";

  const [painel, editaisAbertos, protocoloConsultado] = await Promise.all([
    token ? carregarPainelAutenticado(token) : Promise.resolve(null),
    carregarEditaisAbertos(),
    params.protocolo ? buscarProtocoloRapido(params.protocolo) : Promise.resolve(null),
  ]);

  if (!painel) {
    const editalSelecionadoObj = params.inscrever
      ? editaisAbertos.find((ed) => ed.slug === params.inscrever)
      : undefined;
    const editalSelecionadoLabel = editalSelecionadoObj
      ? `${editalSelecionadoObj.orgao_sigla} — Edital nº ${editalSelecionadoObj.numero_edital} (${editalSelecionadoObj.titulo})`
      : params.inscrever;

    return (
      <section aria-labelledby="titulo-area-candidato">
        <div className="section-header">
          <span className="section-eyebrow">Portal do Candidato</span>
          <h1 id="titulo-area-candidato" className="section-title">
            Cadastro, Inscrições e Acompanhamento
          </h1>
          <p className="section-lead">
            Crie seu cadastro único ou acesse sua conta para se inscrever nos editais abertos,
            emitir boleto/pagamento, anexar Prova de Títulos e acompanhar seus protocolos.
          </p>
        </div>

        <CandidatoAuthTabs
          inscreverSlug={params.inscrever}
          inscreverEditalLabel={editalSelecionadoLabel}
        />

        {/* Editais Abertos visíveis para incentivar inscrição */}
        <section className="section-block" aria-labelledby="abertos-visitante-heading">
          <h2 id="abertos-visitante-heading" className="section-title">
            Editais com Inscrições Abertas Agora ({editaisAbertos.length})
          </h2>
          {editaisAbertos.map((ed) => (
            <article key={ed.codigo} className="card" aria-labelledby={`vis-${ed.codigo}`}>
              <div className="edital-card-header">
                <div>
                  <span className="badge-status">INSCRIÇÕES ABERTAS</span>{" "}
                  <strong>{ed.orgao_sigla}</strong> — Edital nº {ed.numero_edital}
                </div>
              </div>
              <h3 id={`vis-${ed.codigo}`} style={{ margin: "0.4rem 0" }}>
                {ed.titulo}
              </h3>
              <p style={{ margin: "0 0 0.75rem" }}>
                <strong>Cargos disponíveis ({ed.cargos.length}):</strong>{" "}
                {ed.cargos.map((c) => `${c.nome} (R$ ${c.taxa_inscricao})`).join(" • ")}
              </p>
              <div className="edital-actions">
                <SelecionarEditalVisitanteButton
                  slug={ed.slug}
                  editalLabel={`${ed.orgao_sigla} — Edital nº ${ed.numero_edital} (${ed.titulo})`}
                />
                <Link href={`/editais/${ed.slug}`} className="btn-outline-brand">
                  Ler Edital e Baixar PDF
                </Link>
              </div>
            </article>
          ))}
        </section>

        {/* Consulta rápida assíncrona sem login por número de protocolo (Zero Reload) */}
        <ConsultaProtocoloCard
          initialProtocolo={params.protocolo || ""}
          initialResultado={protocoloConsultado}
          hasEnrollmentIntent={Boolean(params.inscrever)}
        />
      </section>
    );
  }

  const { candidato, inscricoes } = painel;
  const dataNascBr = formatarDataNascimentoBr(candidato.data_nascimento);

  return (
    <section aria-labelledby="painel-logado-heading">
      <div className="candidate-banner">
        <div className="candidate-banner-identity">
          <div
            className="candidate-avatar-frame"
            aria-label={
              candidato.possui_foto
                ? `Foto cadastrada de ${candidato.nome_exibicao}`
                : `Iniciais de ${candidato.nome_exibicao}`
            }
          >
            {candidato.possui_foto ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={`/api/candidato/verificacao/foto?v=${candidato.foto_sha256.slice(0, 12)}`}
                alt={`Foto de ${candidato.nome_exibicao}`}
                className="candidate-avatar-img"
              />
            ) : (
              <span className="candidate-avatar-initials" aria-hidden="true">
                {obterIniciaisCandidato(candidato.nome_exibicao)}
              </span>
            )}
          </div>

          <div>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "0.5rem",
                marginBottom: "0.4rem",
              }}
            >
              <span className="hero-tag" style={{ marginBottom: 0 }}>
                Sessão Autenticada Segura
              </span>
              {candidato.cadastro_verificado ? (
                <span className="candidate-verified-pill">✓ Candidato Verificado</span>
              ) : (
                <span className="candidate-pending-pill">Verificação Pendente</span>
              )}
            </div>

            <h1 id="painel-logado-heading" style={{ margin: "0 0 0.25rem", fontSize: "1.65rem" }}>
              Olá, {candidato.nome_exibicao}
            </h1>
            <p style={{ margin: 0, color: "#e2e8f0", fontSize: "0.95rem" }}>
              CPF: <code>{candidato.cpf_mascarado}</code> • Nascimento:{" "}
              <strong>{dataNascBr}</strong> • E-mail: {candidato.email}
              {candidato.telefone_principal ? (
                <>
                  {" "}
                  • Celular: <strong>{candidato.telefone_principal}</strong>
                </>
              ) : null}
              {candidato.cidade && candidato.uf ? (
                <>
                  {" "}
                  • {candidato.cidade}/{candidato.uf}
                </>
              ) : null}
            </p>
          </div>
        </div>
        <CandidatoLogoutButton />
      </div>

      <DadosCadastraisContatoEnderecoCard
        initialData={{
          telefone_principal: candidato.telefone_principal || "",
          telefone_secundario: candidato.telefone_secundario || "",
          cep: candidato.cep || "",
          logradouro: candidato.logradouro || "",
          numero: candidato.numero || "",
          complemento: candidato.complemento || "",
          bairro: candidato.bairro || "",
          cidade: candidato.cidade || "",
          uf: candidato.uf || "PI",
        }}
        cadastroCompleto={Boolean(candidato.cadastro_contato_endereco_completo)}
        forcarAvisoInicial={params.completar_cadastro === "1"}
        destinoInscricaoSlug={params.destino_inscricao || ""}
      />

      <VerificacaoCandidatoCard
        possuiFoto={candidato.possui_foto}
        fotoSha256={candidato.foto_sha256}
        possuiDocumentoFoto={candidato.possui_documento_foto}
        docIdentidadeTipo={candidato.doc_identidade_tipo}
        docIdentidadeSha256={candidato.doc_identidade_sha256}
        cadastroVerificado={candidato.cadastro_verificado}
        dataNascimentoFormatada={dataNascBr}
      />

      {params.novo_protocolo ? (
        <InitialSuspendedNotice
          severity="SUCCESS"
          title="Inscrição registrada com sucesso!"
          message={`Seu protocolo oficial auditável é ${params.novo_protocolo}.`}
          guidance="Confira abaixo no cartão da sua inscrição os detalhes de pagamento/isenção e o campo para anexar comprovantes ou documentos."
          clearUrlParamsOnDismiss={["novo_protocolo"]}
        />
      ) : null}

      {/* Seção 1: Acompanhamento das Inscrições do Candidato */}
      <section id="minhas-inscricoes" aria-labelledby="minhas-inscricoes-heading">
        <div className="section-header">
          <span className="section-eyebrow">Acompanhamento Individual</span>
          <h2 id="minhas-inscricoes-heading" className="section-title">
            Minhas Inscrições ({inscricoes.length})
          </h2>
          <p className="section-lead">
            Acompanhe o status da sua inscrição, boleto/pagamento, análise de isenção e documentos
            anexados em cofre privado.
          </p>
        </div>

        {inscricoes.length === 0 ? (
          <div className="card" role="status">
            <p style={{ margin: 0 }}>
              Você ainda não realizou nenhuma inscrição. Escolha um dos{" "}
              <a href="#editais-disponiveis">editais com inscrições abertas abaixo</a> para se
              inscrever agora.
            </p>
          </div>
        ) : (
          inscricoes.map((insc) => {
            const aguardandoPag = insc.status === "AGUARDANDO_PAGAMENTO";
            const compEnviado = Boolean(insc.comprovante_pagamento_enviado);
            const statusLegivel =
              insc.status === "CONFIRMADA"
                ? "INSCRIÇÃO CONFIRMADA"
                : aguardandoPag && compEnviado
                  ? "COMPROVANTE EM CONFERÊNCIA FINANCEIRA"
                  : aguardandoPag
                    ? "AGUARDANDO PAGAMENTO"
                    : insc.status;

            return (
            <article key={insc.id} className="card" aria-labelledby={`insc-${insc.protocolo}`}>
              <div className="edital-card-header">
                <div>
                  <span
                    className={
                      insc.status === "CONFIRMADA" ? "badge-status" : "badge-warn"
                    }
                  >
                    {statusLegivel}
                  </span>{" "}
                  <strong>{insc.orgao_sigla}</strong> — {insc.certame_titulo}
                </div>
                <code>Protocolo: {insc.protocolo}</code>
              </div>

              <h3 id={`insc-${insc.protocolo}`} style={{ margin: "0.4rem 0 0.5rem" }}>
                Cargo: {insc.cargo_codigo} — {insc.cargo_nome}
              </h3>

              <p style={{ margin: "0 0 0.5rem" }}>
                <strong>Modalidade / Reserva Legal:</strong> {insc.modalidade_solicitada} •{" "}
                <strong>Taxa do Cargo:</strong> R$ {insc.taxa_inscricao}
              </p>

              {insc.isencao_status ? (
                <p style={{ margin: "0 0 0.5rem" }}>
                  <strong>Solicitação de Isenção:</strong> <code>{insc.isencao_status}</code>
                </p>
              ) : null}

              {insc.cobranca ? (
                <div
                  style={{
                    background: "var(--bg-alt)",
                    padding: "0.85rem 1rem",
                    borderRadius: "8px",
                    marginTop: "0.75rem",
                  }}
                >
                  <strong>Dados para Pagamento ({insc.cobranca.metodo}):</strong> Situação{" "}
                  <code>
                    {insc.cobranca.status === "PAGA"
                      ? "PAGA / HOMOLOGADA"
                      : compEnviado
                        ? "COMPROVANTE RECEBIDO — EM ANÁLISE"
                        : insc.cobranca.status}
                  </code>{" "}
                  • Valor: R$ {insc.cobranca.valor_nominal} • Nosso Número (Boleto):{" "}
                  <code>{insc.cobranca.nosso_numero}</code>
                  {insc.cobranca.txid_pix ? (
                    <>
                      {" "}
                      • Identificador PIX: <code>{insc.cobranca.txid_pix}</code>
                    </>
                  ) : null}
                  {aguardandoPag && !compEnviado ? (
                    <div className="form-hint" style={{ marginTop: "0.4rem", color: "#075985", fontWeight: 600 }}>
                      Já realizou o pagamento? Anexe abaixo o comprovante (PDF, PNG ou JPG) para
                      agilizar a conferência pela equipe financeira.
                    </div>
                  ) : null}
                  {insc.cobranca.observacao_conciliacao ? (
                    <div
                      className="form-hint"
                      style={{
                        marginTop: "0.45rem",
                        padding: "0.45rem 0.65rem",
                        borderRadius: "6px",
                        background:
                          insc.cobranca.status === "PAGA" ? "#dcfce7" : "#fef2f2",
                        color:
                          insc.cobranca.status === "PAGA" ? "#14532d" : "#991b1b",
                        fontWeight: 600,
                      }}
                    >
                      {insc.cobranca.observacao_conciliacao}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {insc.documentos && insc.documentos.length > 0 ? (
                <div style={{ marginTop: "0.85rem" }}>
                  <strong>Arquivos e Comprovantes Enviados ({insc.documentos.length}):</strong>
                  <ul
                    className="form-hint"
                    style={{
                      margin: "0.35rem 0 0",
                      paddingLeft: "1.15rem",
                      display: "grid",
                      gap: "0.35rem",
                    }}
                  >
                    {insc.documentos.map((d) => (
                      <li key={d.id}>
                        <strong>{d.categoria_label || d.categoria}</strong> (
                        {Math.max(1, Math.round(d.tamanho_bytes / 1024))} KB) • Código:{" "}
                        <code>{d.arquivo_sha256.slice(0, 16)}...</code>{" "}
                        <a
                          href={`/api/candidato/documentos/${encodeURIComponent(
                            insc.id
                          )}/${encodeURIComponent(d.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ fontWeight: 700, marginLeft: "0.35rem" }}
                        >
                          Abrir Arquivo ↗
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <DocumentoUploadBox
                inscricaoId={insc.id}
                exigeTitulos={insc.exige_titulos_na_inscricao}
                aguardandoPagamento={aguardandoPag}
                comprovanteEnviado={compEnviado}
              />

              <div className="edital-actions">
                {insc.edital_visivel_externamente !== false ? (
                  <Link href={`/editais/${insc.certame_slug}`} className="btn-outline-brand">
                    Ver Página, Cronograma e PDF do Edital
                  </Link>
                ) : (
                  <span className="badge-warn">
                    Página pública do edital em atualização temporária
                  </span>
                )}
              </div>
            </article>
            );
          })
        )}
      </section>

      {/* Seção 2: Editais com Inscrições Abertas para Nova Inscrição */}
      <section
        id="editais-disponiveis"
        className="section-block"
        aria-labelledby="disponiveis-heading"
      >
        <div className="section-header">
          <span className="section-eyebrow">Editais Abertos</span>
          <h2 id="disponiveis-heading" className="section-title">
            Certames Disponíveis para Inscrição ({editaisAbertos.length})
          </h2>
          <p className="section-lead">
            Inicie uma nova inscrição diretamente com seu cadastro validado.
          </p>
        </div>

        {editaisAbertos.length === 0 ? (
          <div className="card">
            <p style={{ margin: 0 }}>Não há editais em janela aberta de inscrição neste momento.</p>
          </div>
        ) : (
          editaisAbertos.map((ed) => (
            <article key={ed.codigo} className="card" aria-labelledby={`disp-${ed.codigo}`}>
              <div className="edital-card-header">
                <div>
                  <span className="badge-status">INSCRIÇÕES ABERTAS</span>{" "}
                  <strong>{ed.orgao_sigla}</strong> — Edital nº {ed.numero_edital}
                </div>
              </div>

              <h3 id={`disp-${ed.codigo}`} style={{ margin: "0.4rem 0 0.5rem" }}>
                {ed.titulo}
              </h3>

              <p style={{ margin: "0 0 0.5rem" }}>
                <strong>Órgão:</strong> {ed.orgao_nome} • <strong>Pagamento:</strong>{" "}
                <code>{(ed.metodos_pagamento_aceitos || ["BOLETO"]).join(" / ")}</code>
              </p>
              <p style={{ margin: "0 0 0.75rem" }}>
                <strong>Cargos ({ed.cargos.length}):</strong>{" "}
                {ed.cargos
                  .map(
                    (c) =>
                      `${c.codigo} - ${c.nome} (${c.vagas_imediatas} vagas + CR | Taxa R$ ${c.taxa_inscricao})`
                  )
                  .join(" • ")}
              </p>

              <div className="edital-actions">
                <Link
                  href={`/candidato/inscrever/${encodeURIComponent(ed.slug)}`}
                  className="btn-solid-brand"
                >
                  Preencher Formulário de Inscrição
                </Link>
                <Link href={`/editais/${ed.slug}`} className="btn-outline-brand">
                  Consultar Edital e Baixar PDF
                </Link>
              </div>
            </article>
          ))
        )}
      </section>
    </section>
  );
}
