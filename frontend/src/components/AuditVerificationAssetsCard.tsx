"use client";

import { useState } from "react";

export interface AuditVerificationAssetsCardProps {
  candidatoId: string;
  displayName: string;
  profileKind: string;
  cadastroVerificado: boolean | null;
  verificadoEmBrt?: string;
  possuiFoto: boolean;
  fotoSha256?: string;
  possuiDocumento: boolean;
  docTipoLabel?: string;
  docSha256?: string;
  variant?: "modal" | "banner" | "compact";
}

function buildInitials(name: string): string {
  const clean = (name || "").replace(/^@/, "").trim();
  if (!clean) return "S2";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Componente OOP coeso (SOLID SRP — Regra 01, Regra 05 e Regra 06) para exibição
 * da Imagem de Identificação Cadastrada e acesso auditado ao Documento Oficial com Foto
 * armazenados exclusivamente no cofre privado `s2-docs-private`.
 */
export default function AuditVerificationAssetsCard({
  candidatoId,
  displayName,
  profileKind,
  cadastroVerificado,
  verificadoEmBrt = "",
  possuiFoto,
  fotoSha256 = "",
  possuiDocumento,
  docTipoLabel = "",
  docSha256 = "",
  variant = "modal",
}: AuditVerificationAssetsCardProps) {
  const [imgLoadFailed, setImgLoadFailed] = useState(false);
  const [zoomAberto, setZoomAberto] = useState(false);

  const canStreamFoto = Boolean(candidatoId && possuiFoto);
  const canStreamDoc = Boolean(candidatoId && possuiDocumento);
  const hasAnyAsset = canStreamFoto || canStreamDoc;

  const fotoPreviewUrl = canStreamFoto
    ? `/api/gestao/auditoria/candidatos/${encodeURIComponent(candidatoId)}/foto?v=${encodeURIComponent(
        fotoSha256.slice(0, 12) || "1"
      )}`
    : "";
  const fotoAuditadaUrl = canStreamFoto
    ? `/api/gestao/auditoria/candidatos/${encodeURIComponent(
        candidatoId
      )}/foto?registrar_auditoria=1`
    : "";
  const docAuditadoUrl = canStreamDoc
    ? `/api/gestao/auditoria/candidatos/${encodeURIComponent(candidatoId)}/documento`
    : "";

  // Perfis automatizados de sistema (workers/webhooks) não possuem mídia civil
  if (profileKind === "SISTEMA_AUTOMATIZADO") {
    return null;
  }

  let statusPillText = "Validação Cadastral Pendente";
  let statusPillBg = "#fef3c7";
  let statusPillFg = "#92400e";

  if (cadastroVerificado) {
    statusPillText = "✓ Usuário Validado (Imagem + Documento)";
    statusPillBg = "var(--badge-open-bg)";
    statusPillFg = "var(--badge-open-fg)";
  } else if (hasAnyAsset) {
    statusPillText = "Validação Parcial (1 de 2 itens enviados)";
    statusPillBg = "#e0f2fe";
    statusPillFg = "#075985";
  } else if (profileKind === "OPERADOR_STAFF") {
    statusPillText = "Credencial Corporativa RBAC (Sem Mídia Civil)";
    statusPillBg = "#f1f5f9";
    statusPillFg = "#334155";
  }

  const avatarWidth = variant === "compact" ? 58 : 74;
  const avatarHeight = variant === "compact" ? 72 : 92;

  return (
    <div
      aria-label={`Imagem cadastrada e documento de validação de ${displayName}`}
      style={{
        marginTop: variant === "banner" ? "0.85rem" : "0.75rem",
        padding: variant === "compact" ? "0.65rem 0.75rem" : "0.85rem",
        backgroundColor: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-md)",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.45rem",
          marginBottom: "0.65rem",
        }}
      >
        <strong style={{ fontSize: "0.83rem", color: "var(--navy-900)" }}>
          Conferência Visual &amp; Documental (Cofre Privado LGPD)
        </strong>
        <span
          style={{
            fontSize: "0.72rem",
            fontWeight: 700,
            padding: "0.14rem 0.5rem",
            borderRadius: "999px",
            backgroundColor: statusPillBg,
            color: statusPillFg,
          }}
        >
          {statusPillText}
        </span>
      </div>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-start",
          gap: "0.85rem",
        }}
      >
        {/* Moldura da Imagem Cadastrada */}
        <div
          style={{
            width: `${avatarWidth}px`,
            height: `${avatarHeight}px`,
            borderRadius: "10px",
            overflow: "hidden",
            border: canStreamFoto
              ? "2px solid var(--primary)"
              : "1px dashed var(--border)",
            backgroundColor: "var(--bg)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          {canStreamFoto && !imgLoadFailed ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={fotoPreviewUrl}
              alt={`Imagem cadastrada de ${displayName}`}
              onError={() => setImgLoadFailed(true)}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                display: "block",
              }}
            />
          ) : (
            <span
              aria-hidden="true"
              style={{
                fontWeight: 800,
                fontSize: "0.95rem",
                color: "var(--muted)",
              }}
            >
              {buildInitials(displayName)}
            </span>
          )}
        </div>

        {/* Metadados e Botões de Acesso Privado */}
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          {verificadoEmBrt ? (
            <div
              style={{
                fontSize: "0.78rem",
                color: "var(--badge-open-fg)",
                fontWeight: 700,
                marginBottom: "0.25rem",
              }}
            >
              Validado em: {verificadoEmBrt} (BRT)
            </div>
          ) : null}

          <div style={{ fontSize: "0.8rem", color: "var(--text)", marginBottom: "0.2rem" }}>
            <strong>Imagem Cadastrada:</strong>{" "}
            {canStreamFoto ? (
              <>
                Disponível no cofre{" "}
                {fotoSha256 ? (
                  <code style={{ fontSize: "0.74rem" }}>
                    SHA-256: {fotoSha256.slice(0, 14)}…
                  </code>
                ) : null}
              </>
            ) : (
              <span style={{ color: "var(--muted)" }}>Não anexada neste perfil</span>
            )}
          </div>

          <div style={{ fontSize: "0.8rem", color: "var(--text)", marginBottom: "0.55rem" }}>
            <strong>Documento Cadastrado:</strong>{" "}
            {canStreamDoc ? (
              <>
                {docTipoLabel || "Documento Oficial com Foto"}{" "}
                {docSha256 ? (
                  <code style={{ fontSize: "0.74rem" }}>
                    SHA-256: {docSha256.slice(0, 14)}…
                  </code>
                ) : null}
              </>
            ) : (
              <span style={{ color: "var(--muted)" }}>Não anexado neste perfil</span>
            )}
          </div>

          {hasAnyAsset ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
              {canStreamFoto ? (
                <button
                  type="button"
                  className="btn-outline-brand"
                  style={{ fontSize: "0.77rem", padding: "0.28rem 0.6rem" }}
                  onClick={() => setZoomAberto((prev) => !prev)}
                >
                  {zoomAberto ? "Recolher Imagem" : "Ampliar Imagem Cadastrada"}
                </button>
              ) : null}

              {canStreamDoc ? (
                <a
                  href={docAuditadoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-solid-brand"
                  style={{
                    fontSize: "0.77rem",
                    padding: "0.28rem 0.65rem",
                    textDecoration: "none",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.3rem",
                  }}
                >
                  Acessar Documento Cadastrado ↗
                </a>
              ) : null}
            </div>
          ) : (
            <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
              {profileKind === "OPERADOR_STAFF"
                ? "Operadores administrativos RBAC utilizam credencial institucional; a imagem 3x4 e o documento oficial com foto aplicam-se aos perfis validados de candidato."
                : "Assim que o usuário concluir o envio da foto e do documento oficial com foto, ambos ficarão acessíveis aqui com auditoria LGPD."}
            </div>
          )}
        </div>
      </div>

      {/* Pré-visualização ampliada inline sem deslocar rolagem da tela */}
      {zoomAberto && canStreamFoto ? (
        <div
          style={{
            marginTop: "0.75rem",
            padding: "0.75rem",
            backgroundColor: "var(--bg)",
            border: "1px solid var(--border-subtle)",
            borderRadius: "8px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "0.5rem",
          }}
        >
          {!imgLoadFailed ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={fotoPreviewUrl}
              alt={`Visualização ampliada da imagem cadastrada de ${displayName}`}
              style={{
                maxWidth: "260px",
                maxHeight: "320px",
                borderRadius: "10px",
                border: "1px solid var(--border)",
                objectFit: "contain",
                backgroundColor: "#ffffff",
              }}
            />
          ) : (
            <p className="form-hint" style={{ margin: 0 }}>
              Arquivo binário da foto não localizado no bucket local de desenvolvimento.
            </p>
          )}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.6rem",
              fontSize: "0.76rem",
            }}
          >
            {fotoSha256 ? <code>SHA-256 completo: {fotoSha256}</code> : null}
            <a
              href={fotoAuditadaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-outline-brand"
              style={{ fontSize: "0.75rem", padding: "0.22rem 0.55rem" }}
            >
              Abrir Original em Nova Aba (Registrar Leitura) ↗
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}
