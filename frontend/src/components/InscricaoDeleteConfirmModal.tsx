"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  MOTIVOS_EXCLUSAO_INSCRICAO_SUGERIDOS,
  type InscricaoAdminItem,
} from "@/domain/inscricoes/InscricoesManagementTypes";

interface InscricaoDeleteConfirmModalProps {
  target: InscricaoAdminItem | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (inscricao: InscricaoAdminItem, motivo: string) => void;
}

/**
 * Modal de Confirmação Explícita para Exclusão Administrativa de Inscrição (Regra 05 §2).
 * Exibe todos os dados exatos da inscrição que será arquivada, garante foco seguro no
 * botão Cancelar e preserva intacto o cadastro de usuário do candidato.
 */
export default function InscricaoDeleteConfirmModal({
  target,
  busy,
  onCancel,
  onConfirm,
}: InscricaoDeleteConfirmModalProps) {
  const titleId = useId();
  const descId = useId();
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const [motivo, setMotivo] = useState(MOTIVOS_EXCLUSAO_INSCRICAO_SUGERIDOS[0]);
  const [erroLocal, setErroLocal] = useState("");

  useEffect(() => {
    if (!target) return;
    setMotivo(MOTIVOS_EXCLUSAO_INSCRICAO_SUGERIDOS[0]);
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
  }, [target, busy, onCancel]);

  if (!target || typeof document === "undefined") {
    return null;
  }

  function handleConfirmClick() {
    if (!target) return;
    const limpo = motivo.trim();
    if (limpo.length < 10) {
      setErroLocal("Informe o motivo administrativo com pelo menos 10 caracteres.");
      return;
    }
    setErroLocal("");
    onConfirm(target, limpo);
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
      <div className="confirm-modal-box" style={{ maxWidth: "600px" }}>
        <h2 id={titleId} style={{ marginTop: 0, color: "#991b1b", fontSize: "1.2rem" }}>
          Confirmar Exclusão Administrativa desta Inscrição?
        </h2>
        <p id={descId} style={{ margin: "0.35rem 0 0.75rem", fontSize: "0.92rem" }}>
          Deseja realmente excluir esta inscrição da relação ativa do certame?{" "}
          <strong>O cadastro de usuário do candidato permanecerá intacto</strong> (login, CPF e
          verificação preservados), sendo arquivado apenas o protocolo abaixo na trilha de
          auditoria:
        </p>

        <div className="confirm-modal-target" style={{ fontSize: "0.88rem" }}>
          <div>
            <strong>Nº de Ordem:</strong> #{target.numero_ordem}º •{" "}
            <strong>Data e Hora:</strong> {target.data_hora_brt} (BRT)
          </div>
          <div>
            <strong>Protocolo:</strong> <code>{target.protocolo}</code>
          </div>
          <div>
            <strong>Candidato:</strong> {target.candidato_nome} (
            <code>{target.cpf_mascarado}</code>)
          </div>
          <div>
            <strong>Certame / Cargo:</strong> {target.certame_codigo} —{" "}
            <strong>{target.cargo_codigo}</strong>
            {target.cargo_nome ? ` (${target.cargo_nome})` : ""}
          </div>
          <div>
            <strong>Modalidade / Situação:</strong> {target.modalidade} •{" "}
            <code>{target.status}</code>
          </div>
        </div>

        <div className="form-field" style={{ marginTop: "0.75rem" }}>
          <label htmlFor="motivo-exclusao-insc" className="form-label">
            Motivo Administrativo da Exclusão (registrado na auditoria) *
          </label>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "0.35rem",
              marginBottom: "0.45rem",
            }}
          >
            {MOTIVOS_EXCLUSAO_INSCRICAO_SUGERIDOS.map((sug, idx) => (
              <button
                key={idx}
                type="button"
                className="btn-outline-brand"
                style={{ fontSize: "0.74rem", padding: "0.2rem 0.5rem" }}
                onClick={() => {
                  setMotivo(sug);
                  setErroLocal("");
                }}
              >
                Modelo {idx + 1}
              </button>
            ))}
          </div>
          <textarea
            id="motivo-exclusao-insc"
            rows={2}
            className="form-input"
            value={motivo}
            disabled={busy}
            onChange={(e) => {
              setMotivo(e.target.value);
              if (erroLocal) setErroLocal("");
            }}
          />
          {erroLocal ? (
            <p style={{ margin: "0.3rem 0 0", color: "#991b1b", fontSize: "0.82rem", fontWeight: 700 }}>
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
            className="btn-danger-solid"
            disabled={busy}
            onClick={handleConfirmClick}
          >
            {busy ? "Excluindo inscrição..." : "Confirmar Exclusão da Inscrição"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
