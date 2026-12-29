import { cookies } from "next/headers";
import Link from "next/link";
import B2gInstitutionalSection from "@/components/marketing/B2gInstitutionalSection";
import HeroEditorialStage from "@/components/marketing/HeroEditorialStage";
import {
  CONSENT_COOKIE_NAME,
  GEO_CONTEXT_COOKIE_NAME,
  parseConsentCookieRaw,
  parseGeoContextCookieRaw,
} from "@/domain/marketing/LgpdConsentPolicy";
import {
  DEFAULT_MARKETING_VITRINE,
  type MarketingVitrineResponse,
} from "@/domain/marketing/MarketingTypes";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

export const dynamic = "force-dynamic";

interface PublicCertameSummary {
  codigo: string;
  slug: string;
  titulo: string;
  orgao_nome: string;
  orgao_sigla: string;
  numero_edital: string;
  status: string;
  versao_vigente: number;
  edital_pdf_sha256: string;
}

const STATUS_PUBLICO_LABELS: Record<string, string> = {
  PUBLICADO: "Edital Publicado",
  INSCRICOES_ABERTAS: "Inscrições Abertas",
  EM_AVALIACAO: "Em Fase de Avaliação",
  HOMOLOGADO: "Resultado Homologado",
  EM_CONVOCACAO: "Em Convocação",
  ENCERRADO: "Certame Encerrado",
};

function formatarStatusPublico(status: string): string {
  return STATUS_PUBLICO_LABELS[status] || status.replace(/_/g, " ");
}

function formatarEdicaoPublica(versaoVigente: number): string {
  if (!versaoVigente || versaoVigente <= 1) {
    return "Publicação Oficial Vigente";
  }
  return `Edição Atualizada (Revisão nº ${versaoVigente})`;
}

async function fetchPublicEditais(): Promise<PublicCertameSummary[]> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const res = await fetch(`${baseUrl}/editais/`, {
      cache: "no-store",
    });
    if (!res.ok) {
      return [];
    }
    return (await res.json()) as PublicCertameSummary[];
  } catch {
    return [];
  }
}

async function fetchMarketingVitrine(
  wantPreview: boolean
): Promise<{ vitrine: MarketingVitrineResponse; isPreview: boolean }> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  const cookieStore = await cookies();

  if (wantPreview) {
    const staffToken = cookieStore.get(STAFF_SESSION_COOKIE)?.value;
    if (staffToken) {
      try {
        const prev = await fetch(`${baseUrl}/gestao/marketing/preview-vitrine`, {
          headers: { Authorization: `Bearer ${staffToken}` },
          cache: "no-store",
        });
        if (prev.ok) {
          return {
            vitrine: (await prev.json()) as MarketingVitrineResponse,
            isPreview: true,
          };
        }
      } catch {
        // Fallback para vitrine pública
      }
    }
  }

  let ufQuery = "";
  const consent = parseConsentCookieRaw(cookieStore.get(CONSENT_COOKIE_NAME)?.value);
  if (consent.decided && consent.marketing_public) {
    const geo = parseGeoContextCookieRaw(
      cookieStore.get(GEO_CONTEXT_COOKIE_NAME)?.value
    );
    if (geo.uf) {
      ufQuery = `?uf=${encodeURIComponent(geo.uf)}`;
    }
  }

  try {
    const res = await fetch(`${baseUrl}/marketing/vitrine${ufQuery}`, {
      cache: "no-store",
    });
    if (!res.ok) {
      return { vitrine: DEFAULT_MARKETING_VITRINE, isPreview: false };
    }
    return { vitrine: (await res.json()) as MarketingVitrineResponse, isPreview: false };
  } catch {
    return { vitrine: DEFAULT_MARKETING_VITRINE, isPreview: false };
  }
}

