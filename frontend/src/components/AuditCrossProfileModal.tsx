"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import {
  AuditHashDisplayFormatter,
  type AuditEntryItem,
} from "@/domain/auditoria/AuditTrailTypes";
import AuditVerificationAssetsCard from "./AuditVerificationAssetsCard";

interface AuditCrossProfileModalProps {
  entry: AuditEntryItem | null;
  onClose: () => void;
  onFilterByActor: (actorId: string) => void;
}

/**
 * Modal Acessível (WCAG 2.1 AA) de Individualização Cruzada:
 * Perfil do Usuário Cadastrado no Sistema × Registro Imutável Salvo na Trilha (`AuditLogEntry`).
 *
 * Mantém a posição exata de rolagem da página (`preventScroll: true`), sem reload.
 */
export default function AuditCrossProfileModal({
  entry,
  onClose,
  onFilterByActor,
}: AuditCrossProfileModalProps) {
  const headingId = useId();
  const descId = useId();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!entry) return;
    const raf = window.requestAnimationFrame(() => {
      closeBtnRef.current?.focus({ preventScroll: true });
    });

    function handleKeyDown(ev: KeyboardEvent) {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [entry, onClose]);

  if (!entry || typeof document === "undefined") {
    return null;
  }

  const profile = entry.actor_profile;
  const target = entry.target_context;
  const hasDistinctTargetCandidate =
    Boolean(target.linked_candidato_actor_id) &&
    target.linked_candidato_actor_id !== entry.actor_id;

  const formattedPayload = JSON.stringify(entry.diff_payload || {}, null, 2);

  return createPortal(
    <div
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10035,
        backgroundColor: "rgba(6, 32, 50, 0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        aria-describedby={descId}
        style={{
          width: "min(980px, 100%)",
          maxHeight: "90vh",
          overflowY: "auto",
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg)",
          boxShadow: "var(--shadow-md)",
        }}
      >
        {/* Cabeçalho Institucional */}
        <div
          style={{
            backgroundColor: "var(--navy-900)",
            color: "#ffffff",
            padding: "1rem 1.25rem",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "1rem",
          }}
        >
          <div>
            <span
              style={{
                display: "inline-block",
                fontSize: "0.75rem",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.04em",
                backgroundColor: "rgba(255,255,255,0.16)",
                padding: "0.18rem 0.55rem",
                borderRadius: "999px",
                marginBottom: "0.35rem",
              }}
            >
              Cruzamento Individualizado • Bloco #{entry.id} • {entry.data_hora_brt} (BRT)
            </span>
            <h3 id={headingId} style={{ margin: 0, fontSize: "1.15rem", color: "#ffffff" }}>
              Perfil Cadastrado no Sistema × Registro de Auditoria Salvo
            </h3>
            <p
              id={descId}
              style={{
                margin: "0.2rem 0 0",
                fontSize: "0.86rem",
                color: "#e2e8f0",
              }}
            >
              Conferência forense entre os dados cadastrais vigentes e o elo criptográfico
              imutável HMAC-SHA256.
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar cruzamento de auditoria"
            style={{
              background: "rgba(255,255,255,0.14)",
              color: "#ffffff",
              border: "1px solid rgba(255,255,255,0.3)",
              borderRadius: "8px",
              padding: "0.35rem 0.65rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            ✕
          </button>
        </div>

        {/* Corpo Comparativo Lado a Lado */}
        <div style={{ padding: "1.25rem" }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
              gap: "1rem",
              marginBottom: "1rem",
            }}
          >
            {/* Coluna 1: Perfil Cadastrado no Sistema */}
            <section
              aria-label="Perfil do usuário cadastrado no sistema"
              style={{
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-md)",
                padding: "1rem",
                backgroundColor: "var(--bg)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.5rem",
                  flexWrap: "wrap",
                  marginBottom: "0.75rem",
                }}
              >
                <strong style={{ fontSize: "0.95rem", color: "var(--navy-900)" }}>
                  1. Perfil Cadastrado no Sistema
                </strong>
                <span
                  style={{
                    fontSize: "0.74rem",
                    fontWeight: 700,
                    padding: "0.18rem 0.55rem",
                    borderRadius: "999px",
                    backgroundColor: profile.is_registered_user
                      ? "var(--badge-open-bg)"
                      : "#fef3c7",
                    color: profile.is_registered_user ? "var(--badge-open-fg)" : "#92400e",
                  }}
                >
                  {profile.is_registered_user
                    ? "✓ Cadastro Vinculado"
                    : profile.profile_kind === "SISTEMA_AUTOMATIZADO"
                      ? "⚙ Motor do Sistema"
                      : "⚠ Sem Cadastro Ativo"}
                </span>
              </div>

              <dl
                style={{
                  margin: 0,
                  display: "grid",
                  gap: "0.5rem",
                  fontSize: "0.88rem",
                }}
              >
                <div>
                  <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                    Categoria do Perfil
                  </dt>
                  <dd style={{ margin: 0 }}>{profile.profile_kind_label}</dd>
                </div>

                <div>
                  <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                    Nome / Identificação Cadastrada
                  </dt>
                  <dd style={{ margin: 0, fontWeight: 700 }}>{profile.display_name}</dd>
                </div>

                <div>
                  <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                    Documento (LGPD) / Login
                  </dt>
                  <dd style={{ margin: 0 }}>
                    <code>{profile.secondary_identifier}</code>
                  </dd>
                </div>

                {profile.email ? (
                  <div>
                    <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                      E-mail Cadastrado
                    </dt>
                    <dd style={{ margin: 0 }}>{profile.email}</dd>
                  </div>
                ) : null}

                {profile.registered_user_id ? (
                  <div>
                    <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                      ID Interno do Cadastro
                    </dt>
                    <dd style={{ margin: 0 }}>
                      <code>{profile.registered_user_id}</code>{" "}
                      <span>
                        ({profile.active_account ? "Conta Ativa" : "Conta Inativa / Arquivada"})
                      </span>
                    </dd>
                  </div>
                ) : null}

                {profile.cadastro_verificado !== null ? (
                  <div>
                    <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                      Verificação Documental do Candidato
                    </dt>
                    <dd style={{ margin: 0 }}>
                      {profile.cadastro_verificado
                        ? `✓ Verificado (${profile.verificado_em_brt || "foto + documento conferidos"})`
                        : "Pendente de foto ou documento com foto"}
                    </dd>
                  </div>
                ) : null}

                {profile.registered_roles_labels.length > 0 ? (
                  <div>
                    <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                      Perfis RBAC Vigentes no Cadastro
                    </dt>
                    <dd style={{ margin: 0 }}>
                      {profile.registered_roles_labels.join(" • ")}
                    </dd>
                  </div>
                ) : null}

                {profile.registered_at_brt ? (
                  <div>
                    <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                      Cadastrado em (America/Sao_Paulo)
                    </dt>
                    <dd style={{ margin: 0 }}>{profile.registered_at_brt}</dd>
                  </div>
                ) : null}

                {profile.last_login_brt ? (
                  <div>
                    <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                      Última Autenticação Registrada
                    </dt>
                    <dd style={{ margin: 0 }}>{profile.last_login_brt}</dd>
                  </div>
                ) : null}

                <div>
                  <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                    Total de Atos deste Ator na Trilha
                  </dt>
                  <dd style={{ margin: 0, fontWeight: 700 }}>
                    {profile.total_audit_events} registro(s) encadeado(s)
                  </dd>
                </div>
              </dl>

              <AuditVerificationAssetsCard
                candidatoId={profile.verificacao_candidato_id || ""}
                displayName={profile.display_name}
                profileKind={profile.profile_kind}
                cadastroVerificado={profile.cadastro_verificado}
                verificadoEmBrt={profile.verificado_em_brt}
                possuiFoto={Boolean(profile.possui_foto_verificacao)}
                fotoSha256={profile.foto_verificacao_sha256 || ""}
                possuiDocumento={Boolean(profile.possui_documento_verificacao)}
                docTipoLabel={profile.doc_identidade_tipo_label || ""}
                docSha256={profile.doc_identidade_sha256 || ""}
                variant="modal"
              />

              <div style={{ marginTop: "0.85rem" }}>
                <button
                  type="button"
                  className="btn-outline-brand"
                  style={{ width: "100%", fontSize: "0.84rem" }}
                  onClick={() => {
                    onFilterByActor(entry.actor_id);
                    onClose();
                  }}
                >
                  Isolar Todos os Registros deste Ator ({profile.total_audit_events})
                </button>
              </div>
            </section>

            {/* Coluna 2: Registro Imutável Salvo na Auditoria */}
            <section
              aria-label="Registro imutável salvo na trilha de auditoria"
              style={{
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-md)",
                padding: "1rem",
                backgroundColor: "var(--bg)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.5rem",
                  flexWrap: "wrap",
                  marginBottom: "0.75rem",
                }}
              >
                <strong style={{ fontSize: "0.95rem", color: "var(--navy-900)" }}>
                  2. Registro Salvo (AuditLogEntry #{entry.id})
                </strong>
                <span
                  style={{
                    fontSize: "0.74rem",
                    fontWeight: 700,
                    padding: "0.18rem 0.55rem",
                    borderRadius: "999px",
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent-fg)",
                  }}
                >
                  Append-Only Imutável
                </span>
              </div>

              <dl
                style={{
                  margin: 0,
                  display: "grid",
                  gap: "0.5rem",
                  fontSize: "0.88rem",
                }}
              >
                <div>
                  <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                    Data e Hora Oficial (America/Sao_Paulo)
                  </dt>
                  <dd style={{ margin: 0, fontWeight: 700 }}>
                    {entry.data_brt} às {entry.hora_brt} (BRT)
                  </dd>
                </div>

                <div>
                  <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                    Carimbo Canônico ISO-8601 do Hash
                  </dt>
                  <dd style={{ margin: 0 }}>
                    <code style={{ fontSize: "0.8rem" }}>{entry.occurred_at}</code>
                  </dd>
                </div>

                <div>
                  <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                    Ator Gravado no Bloco × Papel Exercido no Ato
                  </dt>
                  <dd style={{ margin: 0 }}>
                    <code>{entry.actor_id}</code> —{" "}
                    <strong>{entry.actor_role_label}</strong> (<code>{entry.actor_role}</code>)
                  </dd>
                </div>

                <div>
                  <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                    Ação Executada
                  </dt>
                  <dd style={{ margin: 0 }}>
                    <strong>{entry.action_label}</strong> (<code>{entry.action}</code>)
                  </dd>
                </div>

                <div>
                  <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                    Entidade / Alvo do Ato
                  </dt>
                  <dd style={{ margin: 0 }}>
                    <div>
                      <strong>{target.entity_label}:</strong> {target.summary}
                    </div>
                    <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                      ID: <code>{entry.entity_id}</code>
                    </div>
                  </dd>
                </div>

                {hasDistinctTargetCandidate ? (
                  <div
                    style={{
                      backgroundColor: "var(--surface)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: "8px",
                      padding: "0.55rem 0.7rem",
                    }}
                  >
                    <dt style={{ fontWeight: 700, color: "var(--primary)", fontSize: "0.78rem" }}>
                      Candidato Titular Afetado pelo Ato Administrativo
                    </dt>
                    <dd style={{ margin: "0.15rem 0 0" }}>
                      <strong>{target.linked_candidato_nome}</strong> (
                      <code>{target.linked_candidato_cpf_mascarado}</code>)
                      {target.linked_candidato_id ? (
                        <AuditVerificationAssetsCard
                          candidatoId={target.linked_candidato_id}
                          displayName={target.linked_candidato_nome}
                          profileKind="CANDIDATO"
                          cadastroVerificado={target.linked_candidato_verificado ?? null}
                          verificadoEmBrt={target.linked_candidato_verificado_em_brt || ""}
                          possuiFoto={Boolean(target.linked_candidato_possui_foto)}
                          fotoSha256={target.linked_candidato_foto_sha256 || ""}
                          possuiDocumento={Boolean(target.linked_candidato_possui_documento)}
                          docTipoLabel={target.linked_candidato_doc_tipo_label || ""}
                          docSha256={target.linked_candidato_doc_sha256 || ""}
                          variant="compact"
                        />
                      ) : null}
                      <div style={{ marginTop: "0.45rem" }}>
                        <button
                          type="button"
                          className="btn-outline-brand"
                          style={{ fontSize: "0.76rem", padding: "0.22rem 0.55rem" }}
                          onClick={() => {
                            onFilterByActor(target.linked_candidato_actor_id);
                            onClose();
                          }}
                        >
                          Ver Trilha deste Candidato
                        </button>
                      </div>
                    </dd>
                  </div>
                ) : null}

                {entry.correlation_id ? (
                  <div>
                    <dt style={{ fontWeight: 700, color: "var(--muted)", fontSize: "0.78rem" }}>
                      Correlation ID
                    </dt>
                    <dd style={{ margin: 0 }}>
                      <code>{entry.correlation_id}</code>
                    </dd>
                  </div>
                ) : null}
              </dl>
            </section>
          </div>

          {/* Assinaturas Criptográficas Completas e Payload */}
          <section
            aria-label="Hashes HMAC-SHA256 e payload auditado"
            style={{
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              padding: "1rem",
              backgroundColor: "var(--surface)",
            }}
          >
            <strong
              style={{
                display: "block",
                fontSize: "0.92rem",
                color: "var(--navy-900)",
                marginBottom: "0.55rem",
              }}
            >
              3. Encadeamento Criptográfico HMAC-SHA256 e Dados Sanitizados do Evento
            </strong>

            <div
              style={{
                display: "grid",
                gap: "0.4rem",
                fontSize: "0.82rem",
                marginBottom: "0.75rem",
                wordBreak: "break-all",
              }}
            >
              <div>
                <strong>Assinatura do Registro Anterior:</strong>{" "}
                <code>{AuditHashDisplayFormatter.formatPreviousHashFull(entry.prev_hash)}</code>
              </div>
              <div>
                <strong>Assinatura Deste Registro (entry_hash):</strong>{" "}
                <code>{entry.entry_hash}</code>
              </div>
              {entry.before_hash ? (
                <div>
                  <strong>Hash Estado Anterior (before_hash):</strong>{" "}
                  <code>{entry.before_hash}</code>
                </div>
              ) : null}
              {entry.after_hash ? (
                <div>
                  <strong>Hash Artefato / Estado Novo (after_hash):</strong>{" "}
                  <code>{entry.after_hash}</code>
                </div>
              ) : null}
            </div>

            <div>
              <div
                style={{
                  fontSize: "0.78rem",
                  fontWeight: 700,
                  color: "var(--muted)",
                  marginBottom: "0.25rem",
                }}
              >
                Payload Sanitizado LGPD (diff_payload):
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: "0.75rem",
                  backgroundColor: "var(--bg)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "8px",
                  fontSize: "0.8rem",
                  overflowX: "auto",
                  maxHeight: "220px",
                }}
              >
                {formattedPayload}
              </pre>
            </div>
          </section>

          <div
            style={{
              marginTop: "1rem",
              display: "flex",
              justifyContent: "flex-end",
            }}
          >
            <button type="button" className="btn-solid-brand" onClick={onClose}>
              Fechar
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
