"use client";

import Link from "next/link";
import { CertameSaveProgressState } from "@/domain/editais/CertameSaveService";

interface CertameSaveStatusBarProps {
  state: CertameSaveProgressState;
  onDismiss?: () => void;
}

export default function CertameSaveStatusBar({ state, onDismiss }: CertameSaveStatusBarProps) {
  if (state.phase === "IDLE") {
    return null;
  }

  const isFailed = state.phase === "FAILED";
  const isSuccess = state.phase === "REDIRECTING";

  const panelClass = isFailed
    ? "pdf-status-panel pdf-status-panel-error"
    : isSuccess
      ? "pdf-status-panel pdf-status-panel-success"
      : "pdf-status-panel pdf-status-panel-active";

  const fillClass = isFailed
    ? "pdf-progress-fill pdf-progress-fill-error"
    : isSuccess
      ? "pdf-progress-fill pdf-progress-fill-success"
      : "pdf-progress-fill pdf-progress-fill-pulse";

  return (
    <div
      className={panelClass}
      role={isFailed ? "alert" : "status"}
      aria-live={isFailed ? "assertive" : "polite"}
      style={{ marginTop: "1rem", marginBottom: "0.75rem" }}
    >
      <div className="pdf-status-header">
        <strong className="pdf-status-filename">{state.headline}</strong>
        <div className="pdf-status-actions">
          {!isFailed ? (
            <span className="pdf-status-percent" aria-hidden="true">
              {state.percent}%
            </span>
          ) : null}
          {isFailed && onDismiss ? (
            <button type="button" className="btn-outline-brand" onClick={onDismiss}>
              Fechar Aviso
            </button>
          ) : null}
        </div>
      </div>

      <div
        className="pdf-progress-track"
        role="progressbar"
        aria-label="Progresso de gravação do edital"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={state.percent}
        aria-valuetext={state.headline}
      >
        <div className={fillClass} style={{ width: `${state.percent}%` }} />
      </div>

      {!isFailed ? (
        <p className="pdf-status-description">{state.detailMessage}</p>
      ) : state.failure ? (
        <div className="pdf-error-box">
          <p className="pdf-error-detail">{state.failure.detail}</p>
          <p className="pdf-error-hint">
            <strong>Orientação:</strong> {state.failure.hint}
          </p>
          {state.failure.httpStatus === 401 || state.failure.httpStatus === 409 ? (
            <div className="pdf-error-actions">
              {state.failure.httpStatus === 401 ? (
                <Link href="/gestao/login" target="_blank" className="btn-outline-brand">
                  Renovar Sessão em Nova Aba
                </Link>
              ) : null}
              {state.failure.httpStatus === 409 ? (
                <Link href="/gestao/editais" className="btn-outline-brand">
                  Abrir Lista de Editais Cadastrados
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
