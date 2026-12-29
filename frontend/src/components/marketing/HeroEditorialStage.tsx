"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { MouseEvent } from "react";
import type {
  MarketingInstitucionalInfo,
  PublicacaoMarketingItem,
} from "@/domain/marketing/MarketingTypes";

interface HeroEditorialStageProps {
  institucional: MarketingInstitucionalInfo;
  destaquesHero: PublicacaoMarketingItem[];
  noticiasHero: PublicacaoMarketingItem[];
  modoPreview?: boolean;
  focusedSlugOverride?: string;
  disableNavigationInDraftPreview?: boolean;
  onDraftPreviewLinkClick?: (targetHref: string, pub?: PublicacaoMarketingItem) => void;
}

/**
 * Palco Editorial Dinâmico do `<section class="hero-banner">` controlado pelo Marketing:
 * - Coluna Esquerda (1.45fr): Destaque / Campanha em Foco com seletor acessível por pílulas
 *   (ou Fallback Institucional Oficial quando não há campanha principal ativa);
 * - Coluna Direita (1fr): Mural de Notícias e Comunicados Oficiais com data BRT e link direto
 *   (ou Fallback dos Compromissos Institucionais quando ainda não há notícias publicadas).
 */
export default function HeroEditorialStage({
  institucional,
  destaquesHero,
  noticiasHero,
  modoPreview = false,
  focusedSlugOverride,
  disableNavigationInDraftPreview = false,
  onDraftPreviewLinkClick,
}: HeroEditorialStageProps) {
  const [selectedSlug, setSelectedSlug] = useState<string>(
    focusedSlugOverride || destaquesHero[0]?.slug || ""
  );

  useEffect(() => {
    if (focusedSlugOverride) {
      setSelectedSlug(focusedSlugOverride);
    }
  }, [focusedSlugOverride]);

  // Lista unificada do palco: permite que clicar em uma notícia da coluna direita
  // também possa destacá-la dinamicamente no palco principal esquerdo
  const poolPalco: PublicacaoMarketingItem[] = [...destaquesHero];
  for (const not of noticiasHero) {
    if (!poolPalco.some((d) => d.id === not.id)) {
      poolPalco.push(not);
    }
  }

  const activeIdx = Math.max(
    0,
    poolPalco.findIndex((item) => item.slug === selectedSlug)
  );
  const destaqueAtual = poolPalco.length > 0 ? poolPalco[activeIdx] : null;

  function trackHeroCtaClick(pub: PublicacaoMarketingItem) {
    if (disableNavigationInDraftPreview) return;
    try {
      const isMobile =
        typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches;
      void fetch("/api/marketing/evento", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo_evento: "CLIQUE_DESTAQUE_HERO",
          utm_campaign: pub.utm_campaign || pub.slug,
          dispositivo: isMobile ? "mobile" : "desktop",
          slug_referencia: pub.slug,
        }),
        keepalive: true,
      });
    } catch {
      // Telemetria não bloqueia navegação
    }
  }

  function handlePreviewSafeClick(
    e: MouseEvent<HTMLAnchorElement>,
    href: string,
    pub?: PublicacaoMarketingItem
  ) {
    if (!disableNavigationInDraftPreview) return;
    e.preventDefault();
    onDraftPreviewLinkClick?.(href, pub);
  }

  return (
    <section className="hero-banner" aria-labelledby="hero-heading">
      <div className="hero-grid">
        {/* Coluna Esquerda (1.45fr): Destaque Principal do Marketing ou Fallback Institucional */}
        <div>
          {destaqueAtual ? (
            <>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "0.5rem",
                  marginBottom: "0.85rem",
                }}
              >
                <span className="hero-tag" style={{ marginBottom: 0 }}>
                  {destaqueAtual.selo_editorial}
                  {destaqueAtual.data_publicacao_brt
                    ? ` • ${destaqueAtual.data_publicacao_brt}`
                    : ""}
                </span>

                {modoPreview && !destaqueAtual.esta_ativa_agora ? (
                  <span
                    style={{
                      fontSize: "0.74rem",
                      fontWeight: 800,
                      padding: "0.22rem 0.6rem",
                      borderRadius: "999px",
                      backgroundColor: "#fef3c7",
                      color: "#92400e",
                    }}
                  >
                    PRÉVIA INTERNA (INDISPONÍVEL AO PÚBLICO)
                  </span>
                ) : null}
              </div>

              <h1 id="hero-heading" className="hero-title">
                {destaqueAtual.titulo}
              </h1>
              <p className="hero-description">{destaqueAtual.resumo_hero}</p>

              <div className="btn-group">
                <Link
                  href={destaqueAtual.cta_url || `/noticias/${destaqueAtual.slug}`}
                  className="btn-primary"
                  onClick={(e) => {
                    if (disableNavigationInDraftPreview) {
                      handlePreviewSafeClick(
                        e,
                        destaqueAtual.cta_url || `/noticias/${destaqueAtual.slug}`,
                        destaqueAtual
                      );
                      return;
                    }
                    trackHeroCtaClick(destaqueAtual);
                  }}
                >
                  {destaqueAtual.cta_texto || "Ler Comunicado Completo"}
                </Link>
              </div>

              {/* Seletor Manual Acessível quando há múltiplas notícias/campanhas no Hero */}
              {poolPalco.length > 1 ? (
                <div
                  role="group"
                  aria-label="Alternar entre as notícias e destaques principais"
                  style={{
                    marginTop: "1.25rem",
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: "0.45rem",
                  }}
                >
                  <span style={{ fontSize: "0.78rem", color: "#cbd5e1", marginRight: "0.25rem" }}>
                    Em destaque:
                  </span>
                  {poolPalco.map((item, idx) => {
                    const selected = idx === activeIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={selected}
                        aria-label={`Notícia ${idx + 1}: ${item.titulo}`}
                        onClick={() => setSelectedSlug(item.slug)}
                        style={{
                          background: selected
                            ? "#ffffff"
                            : "rgba(255, 255, 255, 0.14)",
                          color: selected ? "var(--navy-950)" : "#f8fafc",
                          border: "1px solid rgba(255, 255, 255, 0.35)",
                          borderRadius: "999px",
                          padding: "0.24rem 0.7rem",
                          fontSize: "0.78rem",
                          fontWeight: 800,
                          cursor: "pointer",
                        }}
                      >
                        {String(idx + 1).padStart(2, "0")}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </>
          ) : (
            <>
              <span className="hero-tag">{institucional.hero_tag_padrao}</span>
              <h1 id="hero-heading" className="hero-title">
                {institucional.hero_titulo_padrao}
              </h1>
              <p className="hero-description">{institucional.hero_descricao_padrao}</p>
              <div className="btn-group">
                <Link
                  href="/noticias"
                  className="btn-primary"
                  onClick={(e) => handlePreviewSafeClick(e, "/noticias")}
                >
                  Ver Notícias e Comunicados
                </Link>
              </div>
            </>
          )}
        </div>

        {/* Coluna Direita (1fr): Mural de Notícias & Comunicados Oficiais (ou Fallback) */}
        <aside
          className="hero-pillars"
          aria-label={
            noticiasHero.length > 0
              ? "Últimas notícias e comunicados oficiais"
              : "Compromissos institucionais da S2 Projetos"
          }
        >
          {noticiasHero.length > 0 ? (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.5rem",
                  marginBottom: "0.75rem",
                }}
              >
                <h2 style={{ margin: 0 }}>Notícias &amp; Comunicados</h2>
                <Link
                  href="/noticias"
                  onClick={(e) => handlePreviewSafeClick(e, "/noticias")}
                  style={{
                    color: "#ccfbf1",
                    fontSize: "0.82rem",
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  Ver todas →
                </Link>
              </div>

              <ul className="pillar-list">
                {noticiasHero.map((not) => {
                  const isFocused = destaqueAtual?.id === not.id;
                  const noticiaHref = modoPreview
                    ? `/noticias/${not.slug}?preview=1`
                    : `/noticias/${not.slug}`;
                  const thumbSrc = not.possui_imagem_social
                    ? modoPreview
                      ? not.imagem_social_preview_url || not.imagem_social_url || ""
                      : not.imagem_social_url || ""
                    : "";
                  const hasThumb = Boolean(thumbSrc);

                  return (
                    <li
                      key={not.id}
                      className={
                        hasThumb ? "pillar-item pillar-item-with-thumb" : "pillar-item"
                      }
                      style={
                        isFocused
                          ? {
                              borderColor: "rgba(204, 251, 241, 0.65)",
                              backgroundColor: "rgba(255, 255, 255, 0.12)",
                            }
                          : undefined
                      }
                    >
                      {hasThumb ? (
                        <Link
                          href={noticiaHref}
                          className="pillar-thumb-box"
                          aria-hidden="true"
                          tabIndex={-1}
                          onClick={(e) => {
                            if (disableNavigationInDraftPreview) {
                              handlePreviewSafeClick(e, noticiaHref, not);
                              return;
                            }
                            if (noticiasHero.length > 1) {
                              e.preventDefault();
                              setSelectedSlug(not.slug);
                            }
                          }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={thumbSrc}
                            alt={not.imagem_social_alt || ""}
                            loading="lazy"
                            decoding="async"
                            className="pillar-thumb-img"
                          />
                        </Link>
                      ) : null}

                      <div className="pillar-item-body">
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            alignItems: "center",
                            gap: "0.4rem",
                            fontSize: "0.75rem",
                            color: "#ccfbf1",
                            marginBottom: "0.2rem",
                          }}
                        >
                          <span style={{ fontWeight: 800, textTransform: "uppercase" }}>
                            {not.selo_editorial}
                          </span>
                          {not.data_publicacao_brt ? (
                            <span style={{ color: "#cbd5e1" }}>
                              • {not.data_publicacao_brt}
                            </span>
                          ) : null}
                          {modoPreview && !not.esta_ativa_agora ? (
                            <span
                              style={{
                                backgroundColor: "#fef3c7",
                                color: "#92400e",
                                padding: "0.05rem 0.4rem",
                                borderRadius: "999px",
                                fontWeight: 800,
                              }}
                            >
                              Prévia
                            </span>
                          ) : null}
                        </div>

                        {noticiasHero.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => setSelectedSlug(not.slug)}
                            style={{
                              background: "none",
                              border: "none",
                              padding: 0,
                              textAlign: "left",
                              color: "#ffffff",
                              fontWeight: 700,
                              fontSize: "0.94rem",
                              cursor: "pointer",
                              lineHeight: 1.35,
                              display: "block",
                              width: "100%",
                            }}
                          >
                            {not.titulo}
                          </button>
                        ) : (
                          <Link
                            href={noticiaHref}
                            onClick={(e) => handlePreviewSafeClick(e, noticiaHref, not)}
                            style={{
                              color: "#ffffff",
                              fontWeight: 700,
                              fontSize: "0.94rem",
                              textDecoration: "none",
                              display: "block",
                              lineHeight: 1.35,
                            }}
                          >
                            {not.titulo}
                          </Link>
                        )}

                        <div style={{ marginTop: "0.3rem" }}>
                          <Link
                            href={noticiaHref}
                            onClick={(e) => handlePreviewSafeClick(e, noticiaHref, not)}
                            style={{
                              color: "#ccfbf1",
                              fontSize: "0.78rem",
                              fontWeight: 700,
                              textDecoration: "underline",
                            }}
                          >
                            Ler publicação completa →
                          </Link>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <>
              <h2>Compromissos em Cada Seleção</h2>
              <ul className="pillar-list">
                {institucional.compromissos_padrao.map((comp) => (
                  <li key={comp.titulo} className="pillar-item">
                    <strong>{comp.titulo}</strong>
                    {comp.descricao}
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </section>
  );
}
