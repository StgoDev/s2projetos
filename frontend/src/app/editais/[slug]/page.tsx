import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import EditalSsrPreviewBar from "@/components/EditalSsrPreviewBar";
import ResponsiveTable from "@/components/ResponsiveTable";
import { getStaffToken } from "@/lib/gestao-auth";

interface PublicCargo {
  codigo: string;
  nome: string;
  escolaridade: string;
  carga_horaria: string;
  remuneracao_inicial: string;
  taxa_inscricao: string;
  vagas_imediatas: number;
  cadastro_reserva: number;
  possui_cadastro_reserva: boolean;
}

interface PublicEtapa {
  codigo_etapa: string;
  titulo: string;
  inicio_em: string;
  fim_em: string;
  aberta_agora: boolean;
}

interface PublicRetificacao {
  numero_sequencial: number;
  resumo_publico: string;
  pdf_sha256: string;
  publicada_em: string;
}

interface PublicCertameDetail {
  codigo: string;
  slug: string;
  titulo: string;
  orgao_nome: string;
  orgao_sigla: string;
  numero_edital: string;
  modalidade_certame: string;
  status: string;
  versao_vigente: number;
  validade_meses: number;
  metodos_pagamento_aceitos: string[];
  exige_titulos_na_inscricao: boolean;
  contato_oficial_email: string;
  edital_pdf_sha256: string;
  tem_pdf_oficial: boolean;
  cargos: PublicCargo[];
  cronograma: PublicEtapa[];
  retificacoes: PublicRetificacao[];
}

interface StaffPreviewCertameDetail extends PublicCertameDetail {
  visivel_externamente: boolean;
  ocultado_motivo: string;
  actor_id: string;
  permite_alternar_visibilidade: boolean;
  permite_homologar: boolean;
}

const STATUS_PUBLICO_LABELS: Record<string, string> = {
  RASCUNHO: "Rascunho em Pré-Visualização",
  PUBLICADO: "Edital Publicado",
  INSCRICOES_ABERTAS: "Inscrições Abertas",
  EM_AVALIACAO: "Em Fase de Avaliação",
  HOMOLOGADO: "Resultado Homologado",
  EM_CONVOCACAO: "Em Convocação",
  ENCERRADO: "Certame Encerrado",
  SUSPENSO: "Certame Suspenso",
};

function formatBrDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

async function fetchPublicEditalBySlug(slug: string): Promise<PublicCertameDetail | null> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const res = await fetch(`${baseUrl}/editais/${encodeURIComponent(slug)}`, {
      next: { revalidate: 30, tags: ["public-editais"] },
    });
    if (!res.ok) {
      return null;
    }
    return (await res.json()) as PublicCertameDetail;
  } catch {
    return null;
  }
}

async function fetchStaffPreviewEditalBySlug(
  slug: string,
  staffToken: string
): Promise<StaffPreviewCertameDetail | null> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const res = await fetch(
      `${baseUrl}/gestao/editais/preview-ssr/${encodeURIComponent(slug)}`,
      {
        headers: { Authorization: `Bearer ${staffToken}` },
        cache: "no-store",
      }
    );
    if (!res.ok) {
      return null;
    }
    return (await res.json()) as StaffPreviewCertameDetail;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const edital = await fetchPublicEditalBySlug(slug);
  if (!edital) {
    return {
      title: "Edital",
      robots: { index: false, follow: false },
    };
  }
  return {
    title: `${edital.titulo} (${edital.orgao_sigla})`,
    description: `Edital nº ${edital.numero_edital} — ${edital.orgao_nome}. Versão v${edital.versao_vigente} com hash SHA-256 oficial.`,
  };
}

