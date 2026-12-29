import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { PublicacaoMarketingItem } from "@/domain/marketing/MarketingTypes";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ preview?: string }>;
}

async function fetchNoticiaDetalhe(
  slug: string,
  wantPreview: boolean
): Promise<{ item: PublicacaoMarketingItem | null; isPreview: boolean }> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  if (wantPreview) {
    const cookieStore = await cookies();
    const staffToken = cookieStore.get(STAFF_SESSION_COOKIE)?.value;
    if (staffToken) {
      try {
        const prevRes = await fetch(
          `${baseUrl}/gestao/marketing/preview-noticia/${encodeURIComponent(slug)}`,
          {
            headers: { Authorization: `Bearer ${staffToken}` },
            cache: "no-store",
          }
        );
        if (prevRes.ok) {
          return {
            item: (await prevRes.json()) as PublicacaoMarketingItem,
            isPreview: true,
          };
        }
      } catch {
        // Fallback para busca pública abaixo
      }
    }
  }

  try {
    const res = await fetch(`${baseUrl}/marketing/noticias/${encodeURIComponent(slug)}`, {
      cache: "no-store",
    });
    if (!res.ok) return { item: null, isPreview: false };
    return { item: (await res.json()) as PublicacaoMarketingItem, isPreview: false };
  } catch {
    return { item: null, isPreview: false };
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const { item } = await fetchNoticiaDetalhe(slug, false);
  if (!item) {
    return { title: "Publicação não encontrada" };
  }

  const siteBase = (process.env.NEXT_PUBLIC_SITE_URL || "https://s2projetos.com.br").replace(
    /\/+$/,
    ""
  );
  const canonicalUrl = `${siteBase}/noticias/${item.slug}`;
  const hasSocialImage = Boolean(item.possui_imagem_social && item.imagem_social_url);
  const absSocialImageUrl = hasSocialImage ? `${siteBase}${item.imagem_social_url}` : "";
  const imageAlt = item.imagem_social_alt || item.titulo;

  return {
    title: item.titulo,
    description: item.resumo_hero,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: item.titulo,
      description: item.resumo_hero,
      url: canonicalUrl,
      siteName: "S2 Projetos",
      locale: "pt_BR",
      type: "article",
      publishedTime: item.publicar_em_iso || undefined,
      ...(hasSocialImage
        ? {
            images: [
              {
                url: absSocialImageUrl,
                width: 1200,
                height: 630,
                alt: imageAlt,
              },
            ],
          }
        : {}),
    },
    twitter: hasSocialImage
      ? {
          card: "summary_large_image",
          title: item.titulo,
          description: item.resumo_hero,
          images: [absSocialImageUrl],
        }
      : {
          card: "summary",
          title: item.titulo,
          description: item.resumo_hero,
        },
  };
}

