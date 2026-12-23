import Link from "next/link";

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

async function fetchPublicEditais(): Promise<PublicCertameSummary[]> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const res = await fetch(`${baseUrl}/editais/`, {
      next: { revalidate: 30 },
    });
    if (!res.ok) {
      return [];
    }
    return (await res.json()) as PublicCertameSummary[];
  } catch {
    return [];
  }
}

const DIFERENCIAIS_CONTRATACAO = [
  {
    selo: "Segurança Jurídica",
    titulo: "Aderência Estrita à Legislação Pública",
    descricao:
      "Atuação alinhada aos princípios constitucionais da Administração Pública (Art. 37 da CF/88 e Lei nº 14.133/2021), prevenindo impugnações e fortalecendo a validade de cada ato do certame.",
  },
  {
    selo: "Projetos Sob Medida",
    titulo: "Adequação à Realidade de Cada Órgão",
    descricao:
      "Planejamento flexível para Concursos Públicos e Processos Seletivos Simplificados, respeitando as leis municipais ou estaduais, o quadro de cargos e as etapas exigidas pelo contratante.",
  },
  {
    selo: "Transparência & Controle",
    titulo: "Prestação de Contas Clara e Rastreável",
    descricao:
      "Documentação organizada e publicações verificáveis para acompanhamento seguro pela comissão do órgão, cidadãos, Ministério Público e Tribunais de Contas.",
  },
  {
    selo: "Mérito & Impessoalidade",
    titulo: "Bancas Qualificadas e Critérios Objetivos",
    descricao:
      "Equipe técnica especializada por área de conhecimento, avaliação isonômica e análise fundamentada de recursos com respeito rigoroso aos prazos do cronograma.",
  },
  {
    selo: "Privacidade & Governança",
    titulo: "Compromisso com a LGPD",
    descricao:
      "Guarda controlada de informações cadastrais, títulos e laudos sensíveis conforme a Lei nº 13.709/2018, equilibrando transparência pública e proteção ao titular.",
  },
  {
    selo: "Atendimento & Inclusão",
    titulo: "Portal Intuitivo e Acessível ao Cidadão",
    descricao:
      "Ambiente digital claro, rápido e aderente aos padrões de acessibilidade (WCAG / e-MAG), reduzindo dúvidas operacionais do candidato durante todo o certame.",
  },
];

