"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import AsyncActionButton from "@/components/AsyncActionButton";
import HeroEditorialStage from "@/components/marketing/HeroEditorialStage";
import { MarketingSocialSharePreviewCard } from "@/components/marketing/MarketingUtmShareModal";
import type { SimulatedMarketingVitrine } from "@/domain/marketing/MarketingDraftSimulator";
import type {
  MarketingInstitucionalInfo,
  PublicacaoMarketingItem,
} from "@/domain/marketing/MarketingTypes";

export type PreviewSurfaceMode = "HERO_HOME" | "ARTIGO_COMPLETO" | "SOCIAL_UTM";
export type PreviewViewportMode = "DESKTOP" | "MOBILE";

interface ArticlePreviewProps {
  item: PublicacaoMarketingItem;
  onBackToHeroPreview?: () => void;
}

/**
 * Renderização fiel da página `/noticias/[slug]` a partir do rascunho em memória,
 * bloqueando navegações acidentais para preservar o formulário aberto.
 */
export function MarketingArticlePreviewCard({
  item,
  onBackToHeroPreview,
}: ArticlePreviewProps) {
  const paragrafos = item.conteudo_completo
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <article aria-label="Pré-visualização da página completa da notícia">
      {onBackToHeroPreview ? (
        <div style={{ marginBottom: "0.85rem" }}>
          <button
            type="button"
            className="btn-outline-brand"
            onClick={onBackToHeroPreview}
          >
            ← Voltar à Prévia do Palco Principal (.hero-banner)
          </button>
        </div>
      ) : null}

      <div className="card" style={{ margin: 0 }}>
        <div className="edital-card-header" style={{ marginBottom: "0.75rem" }}>
          <span className="badge-status">{item.selo_editorial}</span>
          <span className="form-hint" style={{ margin: 0, fontWeight: 600 }}>
            Publicado em {item.data_publicacao_brt} às {item.hora_publicacao_brt} (Horário de
            Brasília)
          </span>
        </div>

        <h1
          style={{
            margin: "0 0 0.75rem",
            fontSize: "clamp(1.35rem, 2.4vw, 1.95rem)",
            color: "var(--navy-900)",
            lineHeight: 1.25,
          }}
        >
          {item.titulo}
        </h1>

        <p
          style={{
            margin: "0 0 1.25rem",
            fontSize: "1.04rem",
            color: "var(--muted)",
            fontWeight: 500,
            borderBottom: "1px solid var(--border-subtle)",
            paddingBottom: "1rem",
          }}
        >
          {item.resumo_hero}
        </p>

        {item.possui_imagem_social &&
        (item.imagem_social_preview_url || item.imagem_social_url) ? (
          <figure style={{ margin: "0 0 1.25rem" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.imagem_social_preview_url || item.imagem_social_url}
              alt={item.imagem_social_alt || item.titulo}
              style={{
                width: "100%",
                maxHeight: "420px",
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
              <div className="form-hint" style={{ margin: "0.15rem 0 0" }}>
                Destino público após salvar: <code>/editais/{item.certame_vinculado.slug}</code>
              </div>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
              <span
                className="btn-solid-brand"
                style={{ cursor: "default", opacity: 0.92 }}
                title="Botão demonstrativo no modo Pré-visualizar"
              >
                Acessar Página do Edital
              </span>
              <span
                className="btn-outline-brand"
                style={{ cursor: "default", opacity: 0.92 }}
                title="Botão demonstrativo no modo Pré-visualizar"
              >
                Inscrever-se / Área do Candidato
              </span>
            </div>
          </div>
        ) : item.cta_url && item.cta_url !== `/noticias/${item.slug}` ? (
          <div style={{ marginTop: "1.5rem" }}>
            <span
              className="btn-solid-brand"
              style={{ cursor: "default", opacity: 0.92 }}
              title={`Destino configurado: ${item.cta_url}`}
            >
              {item.cta_texto || "Acessar Link Oficial"}
            </span>
            <span className="form-hint" style={{ marginLeft: "0.65rem" }}>
              Destino: <code>{item.cta_url}</code>
            </span>
          </div>
        ) : null}
      </div>
    </article>
  );
}

interface MarketingDraftPreviewModalProps {
  open: boolean;
  institucional: MarketingInstitucionalInfo;
  simulation: SimulatedMarketingVitrine;
  isBusy: boolean;
  isSaving: boolean;
  onClose: () => void;
  onSaveNow: () => void;
}

export default function MarketingDraftPreviewModal({
  open,
  institucional,
  simulation,
  isBusy,
  isSaving,
  onClose,
  onSaveNow,
}: MarketingDraftPreviewModalProps) {
  const [mounted, setMounted] = useState(false);
  const [activeSurface, setActiveSurface] = useState<PreviewSurfaceMode>(
    simulation.draftItem.posicao_vitrine === "PORTAL_NOTICIAS"
      ? "ARTIGO_COMPLETO"
      : "HERO_HOME"
  );
  const [viewportMode, setViewportMode] = useState<PreviewViewportMode>("DESKTOP");
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setActiveSurface(
      simulation.draftItem.posicao_vitrine === "PORTAL_NOTICIAS"
        ? "ARTIGO_COMPLETO"
        : "HERO_HOME"
    );
    const raf = window.requestAnimationFrame(() => {
      closeBtnRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, simulation.draftItem.posicao_vitrine]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!mounted || !open) {
    return null;
  }

  const { draftItem } = simulation;
  const isPortalOnly = draftItem.posicao_vitrine === "PORTAL_NOTICIAS";

  return createPortal(
    <div
      className="confirm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mkt-draft-preview-title"
      style={{
        zIndex: 10030,
        padding: "1rem",
        alignItems: "center",
        justifyContent: "center",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: "min(1260px, 96vw)",
          maxHeight: "92vh",
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg, 12px)",
          boxShadow: "0 24px 60px rgba(15, 23, 42, 0.35)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Cabeçalho do Simulador de Pré-visualização */}
        <div
          style={{
            backgroundColor: "var(--navy-950)",
            color: "#ffffff",
            padding: "0.85rem 1.15rem",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            borderBottom: "1px solid rgba(255, 255, 255, 0.14)",
          }}
        >
          <div>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.45rem",
                fontSize: "0.74rem",
                fontWeight: 800,
                letterSpacing: "0.04em",
                textTransform: "uppercase",
                backgroundColor: "#fef3c7",
                color: "#92400e",
                padding: "0.18rem 0.6rem",
                borderRadius: "999px",
                marginBottom: "0.3rem",
              }}
            >
              Pré-visualização Dinâmica • Rascunho Não Salvo
            </div>
            <h2
              id="mkt-draft-preview-title"
              style={{ margin: 0, fontSize: "1.05rem", color: "#ffffff" }}
            >
              Como esta publicação ficará na Vitrine Pública e no Portal de Notícias
            </h2>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar pré-visualização e voltar ao formulário"
            style={{
              background: "rgba(255, 255, 255, 0.14)",
              color: "#ffffff",
              border: "1px solid rgba(255, 255, 255, 0.3)",
              borderRadius: "8px",
              padding: "0.38rem 0.75rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            ✕ Fechar Prévia
          </button>
        </div>

        {/* Barra de Controle: Superfície (Home Hero vs Página /noticias) + Dispositivo */}
        <div
          style={{
            backgroundColor: "var(--bg-alt, #f1f5f9)",
            borderBottom: "1px solid var(--border)",
            padding: "0.65rem 1.15rem",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.65rem",
          }}
        >
          <div
            role="tablist"
            aria-label="Escolher tela da pré-visualização"
            style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSurface === "HERO_HOME"}
              className={
                activeSurface === "HERO_HOME" ? "btn-solid-brand" : "btn-outline-brand"
              }
              onClick={() => setActiveSurface("HERO_HOME")}
            >
              1. Palco Principal na Home (.hero-banner)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSurface === "ARTIGO_COMPLETO"}
              className={
                activeSurface === "ARTIGO_COMPLETO"
                  ? "btn-solid-brand"
                  : "btn-outline-brand"
              }
              onClick={() => setActiveSurface("ARTIGO_COMPLETO")}
            >
              2. Página Completa da Notícia (/noticias)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSurface === "SOCIAL_UTM"}
              className={
                activeSurface === "SOCIAL_UTM"
                  ? "btn-solid-brand"
                  : "btn-outline-brand"
              }
              onClick={() => setActiveSurface("SOCIAL_UTM")}
            >
              3. Card Redes Sociais &amp; UTM
            </button>
          </div>

          <div
            role="group"
            aria-label="Alternar tamanho de tela"
            style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}
          >
            <span className="form-hint" style={{ margin: 0, fontWeight: 700 }}>
              Tela:
            </span>
            <button
              type="button"
              aria-pressed={viewportMode === "DESKTOP"}
              className={
                viewportMode === "DESKTOP" ? "btn-solid-brand" : "btn-outline-brand"
              }
              style={{ padding: "0.3rem 0.65rem", fontSize: "0.8rem" }}
              onClick={() => setViewportMode("DESKTOP")}
            >
              Computador (100%)
            </button>
            <button
              type="button"
              aria-pressed={viewportMode === "MOBILE"}
              className={
                viewportMode === "MOBILE" ? "btn-solid-brand" : "btn-outline-brand"
              }
              style={{ padding: "0.3rem 0.65rem", fontSize: "0.8rem" }}
              onClick={() => setViewportMode("MOBILE")}
            >
              Celular (390px)
            </button>
          </div>
        </div>

        {/* Área Central Rolável com Renderização Real dos Componentes */}
        <div
          style={{
            padding: "1.15rem",
            overflowY: "auto",
            backgroundColor: "var(--bg)",
            flex: "1 1 auto",
          }}
        >
          {!draftItem.visivel_externamente ? (
            <div
              style={{
                marginBottom: "0.9rem",
                padding: "0.65rem 0.95rem",
                borderRadius: "8px",
                border: "1px solid #f59e0b",
                backgroundColor: "#fffbeb",
                color: "#92400e",
                fontSize: "0.86rem",
                fontWeight: 600,
              }}
            >
              Modo Oculto Selecionado: a opção &ldquo;Disponibilizar imediatamente no Portal
              Público&rdquo; está desmarcada. Abaixo você vê como ela ficará assim que for
              liberada.
            </div>
          ) : null}

          {activeSurface === "HERO_HOME" && isPortalOnly ? (
            <div
              style={{
                marginBottom: "0.9rem",
                padding: "0.75rem 1rem",
                borderRadius: "8px",
                border: "1px solid var(--primary)",
                backgroundColor: "var(--surface)",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.65rem",
                fontSize: "0.88rem",
              }}
            >
              <span>
                <strong>Posição atual:</strong> <code>Somente no Portal /noticias</code> — esta
                publicação aparecerá na listagem de <code>/noticias</code> sem alterar o{" "}
                <code>.hero-banner</code> abaixo.
              </span>
              <button
                type="button"
                className="btn-outline-brand"
                onClick={() => setActiveSurface("ARTIGO_COMPLETO")}
              >
                Ver Página Completa da Notícia →
              </button>
            </div>
          ) : null}

          <div
            style={
              viewportMode === "MOBILE"
                ? {
                    maxWidth: "390px",
                    margin: "0 auto",
                    border: "2px dashed var(--border)",
                    borderRadius: "16px",
                    padding: "0.65rem",
                    backgroundColor: "var(--bg)",
                  }
                : undefined
            }
          >
            {activeSurface === "HERO_HOME" ? (
              <>
                <HeroEditorialStage
                  institucional={institucional}
                  destaquesHero={simulation.destaquesHero}
                  noticiasHero={simulation.noticiasHero}
                  modoPreview={true}
                  focusedSlugOverride={draftItem.slug}
                  disableNavigationInDraftPreview={true}
                  onDraftPreviewLinkClick={() => setActiveSurface("ARTIGO_COMPLETO")}
                />
                <p
                  className="form-hint"
                  style={{ margin: "0.6rem 0 0", textAlign: "center" }}
                >
                  Dica: clique em <strong>{draftItem.cta_texto}</strong> ou em{" "}
                  <strong>Ler publicação completa →</strong> dentro do banner acima para
                  testar a abertura da página completa da notícia.
                </p>
              </>
            ) : activeSurface === "ARTIGO_COMPLETO" ? (
              <MarketingArticlePreviewCard
                item={draftItem}
                onBackToHeroPreview={() => setActiveSurface("HERO_HOME")}
              />
            ) : (
              <MarketingSocialSharePreviewCard item={draftItem} />
            )}
          </div>
        </div>

        {/* Rodapé com Status de Preenchimento e Atalho Direto para Salvar */}
        <div
          style={{
            backgroundColor: "var(--surface)",
            borderTop: "1px solid var(--border)",
            padding: "0.8rem 1.15rem",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
          }}
        >
          <div style={{ fontSize: "0.84rem" }}>
            {simulation.canSaveDirectly ? (
              <span style={{ color: "#14532d", fontWeight: 700 }}>
                ✓ Campos obrigatórios preenchidos — pronto para salvar e publicar.
              </span>
            ) : (
              <span style={{ color: "#92400e", fontWeight: 600 }}>
                {simulation.pendingValidationHint}
              </span>
            )}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.55rem" }}>
            <button
              type="button"
              className="btn-outline-brand"
              onClick={onClose}
            >
              Voltar e Continuar Editando
            </button>
            <AsyncActionButton
              type="button"
              className="btn-solid-brand"
              disabled={!simulation.canSaveDirectly}
              anyBusy={isBusy}
              loading={isSaving}
              loadingLabel="Salvando publicação..."
              onClick={onSaveNow}
            >
              Salvar Publicação Agora
            </AsyncActionButton>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