export default async function NoticiaDetalhePage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const sp = await searchParams;
  const { item, isPreview } = await fetchNoticiaDetalhe(slug, sp.preview === "1");

  if (!item) {
    notFound();
  }

  const siteBase = (process.env.NEXT_PUBLIC_SITE_URL || "https://s2projetos.com.br").replace(
    /\/+$/,
    ""
  );
  const hasSocialImage = Boolean(item.possui_imagem_social && item.imagem_social_url);
  const displayImageUrl = hasSocialImage
    ? isPreview && item.imagem_social_preview_url
      ? item.imagem_social_preview_url
      : item.imagem_social_url
    : "";

  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: item.titulo,
    description: item.resumo_hero,
    datePublished: item.publicar_em_iso,
    ...(hasSocialImage && item.imagem_social_url
      ? { image: [`${siteBase}${item.imagem_social_url}`] }
      : {}),
    author: {
      "@type": "Organization",
      name: "S2 Projetos",
    },
  };

  const paragrafos = item.conteudo_completo
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <article aria-labelledby="noticia-detalhe-heading">
      {!isPreview ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd) }}
        />
      ) : null}

      {isPreview ? (
        <div
          role="region"
          aria-label="Modo de pré-visualização administrativa"
          style={{
            backgroundColor: "var(--navy-950)",
            color: "#ffffff",
            padding: "0.75rem 1.1rem",
            borderRadius: "var(--radius-md)",
            marginBottom: "1.25rem",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
          }}
        >
          <div>
            <strong>Prévia Administrativa • Marketing &amp; Comunicação</strong> — Status atual:{" "}
            <code>
              {item.esta_ativa_agora ? "DISPONÍVEL NO PORTAL" : "INDISPONÍVEL / AGENDADA"}
            </code>
          </div>
          <Link href="/gestao/marketing" className="btn-secondary">
            ← Voltar ao Painel de Marketing
          </Link>
        </div>
      ) : null}

      <div style={{ marginBottom: "1rem" }}>
        <Link href="/noticias" className="btn-outline-brand">
          ← Todas as Notícias e Comunicados
        </Link>
      </div>

      <div className="card">
        <div className="edital-card-header" style={{ marginBottom: "0.75rem" }}>
          <span className="badge-status">{item.selo_editorial}</span>
          <span className="form-hint" style={{ margin: 0, fontWeight: 600 }}>
            Publicado em {item.data_publicacao_brt} às {item.hora_publicacao_brt} (Horário de
            Brasília)
          </span>
        </div>

        <h1
          id="noticia-detalhe-heading"
          style={{
            margin: "0 0 0.75rem",
            fontSize: "clamp(1.45rem, 2.5vw, 2rem)",
            color: "var(--navy-900)",
            lineHeight: 1.25,
          }}
        >
          {item.titulo}
        </h1>

        <p
          style={{
            margin: "0 0 1.25rem",
            fontSize: "1.06rem",
            color: "var(--muted)",
            fontWeight: 500,
            borderBottom: "1px solid var(--border-subtle)",
            paddingBottom: "1rem",
          }}
        >
          {item.resumo_hero}
        </p>

        {displayImageUrl ? (
          <figure style={{ margin: "0 0 1.35rem" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={displayImageUrl}
              alt={item.imagem_social_alt || item.titulo}
              style={{
                width: "100%",
                maxHeight: "440px",
                objectFit: "cover",
                borderRadius: "var(--radius-md)",
                border: "1px solid var(--border)",
                display: "block",
              }}
            />
          </figure>
        ) : null}

        <div style={{ display: "grid", gap: "0.95rem", fontSize: "1rem", lineHeight: 1.75 }}>
          {paragrafos.map((par, idx) => (
            <p key={idx} style={{ margin: 0, whiteSpace: "pre-line" }}>
              {par}
            </p>
          ))}
        </div>

        {item.certame_vinculado ? (
          <div
            style={{
              marginTop: "1.5rem",
              padding: "1rem 1.15rem",
              backgroundColor: "var(--bg)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.85rem",
            }}
          >
            <div>
              <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--primary)" }}>
                CERTAME OFICIAL RELACIONADO
              </div>
              <strong>
                {item.certame_vinculado.orgao_sigla} — Edital nº{" "}
                {item.certame_vinculado.numero_edital}: {item.certame_vinculado.titulo}
              </strong>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
              <Link
                href={`/editais/${item.certame_vinculado.slug}`}
                className="btn-solid-brand"
              >
                Acessar Página do Edital
              </Link>
              <Link
                href={`/candidato?inscrever=${encodeURIComponent(item.certame_vinculado.slug)}`}
                className="btn-outline-brand"
              >
                Inscrever-se / Área do Candidato
              </Link>
            </div>
          </div>
        ) : item.cta_url && item.cta_url !== `/noticias/${item.slug}` ? (
          <div style={{ marginTop: "1.5rem" }}>
            <Link href={item.cta_url} className="btn-solid-brand">
              {item.cta_texto || "Acessar Link Oficial"}
            </Link>
          </div>
        ) : null}
      </div>
    </article>
  );
}
