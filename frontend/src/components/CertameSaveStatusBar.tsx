"use client";

import { CertameSaveProgressState } from "@/domain/editais/CertameSaveService";

interface CertameSaveStatusBarProps {
  state: CertameSaveProgressState;
  onDismiss?: () => void;
  onJumpToField?: (elementId: string) => void;
}

export default function CertameSaveStatusBar({
  state,
}: CertameSaveStatusBarProps) {
  // O estado FAILED é apresentado na notificação suspensa global (SuspendedNotice)
  // via Portal em document.body, preservando 100% da posição de rolagem da tela.
  if (state.phase === "IDLE" || state.phase === "FAILED") {
    return null;
  }

  const isSuccess = state.phase === "REDIRECTING";

  const panelClass = isSuccess
    ? "pdf-status-panel pdf-status-panel-success"
    : "pdf-status-panel pdf-status-panel-active";

  const fillClass = isSuccess
    ? "pdf-progress-fill pdf-progress-fill-success"
    : "pdf-progress-fill pdf-progress-fill-pulse";

  return (
    <div
      className={panelClass}
      role="status"
      aria-live="polite"
      style={{ marginTop: "1rem", marginBottom: "0.75rem" }}
    >
      <div className="pdf-status-header">
        <strong className="pdf-status-filename">{state.headline}</strong>
        <div className="pdf-status-actions">
          <span className="pdf-status-percent" aria-hidden="true">
            {state.percent}%
          </span>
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

      <p className="pdf-status-description">{state.detailMessage}</p>
    </div>
  );
}
