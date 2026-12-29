import type { Metadata } from "next";
import Link from "next/link";
import type { PublicacaoMarketingItem } from "@/domain/marketing/MarketingTypes";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Notícias e Comunicados Oficiais",
  description:
    "Acompanhe notícias, comunicados oficiais, aberturas de inscrições e atualizações dos concursos e processos seletivos organizados pela S2 Projetos.",
};

async function fetchPublicNoticias(): Promise<PublicacaoMarketingItem[]> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const res = await fetch(`${baseUrl}/marketing/noticias`, {
      cache: "no-store",
    });
    if (!res.ok) return [];
    return (await res.json()) as PublicacaoMarketingItem[];
  } catch {
    return [];
  }
}

export default async function NoticiasIndexPage() {
  const noticias = await fetchPublicNoticias();

  return (
    <section aria-labelledby="noticias-heading">
      <div className="section-header">
        <span className="section-eyebrow">Comunicação Institucional &amp; Certames</span>
        <h1 id="noticias-heading" className="section-title">
          Notícias e Comunicados Oficiais
        </h1>
        <p className="section-lead">
          Publicações oficiais, avisos de prazos, aberturas de inscrições e atualizações emitidas
          pela S2 Projetos em horário oficial de Brasília (<code>America/Sao_Paulo</code>).
        </p>
      </div>

      {noticias.length === 0 ? (
        <div className="card" role="status">
          <p style={{ margin: "0 0 0.75rem" }}>
            Nenhum comunicado ou notícia ativa publicada neste momento.
          </p>
          <Link href="/editais" className="btn-solid-brand">
            Consultar Editais e Concursos
          </Link>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "1rem" }}>
          {noticias.map((item) => {
            const hasThumb = Boolean(item.possui_imagem_social && item.imagem_social_url);

            return (
              <article
                key={item.id}
                className="card"
                aria-labelledby={`not-title-${item.id}`}
                style={{ marginBottom: 0 }}
              >
                <div className={hasThumb ? "noticia-card-with-thumb" : undefined}>
                  {hasThumb && item.imagem_social_url ? (
                    <Link
                      href={`/noticias/${item.slug}`}
                      className="noticia-card-thumb-link"
                      aria-hidden="true"
                      tabIndex={-1}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.imagem_social_url}
                        alt={item.imagem_social_alt || ""}
                        loading="lazy"
                        decoding="async"
                        className="noticia-card-thumb-img"
                      />
                    </Link>
                  ) : null}

                  <div style={{ minWidth: 0 }}>
                    <div className="edital-card-header">
                      <div>
                        <span className="badge-status">{item.selo_editorial}</span>
                        {item.certame_vinculado ? (
                          <span
                            style={{
                              marginLeft: "0.5rem",
                              fontWeight: 700,
                              fontSize: "0.88rem",
                            }}
                          >
                            {item.certame_vinculado.orgao_sigla} • Edital nº{" "}
                            {item.certame_vinculado.numero_edital}
                          </span>
                        ) : null}
                      </div>
                      <span className="form-hint" style={{ margin: 0, fontWeight: 600 }}>
                        Publicado em {item.data_publicacao_brt} às {item.hora_publicacao_brt} (BRT)
                      </span>
                    </div>

                    <h2
                      id={`not-title-${item.id}`}
                      style={{ margin: "0.5rem 0 0.45rem", fontSize: "1.28rem" }}
                    >
                      <Link href={`/noticias/${item.slug}`}>{item.titulo}</Link>
                    </h2>

                    <p style={{ margin: "0 0 0.9rem", color: "var(--muted)" }}>
                      {item.resumo_hero}
                    </p>

                    <div className="edital-actions">
                      <Link href={`/noticias/${item.slug}`} className="btn-solid-brand">
                        Ler Comunicado Completo
                      </Link>
                      {item.certame_vinculado ? (
                        <Link
                          href={`/editais/${item.certame_vinculado.slug}`}
                          className="btn-outline-brand"
                        >
                          Ver Página do Edital
                        </Link>
                      ) : null}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
