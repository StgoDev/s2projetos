/**
 * Simulador Puro Orientado a Objetos para Preview Dinâmico (0ms) de Notícias e Campanhas
 * antes da persistência no servidor (Regra 05 — SOLID SRP/OCP & Clean Code).
 */

import type { PublicacaoMarketingItem } from "@/domain/marketing/MarketingTypes";

export interface CertamePreviewOption {
  codigo: string;
  slug: string;
  titulo: string;
  status?: string;
  visivel_externamente?: boolean;
}

export interface MarketingDraftFormValues {
  editingPubId: string | null;
  titulo: string;
  categoria: string;
  seloEditorial: string;
  posicaoVitrine: string;
  resumoHero: string;
  conteudoCompleto: string;
  certameCodigo: string;
  ctaTexto: string;
  ctaUrl: string;
  utmCampaign: string;
  imagemSocialSha256?: string;
  imagemSocialAlt?: string;
  imagemSocialPreviewUrl?: string;
  ordemPrioridade: number;
  visivelExternamente: boolean;
}

export interface SimulatedMarketingVitrine {
  draftItem: PublicacaoMarketingItem;
  destaquesHero: PublicacaoMarketingItem[];
  noticiasHero: PublicacaoMarketingItem[];
  appearsInHero: boolean;
  canSaveDirectly: boolean;
  pendingValidationHint: string;
}

const CATEGORIA_LABELS: Record<string, string> = {
  INSCRICOES_ABERTAS: "Inscrições Abertas",
  COMUNICADO_OFICIAL: "Comunicado Oficial",
  RESULTADO_CONVOCACAO: "Resultados & Convocações",
  CAMPANHA_CERTAME: "Campanha de Certame",
  INSTITUCIONAL_B2G: "Institucional / Órgãos Públicos",
};

const POSICAO_LABELS: Record<string, string> = {
  HERO_DESTAQUE: "Destaque Principal do Hero (Esquerda) + Portal Notícias",
  HERO_NOTICIA: "Mural de Notícias do Hero (Direita) + Portal Notícias",
  PORTAL_NOTICIAS: "Somente no Portal de Notícias (/noticias)",
};

