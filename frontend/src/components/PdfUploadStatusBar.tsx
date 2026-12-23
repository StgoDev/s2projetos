"use client";

import Link from "next/link";
import { PdfUploadProgressState } from "@/domain/editais/PdfUploadService";

interface PdfUploadStatusBarProps {
  state: PdfUploadProgressState;
  onCancel?: () => void;
  onDismiss?: () => void;
  onRetryPickFile?: () => void;
}

const STEPS: { step: 1 | 2 | 3; label: string }[] = [
  { step: 1, label: "1. Validação do PDF" },
  { step: 2, label: "2. Envio ao Servidor" },
  { step: 3, label: "3. Extração & SHA-256" },
];

export default function PdfUploadStatusBar({
  state,
  onCancel,
  onDismiss,
  onRetryPickFile,
}: PdfUploadStatusBarProps) {
  if (state.phase === "IDLE") {
    return null;
  }

  const isFailed = state.phase === "FAILED";
  const isCompleted = state.phase === "COMPLETED";
  const isCancelled = state.phase === "CANCELLED";
  const isAnalyzing = state.phase === "ANALYZING_SERVER";
  const sizeLabel = PdfUploadProgressState.formatSizeLabel(state.totalBytes);
  const uploadedLabel = PdfUploadProgressState.formatSizeLabel(state.uploadedBytes);

  const trackModifier = isFailed
    ? "pdf-progress-fill-error"
    : isCompleted
      ? "pdf-progress-fill-success"
      : isAnalyzing
        ? "pdf-progress-fill-pulse"
        : "";

  return (
    <div
      className={`pdf-status-panel ${
        isFailed
          ? "pdf-status-panel-error"
          : isCompleted
            ? "pdf-status-panel-success"
            : "pdf-status-panel-active"
      }`}
      role={isFailed ? "alert" : "status"}
      aria-live={isFailed ? "assertive" : "polite"}
    >
      {/* Cabeçalho com Arquivo + Percentual + Ação rápida */}
      <div className="pdf-status-header">
        <div>
          <strong className="pdf-status-filename">
            {isFailed
              ? "✕ Falha na importação do PDF"
              : isCompleted
                ? "✓ PDF processado com sucesso"
                : isCancelled
                  ? "Envio cancelado"
                  : "Processando PDF do Edital..."}
          </strong>
          {state.fileName ? (
            <div className="pdf-status-meta">
              Arquivo: <code>{state.fileName}</code> ({sizeLabel})
              {state.phase === "UPLOADING" && state.totalBytes > 0 ? (
                <>
                  {" "}
                  • Transferido: <strong>{uploadedLabel}</strong> de <strong>{sizeLabel}</strong>
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="pdf-status-actions">
          {!isFailed && !isCancelled ? (
            <span className="pdf-status-percent" aria-hidden="true">
              {state.percent}%
            </span>
          ) : null}

          {state.isBusy && onCancel ? (
            <button type="button" className="btn-danger-outline" onClick={onCancel}>
              Cancelar Envio
            </button>
          ) : null}

          {!state.isBusy && onDismiss && (isCompleted || isCancelled) ? (
            <button type="button" className="btn-outline-brand" onClick={onDismiss}>
              Fechar Status
            </button>
          ) : null}
        </div>
      </div>

      {/* Barra de Progresso Acessível (WCAG 2.1 AA) */}
      {!isCancelled ? (
        <div
          className="pdf-progress-track"
          role="progressbar"
          aria-label="Progresso de envio e análise do PDF do edital"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={state.percent}
          aria-valuetext={state.statusMessage}
        >
          <div
            className={`pdf-progress-fill ${trackModifier}`}
            style={{ width: `${state.percent}%` }}
          />
        </div>
      ) : null}

      {/* Stepper visual das 3 etapas */}
      {!isCancelled ? (
        <ol className="pdf-stepper" aria-label="Etapas do processamento do PDF">
          {STEPS.map(({ step, label }) => {
            const done = isCompleted || (!isFailed && state.currentStepNumber > step);
            const current = !isCompleted && state.currentStepNumber === step;
            const stepClass = done
              ? "pdf-step-item pdf-step-done"
              : current && isFailed
                ? "pdf-step-item pdf-step-error"
                : current
                  ? "pdf-step-item pdf-step-current"
                  : "pdf-step-item";
            return (
              <li key={step} className={stepClass}>
                <span>
                  {done ? "✓ " : current && isFailed ? "✕ " : current ? "● " : "○ "}
                  {label}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}

      {/* Mensagem da etapa em andamento ou resumo de sucesso */}
      {!isFailed ? (
        <p className="pdf-status-description">
          {isCompleted && state.summaryMessage ? state.summaryMessage : state.statusMessage}
        </p>
      ) : null}

      {/* Diagnóstico detalhado e acionável de erro */}
      {isFailed && state.failure ? (
        <div className="pdf-error-box">
          <div className="pdf-error-title">
            {state.failure.title}{" "}
            <code className="pdf-error-code">[{state.failure.errorCode}]</code>
          </div>
          <p className="pdf-error-detail">{state.failure.detail}</p>
          <p className="pdf-error-hint">
            <strong>Como resolver:</strong> {state.failure.remediationHint}
          </p>

          <div className="pdf-error-actions">
            {onRetryPickFile ? (
              <button type="button" className="btn-solid-brand" onClick={onRetryPickFile}>
                Selecionar PDF e Tentar Novamente
              </button>
            ) : null}

            {state.failure.httpStatus === 401 ? (
              <Link href="/gestao/login" className="btn-outline-brand">
                Ir para Login da Gestão Interna
              </Link>
            ) : null}

            {onDismiss ? (
              <button type="button" className="btn-outline-brand" onClick={onDismiss}>
                Ocultar Aviso
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
