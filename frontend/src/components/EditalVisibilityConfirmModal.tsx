"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface EditalVisibilityTarget {
  readonly codigo: string;
  readonly slug: string;
  readonly titulo: string;
  readonly orgaoSigla: string;
  readonly numeroEdital: string;
  readonly statusAtual: string;
  readonly visivelAlvo: boolean;
  readonly homologarSeRascunho?: boolean;
}

interface EditalVisibilityConfirmModalProps {
  target: EditalVisibilityTarget | null;
  onCancel: () => void;
  onConfirm: (params: {
    target: EditalVisibilityTarget;
    motivo: string;
  }) => void;
}

const MOTIVOS_CONTINGENCIA_SUGERIDOS = [
  "Contingência operacional para revisão técnica imediata do edital.",
  "Solicitação urgente do órgão contratante para conferência normativa.",
  "Adequação temporária para preparação e publicação de retificação oficial.",
];

/**
 * Diálogo acessível de confirmação explícita (Regra 05 & WCAG 2.1 AA) para:
 * - Retirada imediata do edital da visualização externa (Contingência, com motivo obrigatório);
 * - Liberação externa do edital após conferência prévia no `SSR Público`.
 */
export default function EditalVisibilityConfirmModal({
  target,
  onCancel,
  onConfirm,
}: EditalVisibilityConfirmModalProps) {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const [mounted, setMounted] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erroValidacao, setErroValidacao] = useState("");

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!target) return;
    setErroValidacao("");
    if (!target.visivelAlvo) {
      setMotivo(MOTIVOS_CONTINGENCIA_SUGERIDOS[0]);
    } else {
      setMotivo("Conferência visual concluída no SSR Público — liberado para exibição externa.");
    }

    const rafId = window.requestAnimationFrame(() => {
      cancelBtnRef.current?.focus({ preventScroll: true });
    });

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCancel();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [target, onCancel]);

  if (!target || !mounted) {
    return null;
  }

  const ehRetirada = !target.visivelAlvo;
  const vaiHomologarJunto = Boolean(
    target.visivelAlvo && target.homologarSeRascunho && target.statusAtual === "RASCUNHO"
  );

  function handleConfirmClick() {
    if (!target) return;
    const limpo = motivo.trim();
    if (ehRetirada && limpo.length < 8) {
      setErroValidacao(
        "Informe o motivo da contingência (mínimo de 8 caracteres) para registro em auditoria."
      );
      return;
    }
    onConfirm({ target, motivo: limpo });
  }

  return createPortal(
    <div
      className="confirm-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        className="confirm-modal-box"
        style={{
          maxWidth: "590px",
          border: "1px solid var(--border)",
          borderTop: ehRetirada ? "5px solid #7f1d1d" : "5px solid #14532d",
        }}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="visibilidade-modal-title"
        aria-describedby="visibilidade-modal-desc"
      >
        <h2
          id="visibilidade-modal-title"
          style={{
            margin: "0 0 0.45rem",
            fontSize: "1.2rem",
            color: ehRetirada ? "#7f1d1d" : "#14532d",
          }}
        >
          {ehRetirada
            ? "Tornar Edital Indisponível para Consulta Externa?"
            : vaiHomologarJunto
              ? "Homologar Publicação e Liberar Edital no Portal Público?"
              : "Liberar Edital na Visualização Externa do Portal?"}
        </h2>

        <p id="visibilidade-modal-desc" className="form-hint" style={{ margin: 0 }}>
          {ehRetirada
            ? "O edital ficará indisponível imediatamente para cidadãos e candidatos (suspendendo a exibição nas listagens públicas, página externa, PDF público e novas inscrições), mantendo todos os dados, status e a prévia 'SSR Público' preservados na Gestão Interna."
            : "O edital passará a ficar disponível imediatamente no portal público (Home, Central de Editais, download do PDF oficial e Área do Candidato conforme sua janela)."}
        </p>

        <div
          className="confirm-modal-target"
          style={
            ehRetirada
              ? undefined
              : {
                  background: "#f0fdf4",
                  borderColor: "#bbf7d0",
                  borderLeftColor: "#14532d",
                  color: "#14532d",
                }
          }
        >
          <div style={{ fontSize: "0.78rem", fontWeight: 800, textTransform: "uppercase" }}>
            {ehRetirada
              ? "Edital que ficará indisponível ao público"
              : "Edital que será liberado ao público"}
          </div>
          <div style={{ fontSize: "1rem", fontWeight: 700, margin: "0.25rem 0" }}>
            <code>{target.codigo}</code> — {target.orgaoSigla} (Edital nº {target.numeroEdital})
          </div>
          <div style={{ fontSize: "0.88rem" }}>
            {target.titulo} • Status normativo: <strong>{target.statusAtual}</strong>
          </div>
        </div>

        {ehRetirada ? (
          <div style={{ marginBottom: "0.75rem" }}>
            <div className="form-hint" style={{ marginTop: 0, marginBottom: "0.4rem", fontWeight: 700 }}>
              Motivos rápidos de contingência (clique para preencher):
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
              {MOTIVOS_CONTINGENCIA_SUGERIDOS.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  className="btn-help-inline"
                  style={{ textAlign: "left", borderRadius: "8px" }}
                  onClick={() => {
                    setMotivo(sug);
                    setErroValidacao("");
                  }}
                >
                  {sug}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="form-field" style={{ marginBottom: "1rem" }}>
          <label htmlFor="visibilidade-motivo-input" className="form-label">
            {ehRetirada
              ? "Motivo da Contingência (registrado na auditoria e no histórico) *"
              : "Observação de Liberação (registrada no histórico)"}
          </label>
          <input
            id="visibilidade-motivo-input"
            type="text"
            className="form-input"
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              if (erroValidacao) setErroValidacao("");
            }}
            placeholder={
              ehRetirada
                ? "Descreva o motivo da indisponibilidade temporária..."
                : "Ex.: Conferido no SSR Público e liberado para acesso externo"
            }
          />
          {erroValidacao ? (
            <p className="form-hint" style={{ color: "#7f1d1d", fontWeight: 700 }}>
              {erroValidacao}
            </p>
          ) : null}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: "0.65rem" }}>
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn-outline-brand"
            onClick={onCancel}
          >
            Cancelar
          </button>
          <button
            type="button"
            className={ehRetirada ? "btn-danger-solid" : "btn-solid-brand"}
            style={
              ehRetirada
                ? { background: "#7f1d1d", borderColor: "#7f1d1d" }
                : { background: "#14532d", borderColor: "#14532d", cursor: "pointer" }
            }
            onClick={handleConfirmClick}
          >
            {ehRetirada
              ? "Confirmar e Tornar Indisponível"
              : vaiHomologarJunto
                ? "✓ Homologar e Liberar Edital Agora"
                : "✓ Liberar Edital no Portal Público"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