function slugifyDraft(raw: string): string {
  const clean = (raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return (clean || "previa-rascunho-noticia").slice(0, 90);
}

function currentBrtDateParts(): { dataBrt: string; horaBrt: string; iso: string } {
  const now = new Date();
  try {
    const dataBrt = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(now);
    const horaBrt = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(now);
    return { dataBrt, horaBrt, iso: now.toISOString() };
  } catch {
    return {
      dataBrt: "Hoje",
      horaBrt: "Agora",
      iso: now.toISOString(),
    };
  }
}

export class MarketingDraftSimulator {
  static simulate(params: {
    form: MarketingDraftFormValues;
    existingPublications: PublicacaoMarketingItem[];
    certamesDisponiveis: CertamePreviewOption[];
  }): SimulatedMarketingVitrine {
    const { form, existingPublications, certamesDisponiveis } = params;
    const { dataBrt, horaBrt, iso } = currentBrtDateParts();

    const tituloTrim = form.titulo.trim();
    const resumoTrim = form.resumoHero.trim();
    const conteudoTrim = form.conteudoCompleto.trim();

    const missingParts: string[] = [];
    if (tituloTrim.length < 8) missingParts.push("Título (mín. 8 caracteres)");
    if (resumoTrim.length < 15) missingParts.push("Resumo para o Hero (mín. 15 caracteres)");
    if (conteudoTrim.length < 20) missingParts.push("Texto completo (mín. 20 caracteres)");

    const canSaveDirectly = missingParts.length === 0;
    const pendingValidationHint = canSaveDirectly
      ? ""
      : `Para salvar a publicação, conclua: ${missingParts.join(", ")}.`;

    const categoriaLabel = CATEGORIA_LABELS[form.categoria] || "Comunicado Oficial";
    const selo = form.seloEditorial.trim() || categoriaLabel;
    const draftSlug = slugifyDraft(tituloTrim);

    const matchedCertame = form.certameCodigo
      ? certamesDisponiveis.find((c) => c.codigo === form.certameCodigo) || null
      : null;

    const certameVinculado = matchedCertame
      ? {
          codigo: matchedCertame.codigo,
          slug: matchedCertame.slug,
          titulo: matchedCertame.titulo,
          numero_edital: matchedCertame.codigo,
          orgao_sigla: matchedCertame.codigo.split("-")[0] || "ÓRGÃO",
          visivel_externamente: matchedCertame.visivel_externamente ?? true,
        }
      : null;

    const defaultCtaUrl = certameVinculado
      ? `/editais/${certameVinculado.slug}`
      : `/noticias/${draftSlug}`;
    const ctaUrl = form.ctaUrl.trim() || defaultCtaUrl;
    const ctaTexto =
      form.ctaTexto.trim() ||
      (certameVinculado ? "Ver Edital e Inscrições" : "Ler Comunicado Completo");

    const draftId = form.editingPubId || "__draft_preview__";
    const safePriority = Math.max(1, Math.min(999, Number(form.ordemPrioridade) || 10));
    const imgSha = (form.imagemSocialSha256 || "").trim().toLowerCase();
    const hasImg = imgSha.length === 64;

    const draftItem: PublicacaoMarketingItem = {
      id: draftId,
      titulo: tituloTrim || "[Digite o título principal da notícia ou campanha...]",
      slug: draftSlug,
      categoria: form.categoria,
      categoria_label: categoriaLabel,
      selo_editorial: selo,
      resumo_hero:
        resumoTrim ||
        "[O resumo objetivo digitado no formulário aparecerá aqui logo abaixo da manchete principal do Hero...]",
      conteudo_completo:
        conteudoTrim ||
        "[O texto completo do comunicado ou notícia aparecerá formatado em parágrafos nesta página pública de leitura (/noticias/...).]",
      posicao_vitrine: form.posicaoVitrine,
      posicao_vitrine_label:
        POSICAO_LABELS[form.posicaoVitrine] || POSICAO_LABELS.HERO_NOTICIA,
      cta_texto: ctaTexto,
      cta_url: ctaUrl,
      utm_campaign: form.utmCampaign.trim() || draftSlug.slice(0, 60),
      possui_imagem_social: hasImg,
      imagem_social_sha256: hasImg ? imgSha : "",
      imagem_social_alt: hasImg ? (form.imagemSocialAlt || "").trim() : "",
      imagem_social_url: hasImg ? `/api/marketing/midia/${imgSha}` : "",
      imagem_social_preview_url: hasImg
        ? form.imagemSocialPreviewUrl || `/api/gestao/marketing/midia/${imgSha}`
        : "",
      ordem_prioridade: safePriority,
      visivel_externamente: form.visivelExternamente,
      ocultado_motivo: "",
      esta_ativa_agora: form.visivelExternamente,
      publicar_em_iso: iso,
      data_publicacao_brt: dataBrt,
      hora_publicacao_brt: horaBrt,
      data_hora_publicacao_brt: `${dataBrt} às ${horaBrt}`,
      expirar_em_iso: "",
      expirar_data_brt: "",
      expirar_data_hora_brt: "",
      certame_vinculado: certameVinculado,
    };

    // Junta o rascunho às demais publicações ativas (substituindo a original se estiver editando)
    const activePeers = existingPublications.filter(
      (p) => p.esta_ativa_agora && p.id !== form.editingPubId
    );
    const mergedPool = [draftItem, ...activePeers].sort((a, b) => {
      if (a.ordem_prioridade !== b.ordem_prioridade) {
        return a.ordem_prioridade - b.ordem_prioridade;
      }
      // Em caso de mesma prioridade, mantém o rascunho em edição na frente para conferência imediata
      if (a.id === draftId) return -1;
      if (b.id === draftId) return 1;
      return 0;
    });

    const destaquesExplicitos = mergedPool
      .filter((p) => p.posicao_vitrine === "HERO_DESTAQUE")
      .slice(0, 4);

    const noticiasMural = mergedPool
      .filter((p) => p.posicao_vitrine !== "PORTAL_NOTICIAS")
      .slice(0, 4);
    const destaquesHero =
      destaquesExplicitos.length > 0 ? destaquesExplicitos : noticiasMural;

    const appearsInHero =
      destaquesHero.some((d) => d.id === draftId) ||
      noticiasMural.some((n) => n.id === draftId);

    return {
      draftItem,
      destaquesHero,
      noticiasHero: noticiasMural,
      appearsInHero,
      canSaveDirectly,
      pendingValidationHint,
    };
  }
}