const PILARES_CAPACIDADE_INSTITUCIONAL = [
  {
    selo: "Capacidade Operacional",
    titulo: "Execução Completa, do Planejamento à Homologação",
    descricao:
      "Assumimos toda a operação técnica do certame: levantamento junto à comissão do órgão, redação normativa do edital, gestão de inscrições, avaliações, análise de títulos e entrega das listas finais prontas para convocação.",
  },
  {
    selo: "Segurança Jurídica",
    titulo: "Prevenção de Impugnações e Conformidade Legal",
    descricao:
      "Editais e procedimentos construídos em estrita observância à Constituição Federal (Art. 37), à Nova Lei de Licitações (Lei nº 14.133/2021), às legislações de cotas, ao Estatuto da Pessoa Idosa e às normas locais do ente contratante.",
  },
  {
    selo: "Bancas Especializadas",
    titulo: "Avaliação Técnica Justa e Fundamentada",
    descricao:
      "Profissionais qualificados por área de conhecimento para elaboração de provas, análise criteriosa de títulos e emissão de pareceres técnicos claros e individualizados em todos os recursos apresentados.",
  },
  {
    selo: "Capacidade de Escala",
    titulo: "Atendimento Estável em Qualquer Volume de Inscritos",
    descricao:
      "Infraestrutura digital dimensionada para absorver picos de inscrições nos últimos dias de prazo, garantindo estabilidade ao candidato, organização documental e cumprimento rigoroso do cronograma oficial.",
  },
  {
    selo: "Governança e Prestação de Contas",
    titulo: "Tranquilidade para a Comissão e Órgãos de Controle",
    descricao:
      "Todos os atos administrativos, publicações e retificações são documentados com histórico completo, facilitando a fiscalização pela comissão organizadora, Controle Interno, Ministério Público e Tribunais de Contas.",
  },
  {
    selo: "Proteção de Dados e Cidadania",
    titulo: "Respeito ao Candidato e Adequação à LGPD",
    descricao:
      "Tratamento responsável de dados cadastrais, documentos civis e laudos médicos (Lei nº 13.709/2018), aliado a uma comunicação clara que reduz dúvidas e valoriza a imagem institucional do órgão público.",
  },
];

interface HomePageProps {
  searchParams?: Promise<{ preview_marketing?: string }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const sp = searchParams ? await searchParams : {};
  const wantPreview = sp?.preview_marketing === "1";

  const [editais, { vitrine, isPreview }] = await Promise.all([
    fetchPublicEditais(),
    fetchMarketingVitrine(wantPreview),
  ]);

  const inst = vitrine.institucional;

  const orgJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: inst.nome_fantasia || "S2 Projetos",
    legalName: inst.razao_social || "S2 Projetos",
    url: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
    email: inst.email_institucional || undefined,
    telephone: inst.telefone_whatsapp || undefined,
    description: inst.seo_descricao,
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />

      {isPreview ? (
        <div
          role="region"
          aria-label="Modo de pré-visualização administrativa do Hero e Notícias"
          style={{
            backgroundColor: "var(--navy-950)",
            color: "#ffffff",
            padding: "0.75rem 1.15rem",
            borderRadius: "var(--radius-md)",
            marginBottom: "1rem",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
          }}
        >
          <div>
            <strong>Prévia SSR • Palco do Hero &amp; Notícias de Marketing</strong> — Exibindo
            inclusive destaques e comunicados ainda indisponíveis ao público externo.
          </div>
          <Link href="/gestao/marketing" className="btn-secondary">
            ← Voltar ao Painel de Marketing
          </Link>
        </div>
      ) : null}

      {/* Palco Editorial Dinâmico do Hero (Destaque Principal + Mural de Notícias) */}
      <HeroEditorialStage
        institucional={inst}
        destaquesHero={vitrine.destaques_hero}
        noticiasHero={vitrine.noticias_hero}
        modoPreview={isPreview}
      />

      {/* Hub Intuitivo de Links Públicos e do Candidato */}
      <section id="acessos-rapidos" className="section-block" aria-labelledby="acessos-heading">
        <div className="section-header">
          <span className="section-eyebrow">Serviços Online</span>
          <h2 id="acessos-heading" className="section-title">
            Acesso rápido para candidatos
          </h2>
          <p className="section-lead">
            Consulte editais em andamento, realize sua inscrição ou acompanhe suas solicitações em
            poucos cliques.
          </p>
        </div>

        <div className="portal-grid">
          <article className="portal-card" aria-labelledby="card-editais-title">
            <div>
              <span className="portal-icon-badge" aria-hidden="true">
                01
              </span>
              <h3 id="card-editais-title">Editais e Concursos</h3>
              <p>
                Consulte os processos seletivos e concursos organizados pela S2 Projetos, com
                acesso integral aos documentos oficiais.
              </p>
              <ul className="portal-feature-list">
                <li>Editais completos, anexos, quadros de vagas e remunerações</li>
                <li>Cronogramas atualizados e comunicados oficiais</li>
                <li>Gabaritos, classificações e editais de convocação</li>
              </ul>
            </div>
            <Link href="/editais" className="btn-solid-brand">
              Consultar Editais Públicos
            </Link>
          </article>

          <article className="portal-card" aria-labelledby="card-inscricao-title">
            <div>
              <span className="portal-icon-badge" aria-hidden="true">
                02
              </span>
              <h3 id="card-inscricao-title">Inscrições e Comprovantes</h3>
              <p>
                Inscreva-se nos certames abertos, envie títulos ou documentos comprobatórios e
                emita sua guia de pagamento.
              </p>
              <ul className="portal-feature-list">
                <li>Cadastro simples e rápido em computador ou celular</li>
                <li>Solicitação de isenção de taxa e atendimento especializado</li>
                <li>Emissão de boleto/pagamento e comprovante de inscrição</li>
              </ul>
            </div>
            <Link href="/candidato" className="btn-outline-brand">
              Acessar Área do Candidato
            </Link>
          </article>

