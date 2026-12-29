"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  UTM_CHANNEL_PRESETS,
  UtmLinkBuilder,
  type PublicacaoMarketingItem,
} from "@/domain/marketing/MarketingTypes";

interface SocialSharePreviewProps {
  item: PublicacaoMarketingItem;
  siteOrigin?: string;
  canEdit?: boolean;
  onEditImageOption?: () => void;
}

/**
 * Simulador fiel do Card OpenGraph / Twitter Summary Large Image exibido no
 * WhatsApp, Instagram/Meta, LinkedIn, Facebook e Telegram ao compartilhar links UTM.
 */
export function MarketingSocialSharePreviewCard({
  item,
  siteOrigin = "https://s2projetos.com.br",
  canEdit = false,
  onEditImageOption,
}: SocialSharePreviewProps) {
  const hasImage = Boolean(
    item.possui_imagem_social &&
      (item.imagem_social_preview_url || item.imagem_social_url)
  );
  const imgSrc = item.imagem_social_preview_url || item.imagem_social_url || "";

  let hostLabel = "s2projetos.com.br";
  try {
    hostLabel = new URL(siteOrigin).host || "s2projetos.com.br";
  } catch {
    hostLabel = "s2projetos.com.br";
  }

  return (
    <div
      style={{
        border: "1px solid var(--border)",
        borderRadius: "10px",
        padding: "0.85rem 1rem",
        backgroundColor: "var(--bg)",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.55rem",
          marginBottom: "0.65rem",
        }}
      >
        <div>
          <strong style={{ fontSize: "0.86rem", color: "var(--navy-900)" }}>
            Prévia dos Metadados em Redes Sociais (WhatsApp, LinkedIn, Instagram e Facebook)
          </strong>
          <div style={{ marginTop: "0.2rem" }}>
            {hasImage ? (
              <span className="badge-status" style={{ fontSize: "0.73rem" }}>
                ✓ Imagem Social Opcional Ativa (og:image • 1200×630)
              </span>
            ) : (
              <span className="form-hint" style={{ margin: 0, fontWeight: 600 }}>
                Modo somente texto • Imagem de compartilhamento não anexada (opcional)
              </span>
            )}
          </div>
        </div>

        {canEdit && onEditImageOption ? (
          <button
            type="button"
            className="btn-outline-brand"
            style={{ fontSize: "0.78rem", padding: "0.3rem 0.65rem", fontWeight: 700 }}
            onClick={onEditImageOption}
          >
            {hasImage
              ? "Trocar / Ajustar Imagem Opcional"
              : "+ Adicionar Imagem Opcional a esta Campanha"}
          </button>
        ) : null}
      </div>

      {/* Moldura realista de Card OpenGraph de Redes Sociais */}
      <div
        style={{
          maxWidth: "540px",
          border: "1px solid var(--border)",
          borderRadius: "10px",
          overflow: "hidden",
          backgroundColor: "var(--surface)",
          boxShadow: "var(--shadow-sm)",
        }}
      >
        {hasImage ? (
          <div
            style={{
              width: "100%",
              aspectRatio: "1.91 / 1",
              backgroundColor: "#0f172a",
              overflow: "hidden",
              borderBottom: "1px solid var(--border)",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imgSrc}
              alt={item.imagem_social_alt || item.titulo}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                display: "block",
              }}
            />
          </div>
        ) : null}

        <div style={{ padding: "0.75rem 0.9rem" }}>
          <div
            style={{
              fontSize: "0.72rem",
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.04em",
              color: "var(--muted)",
              marginBottom: "0.2rem",
            }}
          >
            {hostLabel} • {item.selo_editorial || "Comunicado Oficial"}
          </div>
          <div
            style={{
              fontWeight: 800,
              fontSize: "0.95rem",
              color: "var(--navy-900)",
              lineHeight: 1.3,
              marginBottom: "0.25rem",
            }}
          >
            {item.titulo}
          </div>
          <div
            style={{
              fontSize: "0.82rem",
              color: "var(--muted)",
              lineHeight: 1.4,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {item.resumo_hero}
          </div>
        </div>
      </div>
    </div>
  );
}

interface MarketingUtmShareModalProps {
  pub: PublicacaoMarketingItem | null;
  siteOrigin: string;
  canEdit: boolean;
  onClose: () => void;
  onCopiedLink: (channelLabel: string) => void;
  onOpenEditorImageSection: (pub: PublicacaoMarketingItem) => void;
}

export default function MarketingUtmShareModal({
  pub,
  siteOrigin,
  canEdit,
  onClose,
  onCopiedLink,
  onOpenEditorImageSection,
}: MarketingUtmShareModalProps) {
  const [mounted, setMounted] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!pub) return;
    const raf = window.requestAnimationFrame(() => {
      closeRef.current?.focus({ preventScroll: true });
    });
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [pub, onClose]);

  if (!mounted || !pub) {
    return null;
  }

  // Para garantir que o robô das redes sociais leia os metadados OpenGraph (og:image)
  // da notícia/campanha, usamos a página oficial da notícia quando o CTA não aponta para URL externa.
  const shareTargetPath =
    pub.cta_url && pub.cta_url.startsWith("https://")
      ? pub.cta_url
      : `/noticias/${pub.slug}`;

  return createPortal(
    <div
      className="confirm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="utm-builder-heading"
      style={{ zIndex: 10030, padding: "1rem" }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="confirm-modal-box"
        style={{
          maxWidth: "760px",
          width: "min(760px, 95vw)",
          maxHeight: "90vh",
          overflowY: "auto",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "0.75rem",
            marginBottom: "0.4rem",
          }}
        >
          <h2
            id="utm-builder-heading"
            style={{ margin: 0, color: "var(--navy-900)", fontSize: "1.15rem" }}
          >
            Links Rastreados (UTM) para Campanha: {pub.titulo}
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="btn-outline-brand"
            style={{ padding: "0.28rem 0.65rem", fontSize: "0.82rem" }}
            onClick={onClose}
          >
            ✕ Fechar
          </button>
        </div>

        <p className="form-hint" style={{ marginTop: 0, marginBottom: "0.85rem" }}>
          Utilize os links abaixo nos anúncios e divulgações. Ao colar qualquer um destes links nas
          redes sociais, os metadados (e a imagem opcional abaixo) serão exibidos automaticamente,
          contabilizando visitas e conversões na aba de Tráfego.
        </p>

        <div style={{ marginBottom: "1rem" }}>
          <MarketingSocialSharePreviewCard
            item={pub}
            siteOrigin={siteOrigin}
            canEdit={canEdit}
            onEditImageOption={() => onOpenEditorImageSection(pub)}
          />
        </div>

        <div style={{ display: "grid", gap: "0.6rem", marginBottom: "1rem" }}>
          {UTM_CHANNEL_PRESETS.map((preset) => {
            const trackedUrl = UtmLinkBuilder.buildTrackedUrl({
              siteOrigin,
              targetPath: shareTargetPath,
              source: preset.source,
              medium: preset.medium,
              campaign: pub.utm_campaign || pub.slug,
            });
            return (
              <div
                key={preset.source}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: "8px",
                  padding: "0.6rem 0.8rem",
                  backgroundColor: "var(--bg)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.5rem",
                    marginBottom: "0.25rem",
                  }}
                >
                  <strong style={{ fontSize: "0.85rem" }}>{preset.label}</strong>
                  <button
                    type="button"
                    className="btn-outline-brand"
                    style={{ fontSize: "0.75rem", padding: "0.2rem 0.55rem" }}
                    onClick={() => {
                      void navigator.clipboard?.writeText(trackedUrl);
                      onCopiedLink(preset.label);
                    }}
                  >
                    Copiar Link
                  </button>
                </div>
                <code style={{ fontSize: "0.76rem", wordBreak: "break-all" }}>
                  {trackedUrl}
                </code>
              </div>
            );
          })}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" className="btn-solid-brand" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