export default async function EditalDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ preview?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const isPreviewRequested = sp.preview === "1";

  let staffPreview: StaffPreviewCertameDetail | null = null;
  let edital: PublicCertameDetail | null = null;

  if (isPreviewRequested) {
    const staffToken = await getStaffToken();
    if (staffToken) {
      staffPreview = await fetchStaffPreviewEditalBySlug(slug, staffToken);
      edital = staffPreview;
    }
  }

  // Visitantes externos (ou sem sessão administrativa válida) só enxergam editais liberados
  if (!edital) {
    edital = await fetchPublicEditalBySlug(slug);
  }

  if (!edital) {
    notFound();
  }

  const labelModalidade =
    edital.modalidade_certame === "PROCESSO_SELETIVO_SIMPLIFICADO"
      ? "Processo Seletivo Simplificado"
      : "Concurso Público";

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "GovernmentService",
    name: edital.titulo,
    serviceType: labelModalidade,
    provider: {
      "@type": "GovernmentOrganization",
      name: edital.orgao_nome,
    },
    identifier: edital.codigo,
  };

  const etapaInscricaoAberta = edital.cronograma.some(
    (et) => et.codigo_etapa === "INSCRICAO" && et.aberta_agora
  );
  const totalVagas = edital.cargos.reduce((acc, cg) => acc + cg.vagas_imediatas, 0);

  // Enquanto oculto do público externo, a prévia SSR usa o stream autenticado da Gestão Interna
  const usarPdfPreviewInterno = Boolean(
    staffPreview && (!staffPreview.visivel_externamente || staffPreview.status === "RASCUNHO")
  );
  const pdfHref = usarPdfPreviewInterno
    ? `/api/gestao/editais/pdf/${encodeURIComponent(edital.edital_pdf_sha256)}`
    : `/api/editais/${encodeURIComponent(edital.slug)}/pdf`;

  return (
    <article aria-labelledby="titulo-edital-detalhe">
      {!staffPreview ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      ) : null}

      {staffPreview ? (
        <EditalSsrPreviewBar
          codigo={staffPreview.codigo}
          slug={staffPreview.slug}
          titulo={staffPreview.titulo}
          orgaoSigla={staffPreview.orgao_sigla}
          numeroEdital={staffPreview.numero_edital}
          status={staffPreview.status}
          visivelExternamente={staffPreview.visivel_externamente}
          ocultadoMotivo={staffPreview.ocultado_motivo}
          actorId={staffPreview.actor_id}
          permiteAlternarVisibilidade={staffPreview.permite_alternar_visibilidade}
          permiteHomologar={staffPreview.permite_homologar}
        />
      ) : (
        <p>
          <Link href="/editais">← Voltar para a Central de Editais</Link>
        </p>
      )}

      <header className="card">
        <p>
          <span className="badge-status">
            {STATUS_PUBLICO_LABELS[edital.status] || edital.status}
          </span>{" "}
          <strong>{edital.orgao_sigla}</strong> — {labelModalidade} • Edital nº{" "}
          {edital.numero_edital} (
          {edital.versao_vigente > 1
            ? `Edição atualizada — Revisão nº ${edital.versao_vigente}`
            : "Publicação oficial vigente"}
          )
        </p>
        <h1 id="titulo-edital-detalhe">{edital.titulo}</h1>
        <p>
          <strong>Órgão Contratante:</strong> {edital.orgao_nome} •{" "}
          <strong>Oferta Total:</strong> {totalVagas} vagas imediatas + Cadastro Reserva •{" "}
          <strong>Validade:</strong> {edital.validade_meses} meses
        </p>
        <p>
          <strong>Forma(s) de Pagamento da Taxa:</strong>{" "}
          <code>{(edital.metodos_pagamento_aceitos || ["BOLETO"]).join(" / ")}</code>
          {edital.exige_titulos_na_inscricao
            ? " • Envio de Prova de Títulos (PDF único) exigido no ato da inscrição"
            : ""}
          {edital.contato_oficial_email
            ? ` • Contato oficial: ${edital.contato_oficial_email}`
            : ""}
        </p>
        <p>
          <strong>Hash SHA-256 Oficial do Edital Vigente:</strong>
          <code className="hash-box">{edital.edital_pdf_sha256}</code>
        </p>

        <div className="edital-actions">
          {edital.tem_pdf_oficial ? (
            <a
              href={pdfHref}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-outline-brand"
            >
              Baixar Edital Oficial em PDF
            </a>
          ) : null}

          {edital.status === "INSCRICOES_ABERTAS" &&
          etapaInscricaoAberta &&
          (!staffPreview || staffPreview.visivel_externamente) ? (
            <Link
              href={`/candidato/inscrever/${encodeURIComponent(edital.slug)}`}
              className="btn-solid-brand"
            >
              Fazer Inscrição neste Certame
            </Link>
          ) : null}

          <Link href="/candidato" className="btn-outline-brand">
            Área do Candidato / Protocolos
          </Link>
        </div>
      </header>

      <section className="card" aria-labelledby="secao-cargos">
        <h2 id="secao-cargos">Quadro de Cargos, Escolaridade, Vencimento e Vagas</h2>
        <ResponsiveTable ariaLabel={`Quadro de cargos do certame ${edital.codigo}`}>
          <table className="data-table data-table-stacked">
            <caption>Quadro oficial de cargos ofertados no certame {edital.codigo}</caption>
            <thead>
              <tr>
                <th scope="col">Código</th>
                <th scope="col">Cargo</th>
                <th scope="col">Escolaridade Mínima</th>
                <th scope="col">Jornada</th>
                <th scope="col">Vencimento (R$)</th>
                <th scope="col">Vagas</th>
                <th scope="col">Taxa (R$)</th>
              </tr>
            </thead>
            <tbody>
              {edital.cargos.map((cargo) => (
                <tr key={cargo.codigo}>
                  <td data-label="Código">
                    <strong>{cargo.codigo}</strong>
                  </td>
                  <td data-label="Cargo">{cargo.nome}</td>
                  <td data-label="Escolaridade Mínima">{cargo.escolaridade}</td>
                  <td data-label="Jornada">{cargo.carga_horaria || "20h"}</td>
                  <td data-label="Vencimento (R$)">{cargo.remuneracao_inicial}</td>
                  <td data-label="Vagas">
                    {cargo.vagas_imediatas}
                    {cargo.possui_cadastro_reserva ? " + CR" : ""}
                  </td>
                  <td data-label="Taxa (R$)">{cargo.taxa_inscricao}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ResponsiveTable>
      </section>

      <section className="card" aria-labelledby="secao-cronograma">
        <h2 id="secao-cronograma">Cronograma Físico Oficial (Horário de Brasília)</h2>
        <ResponsiveTable ariaLabel={`Cronograma oficial do certame ${edital.codigo}`}>
          <table className="data-table data-table-stacked">
            <caption>Janelas oficiais validadas pelo relógio do servidor</caption>
            <thead>
              <tr>
                <th scope="col">Atividade / Etapa</th>
                <th scope="col">Início</th>
                <th scope="col">Encerramento</th>
                <th scope="col">Situação Atual</th>
              </tr>
            </thead>
            <tbody>
              {edital.cronograma.map((etapa) => (
                <tr key={`${etapa.codigo_etapa}-${etapa.inicio_em}`}>
                  <td data-label="Atividade / Etapa">{etapa.titulo}</td>
                  <td data-label="Início">{formatBrDateTime(etapa.inicio_em)}</td>
                  <td data-label="Encerramento">{formatBrDateTime(etapa.fim_em)}</td>
                  <td data-label="Situação Atual">
                    <span className={etapa.aberta_agora ? "badge-status" : "form-hint"}>
                      {etapa.aberta_agora ? "Em andamento / Aberta" : "Programada / Encerrada"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ResponsiveTable>
      </section>

      <section className="card" aria-labelledby="secao-retificacoes">
        <h2 id="secao-retificacoes">Histórico Imutável de Retificações</h2>
        {edital.retificacoes.length === 0 ? (
          <p>Nenhuma retificação publicada até o momento (versão inaugural v1 vigente).</p>
        ) : (
          <ul>
            {edital.retificacoes.map((ret) => (
              <li key={ret.numero_sequencial}>
                <strong>Retificação nº {ret.numero_sequencial}:</strong> {ret.resumo_publico} —{" "}
                <code>SHA-256: {ret.pdf_sha256}</code>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