          <article className="portal-card" aria-labelledby="card-protocolos-title">
            <div>
              <span className="portal-icon-badge" aria-hidden="true">
                03
              </span>
              <h3 id="card-protocolos-title">Acompanhamento e Recursos</h3>
              <p>
                Acompanhe cada etapa da sua participação, consulte respostas oficiais da banca e
                verifique convocações.
              </p>
              <ul className="portal-feature-list">
                <li>Consulta individualizada na Área do Candidato</li>
                <li>Envio de recursos fundamentados dentro dos prazos do edital</li>
                <li>Resultados de avaliação de títulos, cotas e perícias</li>
              </ul>
            </div>
            <Link href="/candidato" className="btn-outline-brand">
              Acompanhar Minha Inscrição
            </Link>
          </article>
        </div>
      </section>

      {/* Vitrine ao Vivo de Editais Publicados */}
      <section id="editais-abertos" className="section-block" aria-labelledby="vitrine-heading">
        <div className="section-header">
          <span className="section-eyebrow">Editais Publicados</span>
          <h2 id="vitrine-heading" className="section-title">
            Concursos e Processos Seletivos em Andamento
          </h2>
          <p className="section-lead">
            Acompanhe os certames sob responsabilidade da S2 Projetos com acesso direto ao edital
            oficial, quadro de cargos e cronograma.
          </p>
        </div>

        {editais.length === 0 ? (
          <div className="card" role="status" aria-live="polite">
            <p>
              Nenhum edital com inscrições ou publicações ativas neste momento. Consulte novamente
              em breve ou acesse a <Link href="/editais">página de editais e concursos</Link>.
            </p>
          </div>
        ) : (
          editais.map((edital) => (
            <article
              key={edital.codigo}
              className="card"
              aria-labelledby={`home-edital-${edital.codigo}`}
            >
              <div className="edital-card-header">
                <div>
                  <span className="badge-status">{formatarStatusPublico(edital.status)}</span>{" "}
                  <strong>{edital.orgao_sigla}</strong> — Edital nº {edital.numero_edital}
                </div>
                <span className="form-hint" style={{ margin: 0, fontWeight: 600 }}>
                  {formatarEdicaoPublica(edital.versao_vigente)}
                </span>
              </div>

              <h3 id={`home-edital-${edital.codigo}`} style={{ margin: "0.4rem 0 0.5rem" }}>
                <Link href={`/editais/${edital.slug}`}>{edital.titulo}</Link>
              </h3>

              <p style={{ margin: "0 0 0.75rem" }}>
                <strong>Órgão Público Contratante:</strong> {edital.orgao_nome}
              </p>

              {edital.edital_pdf_sha256 ? (
                <div>
                  <strong>Código de Autenticidade do Edital Oficial:</strong>
                  <code className="hash-box">{edital.edital_pdf_sha256}</code>
                </div>
              ) : null}

              <div className="edital-actions">
                <Link href={`/editais/${edital.slug}`} className="btn-solid-brand">
                  Ver Edital, Cargos e Cronograma
                </Link>
                <Link href="/candidato" className="btn-outline-brand">
                  Inscrever-se ou Acompanhar
                </Link>
              </div>
            </article>
          ))
        )}
      </section>

      {/* Apresentação Institucional, Capacidade Técnica & Canal Executivo B2G */}
      <section id="sobre" className="section-block" aria-labelledby="sobre-heading">
        <div className="section-header">
          <span className="section-eyebrow">
            A Empresa • Capacidade Técnica e Institucional
          </span>
          <h2 id="sobre-heading" className="section-title">
            Estrutura preparada para atender órgãos públicos com eficiência, respaldo jurídico e
            pontualidade
          </h2>
          <p className="section-lead">
            A <strong>{inst.nome_fantasia || "S2 Projetos"}</strong> atua como parceira estratégica
            da Administração Pública na realização de Concursos Públicos e Processos Seletivos
            Simplificados. Combinamos gestão especializada, equipe multidisciplinar e plataforma
            própria para entregar certames organizados, seguros contra questionamentos e alinhados
            ao interesse público.
          </p>
        </div>

        <div className="steps-grid">
          {PILARES_CAPACIDADE_INSTITUCIONAL.map((item) => (
            <article key={item.titulo} className="step-card">
              <span className="step-number">{item.selo}</span>
              <h3>{item.titulo}</h3>
              <p>{item.descricao}</p>
            </article>
          ))}
        </div>

        <B2gInstitutionalSection
          nomeFantasia={inst.nome_fantasia || "S2 Projetos"}
          emailInstitucional={inst.email_institucional}
          telefoneWhatsapp={inst.telefone_whatsapp}
          horarioAtendimentoBrt={inst.horario_atendimento_brt}
        />
      </section>
    </>
  );
}
