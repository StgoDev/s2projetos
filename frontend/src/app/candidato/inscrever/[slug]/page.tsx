import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import FormularioInscricaoClient from "../../FormularioInscricaoClient";

export const dynamic = "force-dynamic";

const SESSION_COOKIE = "s2_candidato_session";

interface EditalAberto {
  codigo: string;
  slug: string;
  titulo: string;
  orgao_nome: string;
  orgao_sigla: string;
  numero_edital: string;
  inscricoes_ate: string;
  cargos: {
    codigo: string;
    nome: string;
    escolaridade: string;
    remuneracao_inicial: string;
    taxa_inscricao: string;
    vagas_imediatas: number;
    cadastro_reserva: number;
  }[];
}

interface PublicCertameFallback {
  codigo: string;
  slug: string;
  titulo: string;
  orgao_sigla: string;
  numero_edital: string;
  status: string;
  cronograma: {
    codigo_etapa: string;
    titulo: string;
    inicio_em: string;
    fim_em: string;
    aberta_agora: boolean;
  }[];
}

interface PainelMe {
  candidato: {
    nome_exibicao: string;
    cpf_mascarado: string;
    cadastro_contato_endereco_completo?: boolean;
  };
}

export default async function InscreverNoEditalPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;

  if (!token) {
    redirect(`/candidato?inscrever=${encodeURIComponent(slug)}`);
  }

  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  const [meResp, abertosResp] = await Promise.all([
    fetch(`${baseUrl}/inscricoes/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }),
    fetch(`${baseUrl}/inscricoes/editais-abertos`, { cache: "no-store" }),
  ]);

  if (!meResp.ok) {
    redirect(`/candidato?inscrever=${encodeURIComponent(slug)}`);
  }

  const me = (await meResp.json()) as PainelMe;
  if (!me.candidato.cadastro_contato_endereco_completo) {
    redirect(
      `/candidato?completar_cadastro=1&destino_inscricao=${encodeURIComponent(slug)}`
    );
  }

  const abertos = abertosResp.ok ? ((await abertosResp.json()) as EditalAberto[]) : [];
  const edital = abertos.find((e) => e.slug === slug);

  if (!edital) {
    // Verifica se o edital existe porém está fora da janela temporal oficial de inscrição
    const publicResp = await fetch(`${baseUrl}/editais/${encodeURIComponent(slug)}`, {
      cache: "no-store",
    });
    if (!publicResp.ok) {
      notFound();
    }

    const editalExistente = (await publicResp.json()) as PublicCertameFallback;
    const etapaInscricao = editalExistente.cronograma.find(
      (et) => et.codigo_etapa === "INSCRICAO"
    );

    return (
      <section aria-labelledby="janela-fechada-heading">
        <p>
          <Link href="/candidato">← Voltar ao Painel do Candidato</Link>
        </p>

        <div className="card" role="status" aria-live="polite">
          <span className="badge-warn">FORA DA JANELA DE INSCRIÇÃO</span>
          <h1 id="janela-fechada-heading" style={{ marginTop: "0.65rem" }}>
            {editalExistente.titulo}
          </h1>
          <p>
            O certame <strong>{editalExistente.codigo}</strong> ({editalExistente.orgao_sigla} —
            Edital nº {editalExistente.numero_edital}) está cadastrado, mas o período oficial de
            inscrições não se encontra aberto neste instante segundo o relógio do servidor.
          </p>
          {etapaInscricao ? (
            <p>
              <strong>Janela oficial de inscrições:</strong> de{" "}
              <code>{etapaInscricao.inicio_em}</code> até <code>{etapaInscricao.fim_em}</code>.
            </p>
          ) : null}
          <div className="edital-actions">
            <Link href="/candidato" className="btn-solid-brand">
              Ir para Meu Painel do Candidato
            </Link>
            <Link
              href={`/editais/${encodeURIComponent(editalExistente.slug)}`}
              className="btn-outline-brand"
            >
              Consultar Cronograma Completo do Edital
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="pagina-inscricao-heading">
      <p>
        <Link href="/candidato">← Voltar ao Painel do Candidato</Link>
      </p>

      <div className="section-header">
        <span className="section-eyebrow">Inscrição Online Auditável</span>
        <h1 id="pagina-inscricao-heading" className="section-title">
          {edital.titulo}
        </h1>
        <p className="section-lead">
          Confira os dados do cargo, selecione sua modalidade de concorrência e confirme o envio
          para gerar seu protocolo oficial.
        </p>
      </div>

      <FormularioInscricaoClient
        edital={edital}
        candidatoNome={me.candidato.nome_exibicao}
        cpfMascarado={me.candidato.cpf_mascarado}
      />
    </section>
  );
}
