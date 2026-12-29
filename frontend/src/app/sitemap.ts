import type { MetadataRoute } from "next";

interface EditalItem {
  slug: string;
}

interface NoticiaItem {
  slug: string;
  publicar_em_iso?: string;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://s2projetos.com.br").replace(
    /\/+$/,
    ""
  );
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  const now = new Date();

  const entries: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, lastModified: now, changeFrequency: "hourly", priority: 1.0 },
    { url: `${siteUrl}/editais`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${siteUrl}/noticias`, lastModified: now, changeFrequency: "hourly", priority: 0.85 },
    { url: `${siteUrl}/candidato`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
  ];

  try {
    const [edRes, notRes] = await Promise.all([
      fetch(`${baseUrl}/editais/`, { next: { revalidate: 60, tags: ["public-editais"] } }),
      fetch(`${baseUrl}/marketing/noticias`, {
        next: { revalidate: 60, tags: ["public-marketing"] },
      }),
    ]);

    if (edRes.ok) {
      const editais = (await edRes.json()) as EditalItem[];
      for (const e of editais) {
        entries.push({
          url: `${siteUrl}/editais/${e.slug}`,
          lastModified: now,
          changeFrequency: "daily",
          priority: 0.9,
        });
      }
    }

    if (notRes.ok) {
      const noticias = (await notRes.json()) as NoticiaItem[];
      for (const n of noticias) {
        entries.push({
          url: `${siteUrl}/noticias/${n.slug}`,
          lastModified: n.publicar_em_iso ? new Date(n.publicar_em_iso) : now,
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
    }
  } catch {
    // Retorna rotas principais caso a API interna esteja reiniciando
  }

  return entries;
}
