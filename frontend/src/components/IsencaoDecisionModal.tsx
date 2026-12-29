"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  MODELOS_PARECER_INDEFERIMENTO,
  PARECER_DEFERIMENTO_PADRAO,
  type IsencaoTriageItem,
} from "@/domain/inscricoes/InscricoesManagementTypes";

export interface IsencaoDecisionModalRequest {
  items: IsencaoTriageItem[];
  deferido: boolean;
}

interface IsencaoDecisionModalProps {
  request: IsencaoDecisionModalRequest | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (req: IsencaoDecisionModalRequest, parecer: string) => void;
}

/**
 * Modal Acessível (`role="alertdialog"`) para Julgamento Fundamentado Individual ou em Lote
 * de Solicitações de Isenção de Taxa.
 */
export default function IsencaoDecisionModal({
  request,
  busy,
  onCancel,
  onConfirm,
}: IsencaoDecisionModalProps) {
  const titleId = useId();
  const descId = useId();
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const [parecer, setParecer] = useState("");
  const [erroLocal, setErroLocal] = useState("");

  useEffect(() => {
    if (!request) return;
    setParecer(
      request.deferido
        ? PARECER_DEFERIMENTO_PADRAO
        : MODELOS_PARECER_INDEFERIMENTO[0].texto
    );
    setErroLocal("");
    const raf = window.requestAnimationFrame(() => {
      cancelBtnRef.current?.focus({ preventScroll: true });
    });

    function handleKeyDown(ev: KeyboardEvent) {
      if (ev.key === "Escape" && !busy) {
        ev.preventDefault();
        onCancel();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [request, busy, onCancel]);

  if (!request || typeof document === "undefined") {
    return null;
  }

  const isBatch = request.items.length > 1;
  const { deferido, items } = request;

  function handleConfirm() {
    if (!request) return;
    const limpo = parecer.trim();
    if (limpo.length < 8) {
      setErroLocal("Informe fundamentação com pelo menos 8 caracteres para o parecer oficial.");
      return;
    }
    setErroLocal("");
    onConfirm(request, limpo);
  }

  return createPortal(
    <div
      className="confirm-modal-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="confirm-modal-box" style={{ maxWidth: "620px" }}>
        <h2
          id={titleId}
          style={{
            marginTop: 0,
            color: deferido ? "#14532d" : "#991b1b",
            fontSize: "1.18rem",
          }}
        >
          {deferido
            ? isBatch
              ? `Confirmar Deferimento em Lote (${items.length} solicitações)?`
              : "Confirmar Deferimento da Solicitação de Isenção?"
            : isBatch
              ? `Confirmar Indeferimento em Lote (${items.length} solicitações)?`
              : "Confirmar Indeferimento Fundamentado da Isenção?"}
        </h2>

        <p id={descId} style={{ margin: "0.35rem 0 0.75rem", fontSize: "0.9rem" }}>
          {deferido
            ? "As inscrições correspondentes passarão imediatamente para a situação CONFIRMADA, com registro individual na trilha de auditoria."
            : "As inscrições passarão para AGUARDANDO_PAGAMENTO, permitindo ao candidato emitir/pagar a taxa ou interpor recurso no prazo do edital."}
        </p>

        <div
          className="confirm-modal-target"
          style={{
            maxHeight: "155px",
            overflowY: "auto",
            fontSize: "0.85rem",
          }}
        >
          {items.map((iso) => (
            <div
              key={iso.id}
              style={{
                padding: "0.25rem 0",
                borderBottom: isBatch ? "1px solid var(--border-subtle)" : "none",
              }}
            >
              <strong>#{iso.numero_ordem}º</strong> • <code>{iso.protocolo}</code> —{" "}
              <strong>{iso.candidato_nome}</strong> (<code>{iso.cpf_mascarado}</code>) •{" "}
              <span>{iso.hipotese_legal}</span>
            </div>
          ))}
        </div>

        <div className="form-field" style={{ marginTop: "0.75rem" }}>
          <label htmlFor="parecer-isencao-input" className="form-label">
            Parecer / Fundamentação Oficial *
          </label>
          {!deferido ? (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "0.35rem",
                marginBottom: "0.45rem",
              }}
            >
              {MODELOS_PARECER_INDEFERIMENTO.map((mod) => (
                <button
                  key={mod.rotulo}
                  type="button"
                  className="btn-outline-brand"
                  style={{ fontSize: "0.74rem", padding: "0.2rem 0.5rem" }}
                  onClick={() => {
                    setParecer(mod.texto);
                    setErroLocal("");
                  }}
                >
                  {mod.rotulo}
                </button>
              ))}
            </div>
          ) : null}

          <textarea
            id="parecer-isencao-input"
            rows={3}
            className="form-input"
            value={parecer}
            disabled={busy}
            onChange={(e) => {
              setParecer(e.target.value);
              if (erroLocal) setErroLocal("");
            }}
          />
          {erroLocal ? (
            <p
              style={{
                margin: "0.3rem 0 0",
                color: "#991b1b",
                fontSize: "0.82rem",
                fontWeight: 700,
              }}
            >
              {erroLocal}
            </p>
          ) : null}
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: "0.65rem",
            marginTop: "1rem",
          }}
        >
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn-outline-brand"
            disabled={busy}
            onClick={onCancel}
          >
            Cancelar
          </button>
          <button
            type="button"
            className={deferido ? "btn-solid-brand" : "btn-danger-solid"}
            disabled={busy}
            onClick={handleConfirm}
          >
            {busy
              ? "Registrando decisão..."
              : deferido
                ? isBatch
                  ? `Confirmar Deferimento (${items.length})`
                  : "Confirmar Deferimento"
                : isBatch
                  ? `Confirmar Indeferimento (${items.length})`
                  : "Confirmar Indeferimento"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
