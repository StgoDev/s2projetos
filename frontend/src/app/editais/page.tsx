import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Editais e Concursos Públicos",
  description:
    "Consulte editais abertos, em andamento e homologados organizados pela S2 Projetos com hash SHA-256 oficial.",
};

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

async function fetchAllPublicEditais(): Promise<PublicCertameSummary[]> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const res = await fetch(`${baseUrl}/editais/`, {
      next: { revalidate: 30, tags: ["public-editais"] },
    });
    if (!res.ok) {
      return [];
    }
    return (await res.json()) as PublicCertameSummary[];
  } catch {
    return [];
  }
}

export default async function EditaisDirectoryPage() {
  const editais = await fetchAllPublicEditais();

  return (
    <section aria-labelledby="titulo-central-editais">
      <p>
        <Link href="/">← Voltar para a apresentação institucional</Link>
      </p>

      <div className="section-header">
        <span className="section-eyebrow">Publicações Oficiais</span>
        <h1 id="titulo-central-editais" className="section-title">
          Central de Editais e Processos Seletivos
        </h1>
        <p className="section-lead">
          Acesso público e irrestrito aos editais vigentes, retificações históricas, quadros de
          vagas e cronogramas oficiais.
        </p>
      </div>

      {editais.length === 0 ? (
        <div className="card" role="status" aria-live="polite">
          <p>Nenhum certame publicado encontrado no momento.</p>
        </div>
      ) : (
        editais.map((edital) => (
          <article key={edital.codigo} className="card" aria-labelledby={`dir-${edital.codigo}`}>
            <div className="edital-card-header">
              <div>
                <span className="badge-status">{edital.status}</span>{" "}
                <strong>{edital.orgao_sigla}</strong> — Edital nº {edital.numero_edital}
              </div>
              <span>Versão v{edital.versao_vigente}</span>
            </div>

            <h2 id={`dir-${edital.codigo}`} style={{ margin: "0.4rem 0 0.5rem" }}>
              <Link href={`/editais/${edital.slug}`}>{edital.titulo}</Link>
            </h2>

            <p>
              <strong>Órgão Contratante:</strong> {edital.orgao_nome}
            </p>
            <p>
              <strong>Integridade SHA-256:</strong>
              <code className="hash-box">{edital.edital_pdf_sha256}</code>
            </p>

            <div className="edital-actions">
              <Link href={`/editais/${edital.slug}`} className="btn-solid-brand">
                Abrir Página Completa do Edital
              </Link>
              <Link href="/candidato" className="btn-outline-brand">
                Área do Candidato
              </Link>
            </div>
          </article>
        ))
      )}
    </section>
  );
}
