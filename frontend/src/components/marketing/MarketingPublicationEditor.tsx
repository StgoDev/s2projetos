"use client";

import { useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import HeroEditorialStage from "@/components/marketing/HeroEditorialStage";
import MarketingDraftPreviewModal, {
  MarketingArticlePreviewCard,
} from "@/components/marketing/MarketingDraftPreviewModal";
import { MarketingSocialSharePreviewCard } from "@/components/marketing/MarketingUtmShareModal";
import {
  MarketingDraftSimulator,
  type CertamePreviewOption,
} from "@/domain/marketing/MarketingDraftSimulator";
import { MarketingImageUploadService } from "@/domain/marketing/MarketingImageUploadService";
import type {
  MarketingInstitucionalInfo,
  PublicacaoMarketingItem,
} from "@/domain/marketing/MarketingTypes";

export interface SavePublicationPayload {
  editingPubId: string | null;
  titulo: string;
  categoria: string;
  selo_editorial: string;
  resumo_hero: string;
  conteudo_completo: string;
  posicao_vitrine: string;
  certame_codigo: string;
  cta_texto: string;
  cta_url: string;
  utm_campaign: string;
  imagem_social_sha256: string;
  imagem_social_alt: string;
  remover_imagem_social: boolean;
  ordem_prioridade: number;
  visivel_externamente: boolean;
}

interface MarketingPublicationEditorProps {
  initialItem: PublicacaoMarketingItem | null;
  autoExpandImageSection?: boolean;
  institucional: MarketingInstitucionalInfo;
  existingPublications: PublicacaoMarketingItem[];
  certamesDisponiveis: CertamePreviewOption[];
  siteOrigin: string;
  isBusy: boolean;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (payload: SavePublicationPayload) => Promise<void>;
  onError: (message: string) => void;
}

/**
 * Tela Exclusiva sob Demanda para Criar ou Editar Notícia / Campanha do Hero (Regra 05 — SRP).
 * Desacoplada da tabela de consulta para eliminar confusão visual, mantendo campos
 * complementares (Imagem Social e Vínculo/UTM) como opções limpas e sob demanda.
 */
export default function MarketingPublicationEditor({
  initialItem,
  autoExpandImageSection = false,
  institucional,
  existingPublications,
  certamesDisponiveis,
  siteOrigin,
  isBusy,
  isSaving,
  onCancel,
  onSave,
  onError,
}: MarketingPublicationEditorProps) {
  const isEditing = Boolean(initialItem);

  const [titulo, setTitulo] = useState(initialItem?.titulo || "");
  const [categoria, setCategoria] = useState(
    initialItem?.categoria || "COMUNICADO_OFICIAL"
  );
  const [seloEditorial, setSeloEditorial] = useState(
    initialItem?.selo_editorial || "Comunicado Oficial"
  );
  const [posicaoVitrine, setPosicaoVitrine] = useState<string>(
    initialItem?.posicao_vitrine || "HERO_NOTICIA"
  );
  const [resumoHero, setResumoHero] = useState(initialItem?.resumo_hero || "");
  const [conteudoCompleto, setConteudoCompleto] = useState(
    initialItem?.conteudo_completo || ""
  );
  const [ordemPrioridade, setOrdemPrioridade] = useState<number>(
    initialItem?.ordem_prioridade ?? 10
  );
  const [visivelImediato, setVisivelImediato] = useState<boolean>(
    initialItem ? initialItem.visivel_externamente : true
  );

  // Opção 1 (Sob Demanda): Imagem Opcional para Compartilhamento em Redes Sociais e Links UTM
  const initialHasImage = Boolean(
    initialItem?.possui_imagem_social && initialItem?.imagem_social_sha256
  );
  const [imageSectionOpen, setImageSectionOpen] = useState<boolean>(
    autoExpandImageSection || initialHasImage
  );
  const [imagemSocialSha256, setImagemSocialSha256] = useState<string>(
    initialItem?.imagem_social_sha256 || ""
  );
  const [imagemSocialPreviewUrl, setImagemSocialPreviewUrl] = useState<string>(
    initialItem?.imagem_social_preview_url || initialItem?.imagem_social_url || ""
  );
  const [imagemSocialAlt, setImagemSocialAlt] = useState<string>(
    initialItem?.imagem_social_alt || ""
  );
  const [removerImagemSocial, setRemoverImagemSocial] = useState<boolean>(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [confirmRemoveImageOpen, setConfirmRemoveImageOpen] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Opção 2 (Sob Demanda): Vínculo com Edital, Botão CTA e Código UTM Personalizado
  const initialHasAdvanced = Boolean(
    initialItem?.certame_vinculado?.codigo ||
      (initialItem?.cta_url &&
        initialItem.cta_url !== `/noticias/${initialItem.slug}`) ||
      (initialItem?.utm_campaign && initialItem.utm_campaign !== initialItem.slug)
  );
  const [advancedSectionOpen, setAdvancedSectionOpen] =
    useState<boolean>(initialHasAdvanced);
  const [certameCodigo, setCertameCodigo] = useState(
    initialItem?.certame_vinculado?.codigo || ""
  );
  const [ctaTexto, setCtaTexto] = useState(initialItem?.cta_texto || "");
  const [ctaUrl, setCtaUrl] = useState(initialItem?.cta_url || "");
  const [utmCampaign, setUtmCampaign] = useState(initialItem?.utm_campaign || "");

  // Modos de Pré-visualização Dinâmica (0ms)
  const [draftPreviewOpen, setDraftPreviewOpen] = useState(false);
  const [liveInlinePreview, setLiveInlinePreview] = useState(false);
  const [inlinePreviewSurface, setInlinePreviewSurface] = useState<
    "HERO_HOME" | "ARTIGO_COMPLETO" | "SOCIAL_UTM"
  >("HERO_HOME");

  const draftSimulation = MarketingDraftSimulator.simulate({
    form: {
      editingPubId: initialItem?.id || null,
      titulo,
      categoria,
      seloEditorial,
      posicaoVitrine,
      resumoHero,
      conteudoCompleto,
      certameCodigo,
      ctaTexto,
      ctaUrl,
      utmCampaign,
      imagemSocialSha256: removerImagemSocial ? "" : imagemSocialSha256,
      imagemSocialAlt: removerImagemSocial ? "" : imagemSocialAlt,
      imagemSocialPreviewUrl: removerImagemSocial ? "" : imagemSocialPreviewUrl,
      ordemPrioridade,
      visivelExternamente: visivelImediato,
    },
    existingPublications,
    certamesDisponiveis,
  });

  async function handleSelectImageFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const clientError = await MarketingImageUploadService.validateClientMagicBytes(file);
    if (clientError) {
      onError(clientError);
      return;
    }

    setUploadPercent(5);
    try {
      const uploaded = await MarketingImageUploadService.uploadWithProgress({
        file,
        onProgress: (pct) => setUploadPercent(pct),
      });
      setImagemSocialSha256(uploaded.sha256);
      setImagemSocialPreviewUrl(uploaded.imagem_social_preview_url);
      setRemoverImagemSocial(false);
      if (!imagemSocialAlt.trim() && titulo.trim()) {
        setImagemSocialAlt(titulo.trim().slice(0, 180));
      }
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : "Não foi possível enviar a imagem de compartilhamento."
      );
    } finally {
      setUploadPercent(null);
    }
  }

  function confirmarRemocaoImagem() {
    setImagemSocialSha256("");
    setImagemSocialPreviewUrl("");
    setImagemSocialAlt("");
    setRemoverImagemSocial(true);
    setConfirmRemoveImageOpen(false);
  }

  function montarPayload(): SavePublicationPayload {
    return {
      editingPubId: initialItem?.id || null,
      titulo,
      categoria,
      selo_editorial: seloEditorial,
      resumo_hero: resumoHero,
      conteudo_completo: conteudoCompleto,
      posicao_vitrine: posicaoVitrine,
      certame_codigo: certameCodigo,
      cta_texto: ctaTexto,
      cta_url: ctaUrl,
      utm_campaign: utmCampaign,
      imagem_social_sha256: removerImagemSocial ? "" : imagemSocialSha256,
      imagem_social_alt: removerImagemSocial ? "" : imagemSocialAlt,
      remover_imagem_social: removerImagemSocial,
      ordem_prioridade: ordemPrioridade,
      visivel_externamente: visivelImediato,
    };
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    await onSave(montarPayload());
  }

  const hasCurrentImage = Boolean(!removerImagemSocial && imagemSocialSha256);

  return (
    <section className="card" aria-labelledby="mkt-editor-heading">
      <MarketingDraftPreviewModal
        open={draftPreviewOpen}
        institucional={institucional}
        simulation={draftSimulation}
        isBusy={isBusy}
        isSaving={isSaving}
        onClose={() => setDraftPreviewOpen(false)}
        onSaveNow={() => {
          void onSave(montarPayload());
        }}
      />

      {/* Confirmação Obrigatória para Remover Imagem Anexada (Regra 05 §2) */}
      {confirmRemoveImageOpen ? (
        <div
          className="confirm-modal-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="mkt-remove-img-title"
          aria-describedby="mkt-remove-img-desc"
        >
          <div className="confirm-modal-box" style={{ maxWidth: "520px" }}>
            <h2 id="mkt-remove-img-title" style={{ marginTop: 0, color: "#991b1b" }}>
              Remover Imagem de Compartilhamento Social?
            </h2>
            <p id="mkt-remove-img-desc" style={{ margin: "0.35rem 0 0.75rem" }}>
              Confirme os dados do item abaixo antes de desvincular a imagem dos metadados de redes
              sociais e links UTM:
            </p>
            <div className="confirm-modal-target" style={{ fontSize: "0.86rem" }}>
              <div>
                <strong>Publicação:</strong> {titulo || "(Rascunho em edição)"}
              </div>
              <div>
                <strong>Hash SHA-256 da Imagem:</strong>{" "}
                <code>{imagemSocialSha256.slice(0, 24)}...</code>
              </div>
              <div>
                <strong>Efeito:</strong> A notícia continuará funcionando normalmente, voltando ao
                compartilhamento textual limpo sem imagem.
              </div>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "0.6rem",
                marginTop: "1rem",
              }}
            >
              <button
                type="button"
                className="btn-outline-brand"
                autoFocus
                onClick={() => setConfirmRemoveImageOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn-danger-solid"
                onClick={confirmarRemocaoImagem}
              >
                Confirmar Remoção da Imagem
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Barra Superior Clara do Editor Dedicado */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          paddingBottom: "0.95rem",
          marginBottom: "1.1rem",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.75rem" }}>
          <button
            type="button"
            className="btn-outline-brand"
            disabled={isBusy}
            onClick={onCancel}
          >
            ← Voltar para a Lista de Publicações
          </button>

          <div>
            <span className="badge-status" style={{ fontSize: "0.73rem" }}>
              {isEditing ? "Modo Edição" : "Novo Cadastro"}
            </span>
            <h2 id="mkt-editor-heading" style={{ margin: "0.2rem 0 0", fontSize: "1.2rem" }}>
              {isEditing
                ? `Editar: ${initialItem?.titulo}`
                : "Nova Notícia ou Campanha para o Hero e /noticias"}
            </h2>
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          <button
            type="button"
            aria-pressed={liveInlinePreview}
            className={liveInlinePreview ? "btn-solid-brand" : "btn-outline-brand"}
            style={{ fontSize: "0.82rem", padding: "0.38rem 0.72rem" }}
            onClick={() => setLiveInlinePreview((prev) => !prev)}
          >
            {liveInlinePreview
              ? "● Preview ao Vivo Ativo"
              : "Preview ao Vivo abaixo do formulário"}
          </button>

          <button
            type="button"
            className="btn-outline-brand"
            style={{ fontWeight: 700 }}
            onClick={() => setDraftPreviewOpen(true)}
          >
            Pré-visualizar
          </button>
        </div>
      </div>

      <form onSubmit={handleFormSubmit}>
        {/* BLOCO 1: Campos Essenciais da Notícia / Campanha */}
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            padding: "1rem 1.1rem",
            backgroundColor: "var(--bg)",
            marginBottom: "1rem",
          }}
        >
          <h3 style={{ marginTop: 0, marginBottom: "0.75rem", fontSize: "1rem" }}>
            1. Conteúdo Principal e Posição na Vitrine
          </h3>

          <div className="form-grid-12">
            <div className="form-field col-5">
              <label htmlFor="pub-pos" className="form-label">
                Onde Exibir na Vitrine (Posição no Hero) *
              </label>
              <select
                id="pub-pos"
                className="form-select"
                value={posicaoVitrine}
                onChange={(e) => setPosicaoVitrine(e.target.value)}
              >
                <option value="HERO_DESTAQUE">
                  Destaque Principal do Hero (Esquerda) + /noticias
                </option>
                <option value="HERO_NOTICIA">
                  Mural de Notícias do Hero (Direita) + /noticias
                </option>
                <option value="PORTAL_NOTICIAS">Somente no Portal /noticias</option>
              </select>
            </div>

            <div className="form-field col-4">
              <label htmlFor="pub-cat" className="form-label">
                Categoria *
              </label>
              <select
                id="pub-cat"
                className="form-select"
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
              >
                <option value="INSCRICOES_ABERTAS">Inscrições Abertas</option>
                <option value="COMUNICADO_OFICIAL">Comunicado Oficial</option>
                <option value="RESULTADO_CONVOCACAO">Resultados &amp; Convocações</option>
                <option value="CAMPANHA_CERTAME">Campanha de Certame</option>
                <option value="INSTITUCIONAL_B2G">Institucional / Órgãos Públicos</option>
              </select>
            </div>

            <div className="form-field col-3">
              <label htmlFor="pub-selo" className="form-label">
                Selo de Destaque
              </label>
              <input
                id="pub-selo"
                type="text"
                className="form-input"
                placeholder="Ex.: Aviso Oficial"
                value={seloEditorial}
                onChange={(e) => setSeloEditorial(e.target.value)}
              />
            </div>

            <div className="form-field col-9">
              <label htmlFor="pub-titulo" className="form-label">
                Título Principal (Manchete no Hero e em /noticias) *
              </label>
              <input
                id="pub-titulo"
                type="text"
                required
                className="form-input"
                placeholder="Ex.: Aviso Oficial — Processo Seletivo Simplificado..."
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
              />
            </div>

            <div className="form-field col-3">
              <label htmlFor="pub-prio" className="form-label">
                Prioridade (1 = Topo)
              </label>
              <input
                id="pub-prio"
                type="number"
                min={1}
                max={999}
                className="form-input"
                value={ordemPrioridade}
                onChange={(e) => setOrdemPrioridade(Number(e.target.value))}
              />
            </div>

            <div className="form-field col-12">
              <label htmlFor="pub-resumo" className="form-label">
                Resumo Objetivo para o Hero e Compartilhamento (até 360 caracteres) *
              </label>
              <textarea
                id="pub-resumo"
                rows={2}
                required
                maxLength={360}
                className="form-input"
                placeholder="Síntese clara exibida abaixo do título no Hero e na descrição das redes sociais..."
                value={resumoHero}
                onChange={(e) => setResumoHero(e.target.value)}
              />
            </div>

            <div className="form-field col-12">
              <label htmlFor="pub-conteudo" className="form-label">
                Texto Completo da Notícia / Comunicado (exibido em /noticias/[slug]) *
              </label>
              <textarea
                id="pub-conteudo"
                rows={6}
                required
                className="form-input"
                placeholder="Redija o comunicado completo com orientações, datas e informações oficiais..."
                value={conteudoCompleto}
                onChange={(e) => setConteudoCompleto(e.target.value)}
              />
            </div>

            <div className="form-field col-12">
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={visivelImediato}
                  onChange={(e) => setVisivelImediato(e.target.checked)}
                />
                <span>
                  Disponibilizar imediatamente no Portal Público (desmarque para salvar oculta e
                  liberar somente depois)
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* BLOCO 2 (OPÇÃO SOB DEMANDA): Imagem Opcional para Redes Sociais e Links UTM */}
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            padding: "0.95rem 1.1rem",
            backgroundColor: "var(--surface)",
            marginBottom: "1rem",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.65rem",
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: "0.98rem" }}>
                2. Imagem para Compartilhamento em Redes Sociais e Links UTM{" "}
                <span className="form-hint" style={{ fontWeight: 600 }}>
                  (Opcional)
                </span>
              </h3>
              <p className="form-hint" style={{ margin: "0.2rem 0 0" }}>
                Usada nos metadados OpenGraph ao compartilhar no WhatsApp, Instagram, Facebook,
                LinkedIn e nos Links Rastreados (UTM). Recomendado: <code>1200 × 630 px</code>{" "}
                (PNG, JPG ou WebP até 5 MB).
              </p>
            </div>

            <button
              type="button"
              aria-expanded={imageSectionOpen}
              className={imageSectionOpen ? "btn-outline-brand" : "btn-solid-brand"}
              style={{ fontSize: "0.82rem", padding: "0.36rem 0.75rem" }}
              onClick={() => setImageSectionOpen((prev) => !prev)}
            >
              {imageSectionOpen
                ? "Ocultar Opção de Imagem"
                : hasCurrentImage
                  ? "Ver / Editar Imagem Anexada"
                  : "+ Adicionar Imagem de Compartilhamento (Opcional)"}
            </button>
          </div>

          {imageSectionOpen ? (
            <div
              style={{
                marginTop: "0.9rem",
                paddingTop: "0.9rem",
                borderTop: "1px solid var(--border-subtle)",
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: "none" }}
                onChange={(e) => {
                  void handleSelectImageFile(e);
                }}
              />

              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "0.6rem",
                  marginBottom: "0.85rem",
                }}
              >
                <button
                  type="button"
                  className="btn-solid-brand"
                  disabled={isBusy || uploadPercent !== null}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {hasCurrentImage
                    ? "Substituir Imagem (PNG, JPG ou WebP)"
                    : "Selecionar Imagem do Computador (PNG, JPG ou WebP)"}
                </button>

                {hasCurrentImage ? (
                  <button
                    type="button"
                    className="btn-danger-outline"
                    disabled={isBusy || uploadPercent !== null}
                    onClick={() => setConfirmRemoveImageOpen(true)}
                  >
                    Remover Imagem
                  </button>
                ) : null}
              </div>

              {uploadPercent !== null ? (
                <div
                  role="progressbar"
                  aria-valuenow={uploadPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Progresso do envio da imagem social"
                  style={{
                    marginBottom: "0.85rem",
                    padding: "0.65rem 0.85rem",
                    borderRadius: "8px",
                    border: "1px solid var(--primary)",
                    backgroundColor: "var(--bg)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.82rem",
                      fontWeight: 700,
                      marginBottom: "0.35rem",
                    }}
                  >
                    <span>Enviando e validando assinatura binária da imagem...</span>
                    <span>{uploadPercent}%</span>
                  </div>
                  <div
                    style={{
                      height: "8px",
                      borderRadius: "999px",
                      backgroundColor: "#e2e8f0",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        width: `${uploadPercent}%`,
                        height: "100%",
                        backgroundColor: "#7f1d1d",
                        transition: "width 0.2s ease",
                      }}
                    />
                  </div>
                </div>
              ) : null}

              {hasCurrentImage ? (
                <div className="form-field" style={{ marginBottom: "0.85rem" }}>
                  <label htmlFor="pub-img-alt" className="form-label">
                    Texto Alternativo da Imagem (Acessibilidade e Metadado og:image:alt)
                  </label>
                  <input
                    id="pub-img-alt"
                    type="text"
                    maxLength={180}
                    className="form-input"
                    placeholder="Ex.: Card oficial do Comunicado sobre o Processo Seletivo de Buriti dos Lopes-PI"
                    value={imagemSocialAlt}
                    onChange={(e) => setImagemSocialAlt(e.target.value)}
                  />
                </div>
              ) : null}

              <MarketingSocialSharePreviewCard
                item={draftSimulation.draftItem}
                siteOrigin={siteOrigin}
              />
            </div>
          ) : null}
        </div>

        {/* BLOCO 3 (OPÇÃO SOB DEMANDA): Vínculo com Edital, Botão CTA e Código UTM */}
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            padding: "0.95rem 1.1rem",
            backgroundColor: "var(--surface)",
            marginBottom: "1rem",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.65rem",
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: "0.98rem" }}>
                3. Vínculo com Edital, Botão de Ação (CTA) e Código UTM{" "}
                <span className="form-hint" style={{ fontWeight: 600 }}>
                  (Opcional)
                </span>
              </h3>
              <p className="form-hint" style={{ margin: "0.2rem 0 0" }}>
                Se não preenchido, o botão direcionará automaticamente para a leitura completa da
                notícia com código UTM baseado no título.
              </p>
            </div>

            <button
              type="button"
              aria-expanded={advancedSectionOpen}
              className="btn-outline-brand"
              style={{ fontSize: "0.82rem", padding: "0.36rem 0.75rem" }}
              onClick={() => setAdvancedSectionOpen((prev) => !prev)}
            >
              {advancedSectionOpen
                ? "Ocultar Opções Avançadas"
                : "Configurar Edital / CTA / UTM (Opcional)"}
            </button>
          </div>

          {advancedSectionOpen ? (
            <div
              className="form-grid-12"
              style={{
                marginTop: "0.9rem",
                paddingTop: "0.9rem",
                borderTop: "1px solid var(--border-subtle)",
              }}
            >
              <div className="form-field col-4">
                <label htmlFor="pub-certame" className="form-label">
                  Vincular a Edital Oficial (Opcional)
                </label>
                <select
                  id="pub-certame"
                  className="form-select"
                  value={certameCodigo}
                  onChange={(e) => setCertameCodigo(e.target.value)}
                >
                  <option value="">Sem vínculo direto a edital</option>
                  {certamesDisponiveis.map((c) => (
                    <option key={c.codigo} value={c.codigo}>
                      {c.codigo} — {c.titulo}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field col-3">
                <label htmlFor="pub-cta-txt" className="form-label">
                  Texto do Botão (CTA)
                </label>
                <input
                  id="pub-cta-txt"
                  type="text"
                  className="form-input"
                  placeholder="Ex.: Ler Comunicado Completo"
                  value={ctaTexto}
                  onChange={(e) => setCtaTexto(e.target.value)}
                />
              </div>

              <div className="form-field col-3">
                <label htmlFor="pub-cta-url" className="form-label">
                  Link Destino (Opcional)
                </label>
                <input
                  id="pub-cta-url"
                  type="text"
                  className="form-input"
                  placeholder="Ex.: /editais ou deixe vazio"
                  value={ctaUrl}
                  onChange={(e) => setCtaUrl(e.target.value)}
                />
              </div>

              <div className="form-field col-2">
                <label htmlFor="pub-utm" className="form-label">
                  Código UTM
                </label>
                <input
                  id="pub-utm"
                  type="text"
                  className="form-input"
                  placeholder="buriti_2027"
                  value={utmCampaign}
                  onChange={(e) => setUtmCampaign(e.target.value)}
                />
              </div>
            </div>
          ) : null}
        </div>

        {/* Barra Final de Ações do Editor */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.65rem",
            paddingTop: "0.5rem",
          }}
        >
          <button
            type="button"
            className="btn-outline-brand"
            disabled={isBusy}
            onClick={onCancel}
          >
            ← Cancelar e Voltar à Lista
          </button>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.55rem" }}>
            <button
              type="button"
              className="btn-outline-brand"
              style={{ fontWeight: 700 }}
              onClick={() => setDraftPreviewOpen(true)}
            >
              Pré-visualizar
            </button>

            <AsyncActionButton
              type="submit"
              className="btn-solid-brand"
              anyBusy={isBusy}
              loading={isSaving}
              loadingLabel="Salvando publicação..."
            >
              Salvar Publicação
            </AsyncActionButton>
          </div>
        </div>

        {liveInlinePreview ? (
          <div
            role="region"
            aria-label="Pré-visualização ao vivo do rascunho"
            style={{
              marginTop: "1.2rem",
              paddingTop: "1.1rem",
              borderTop: "1px dashed var(--border)",
            }}
          >
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.55rem",
                marginBottom: "0.75rem",
              }}
            >
              <strong style={{ color: "var(--navy-900)", fontSize: "0.9rem" }}>
                Preview ao Vivo (atualiza enquanto você digita — rascunho ainda não salvo)
              </strong>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                <button
                  type="button"
                  className={
                    inlinePreviewSurface === "HERO_HOME"
                      ? "btn-solid-brand"
                      : "btn-outline-brand"
                  }
                  style={{ fontSize: "0.78rem", padding: "0.26rem 0.6rem" }}
                  onClick={() => setInlinePreviewSurface("HERO_HOME")}
                >
                  Palco Principal (.hero-banner)
                </button>
                <button
                  type="button"
                  className={
                    inlinePreviewSurface === "ARTIGO_COMPLETO"
                      ? "btn-solid-brand"
                      : "btn-outline-brand"
                  }
                  style={{ fontSize: "0.78rem", padding: "0.26rem 0.6rem" }}
                  onClick={() => setInlinePreviewSurface("ARTIGO_COMPLETO")}
                >
                  Página Completa (/noticias)
                </button>
                <button
                  type="button"
                  className={
                    inlinePreviewSurface === "SOCIAL_UTM"
                      ? "btn-solid-brand"
                      : "btn-outline-brand"
                  }
                  style={{ fontSize: "0.78rem", padding: "0.26rem 0.6rem" }}
                  onClick={() => setInlinePreviewSurface("SOCIAL_UTM")}
                >
                  Card Redes Sociais &amp; UTM
                </button>
              </div>
            </div>

            {inlinePreviewSurface === "HERO_HOME" ? (
              <HeroEditorialStage
                institucional={institucional}
                destaquesHero={draftSimulation.destaquesHero}
                noticiasHero={draftSimulation.noticiasHero}
                modoPreview={true}
                focusedSlugOverride={draftSimulation.draftItem.slug}
                disableNavigationInDraftPreview={true}
                onDraftPreviewLinkClick={() =>
                  setInlinePreviewSurface("ARTIGO_COMPLETO")
                }
              />
            ) : inlinePreviewSurface === "ARTIGO_COMPLETO" ? (
              <MarketingArticlePreviewCard
                item={draftSimulation.draftItem}
                onBackToHeroPreview={() => setInlinePreviewSurface("HERO_HOME")}
              />
            ) : (
              <MarketingSocialSharePreviewCard
                item={draftSimulation.draftItem}
                siteOrigin={siteOrigin}
              />
            )}
          </div>
        ) : null}
      </form>
    </section>
  );
}