export default async function HomePage() {
  const editais = await fetchPublicEditais();

  const orgJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "S2 Projetos",
    url: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
    description:
      "Planejamento, organização e execução auditável de Concursos Públicos e Processos Seletivos.",
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />

      {/* Hero Institucional */}
      <section className="hero-banner" aria-labelledby="hero-heading">
        <div className="hero-grid">
          <div>
            <span className="hero-tag">
              S2 Projetos • Tecnologia e Governança para Certames Públicos
            </span>
            <h1 id="hero-heading" className="hero-title">
              Excelência, segurança jurídica e transparência do edital à convocação.
            </h1>
            <p className="hero-description">
              Planejamos e executamos Concursos Públicos e Processos Seletivos com rastreabilidade
              criptográfica integral, correção às cegas, proteção de dados sensíveis (LGPD) e
              experiência intuitiva para candidatos e cidadãos.
            </p>
            <div className="btn-group">
              <Link href="/editais" className="btn-primary">
                Ver Editais e Concursos ({editais.length})
              </Link>
              <Link href="/candidato" className="btn-secondary">
                Entrar na Área do Candidato
              </Link>
            </div>
          </div>

          <aside className="hero-pillars" aria-label="Pilares de segurança e governança">
            <h2>Garantias Técnicas em Todos os Certames</h2>
            <ul className="pillar-list">
              <li className="pillar-item">
                <strong>Publicações Verificáveis (SHA-256)</strong>
                Cada edital, retificação e lista oficial possui assinatura pública contra
                adulteração.
              </li>
              <li className="pillar-item">
                <strong>Impessoalidade &amp; Correção Cega</strong>
                Avaliadores operam apenas sobre códigos opacos até a abertura homologada.
              </li>
              <li className="pillar-item">
                <strong>Privacidade LGPD por Padrão</strong>
                Laudos PcD e documentos ficam em storage privado com URLs temporárias auditadas.
              </li>
            </ul>
          </aside>
        </div>
      </section>

      {/* Hub Intuitivo de Links Públicos e do Candidato */}
      <section id="acessos-rapidos" className="section-block" aria-labelledby="acessos-heading">
        <div className="section-header">
          <span className="section-eyebrow">Acesso Rápido</span>
          <h2 id="acessos-heading" className="section-title">
            O que você procura hoje?
          </h2>
          <p className="section-lead">
            Escolha uma das opções abaixo para consultar editais públicos, inscrever-se ou
            acompanhar seus protocolos.
          </p>
        </div>

        <div className="portal-grid">
          <article className="portal-card" aria-labelledby="card-editais-title">
            <div>
              <span className="portal-icon-badge" aria-hidden="true">
                01
              </span>
              <h3 id="card-editais-title">Concursos e Editais Abertos</h3>
              <p>
                Consulte editais publicados, vagas, remunerações, reserva de cotas e cronogramas
                oficiais.
              </p>
              <ul className="portal-feature-list">
                <li>Editais consolidados e histórico completo de retificações</li>
                <li>Verificação pública de autenticidade via hash SHA-256</li>
                <li>Gabaritos oficiais, resultados e listas de convocação</li>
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
              <h3 id="card-inscricao-title">Inscrições, Isenção e Pagamentos</h3>
              <p>
                Realize sua inscrição, solicite isenção ou atendimento especializado e emita seu
                comprovante.
              </p>
              <ul className="portal-feature-list">
                <li>Formulário acessível (WCAG/e-MAG) e envio seguro de laudos PcD</li>
                <li>Emissão de PIX, Boleto ou GRU com confirmação conciliada</li>
                <li>Cartão de Confirmação de Inscrição (CCI) e local de prova</li>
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
              <h3 id="card-protocolos-title">Protocolos, Recursos e Resultados</h3>
              <p>
                Acompanhe o andamento de solicitações, interponha recursos no prazo oficial e
                consulte pareceres.
              </p>
              <ul className="portal-feature-list">
                <li>Consulta rápida por número de protocolo oficial</li>
                <li>Interposição de recursos fundamentados dentro da janela legal</li>
                <li>Acompanhamento de heteroidentificação, perícia e chamadas</li>
              </ul>
            </div>
            <Link href="/candidato" className="btn-outline-brand">
              Consultar Protocolos e Recursos
            </Link>
          </article>
        </div>
      </section>

      {/* Vitrine ao Vivo de Editais Abertos */}
      <section id="editais-abertos" className="section-block" aria-labelledby="vitrine-heading">
        <div className="section-header">
          <span className="section-eyebrow">Transparência em Tempo Real</span>
          <h2 id="vitrine-heading" className="section-title">
            Concursos e Processos Seletivos em Destaque
          </h2>
          <p className="section-lead">
            Confira os certames publicados diretamente da base auditável, com versão vigente e
            código de verificação pública.
          </p>
        </div>

        {editais.length === 0 ? (
          <div className="card" role="status" aria-live="polite">
            <p>
              Nenhum edital publicado no momento. Consulte novamente em breve ou acesse a{" "}
              <Link href="/editais">central completa de editais</Link>.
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
                  <span className="badge-status">{edital.status}</span>{" "}
                  <strong>{edital.orgao_sigla}</strong> — Edital nº {edital.numero_edital}
                </div>
                <span>Versão consolidada v{edital.versao_vigente}</span>
              </div>

              <h3 id={`home-edital-${edital.codigo}`} style={{ margin: "0.4rem 0 0.5rem" }}>
                <Link href={`/editais/${edital.slug}`}>{edital.titulo}</Link>
              </h3>

              <p style={{ margin: "0 0 0.75rem" }}>
                <strong>Órgão Contratante:</strong> {edital.orgao_nome}
              </p>

              <div>
                <strong>Hash SHA-256 do PDF Oficial:</strong>
                <code className="hash-box">{edital.edital_pdf_sha256}</code>
              </div>

              <div className="edital-actions">
                <Link href={`/editais/${edital.slug}`} className="btn-solid-brand">
                  Ver Edital, Cargos e Cronograma
                </Link>
                <Link href="/candidato" className="btn-outline-brand">
                  Inscrever-se / Consultar Protocolo
                </Link>
              </div>
            </article>
          ))
        )}
      </section>

      {/* Apresentação Institucional & Fatores de Convencimento para Contratantes */}
      <section id="sobre" className="section-block" aria-labelledby="sobre-heading">
        <div className="section-header">
          <span className="section-eyebrow">Sobre a S2 Projetos • Por que nos contratar?</span>
          <h2 id="sobre-heading" className="section-title">
            Confiança técnica e segurança jurídica para quem contrata e para quem concorre
          </h2>
          <p className="section-lead">
            A <strong>S2 Projetos</strong> apoia Prefeituras, Câmaras, Secretarias e demais entes
            públicos na organização completa de Concursos Públicos e Processos Seletivos, unindo
            experiência administrativa, transparência e responsabilidade legal.
          </p>
        </div>

        <div className="steps-grid">
          {DIFERENCIAIS_CONTRATACAO.map((item) => (
            <article key={item.titulo} className="step-card">
              <span className="step-number">{item.selo}</span>
              <h3>{item.titulo}</h3>
              <p>{item.descricao}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
