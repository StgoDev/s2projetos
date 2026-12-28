"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  ActiveNoticeArbitrator,
  SystemNotice,
  SystemNoticeBus,
  TransientUrlParamsCleaner,
  type SystemNoticeAction,
  type SystemNoticeSeverity,
} from "@/domain/ui/SystemNotice";

interface SuspendedNoticeProps {
  notice: SystemNotice | null;
  onDismiss: () => void;
}

/**
 * Notificação Suspensa Persistente na Viewport (Regra 06 §2 & Regra 07).
 *
 * Categorias visuais:
 * - `ERROR` (#7f1d1d): falhas de validação/API;
 * - `SUCCESS` (#14532d): confirmações;
 * - `WARNING` (#92400e): alertas;
 * - `HELP` (#0b4f6c): orientações passo a passo de fluxo e ajuda sob demanda.
 *
 * Garantias:
 * 1. Renderizada via Portal em `document.body` com `position: fixed` e `border: 1px solid var(--border);`.
 * 2. Exclusividade global via `ActiveNoticeArbitrator` (apenas 1 notificação aberta por vez).
 * 3. Preserva `window.scrollY` ao abrir e ao fechar (só rola quando o usuário aciona um atalho guiado).
 * 4. Fechamento 100% controlado pelo usuário (zero fechamento automático por temporizador).
 */
export default function SuspendedNotice({ notice, onDismiss }: SuspendedNoticeProps) {
  const instanceId = useId();
  const headingId = useId();
  const descId = useId();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    return () => {
      ActiveNoticeArbitrator.release(instanceId);
    };
  }, [instanceId]);

  function dismissPreservingScroll() {
    const savedX = window.scrollX;
    const savedY = window.scrollY;
    const triggerEl = previousFocusRef.current;
    previousFocusRef.current = null;
    ActiveNoticeArbitrator.release(instanceId);
    onDismissRef.current();
    window.requestAnimationFrame(() => {
      if (triggerEl && document.contains(triggerEl)) {
        triggerEl.focus({ preventScroll: true });
      }
      if (window.scrollY !== savedY || window.scrollX !== savedX) {
        window.scrollTo({ top: savedY, left: savedX, behavior: "auto" });
      }
    });
  }

  useEffect(() => {
    if (!notice || !mounted) {
      ActiveNoticeArbitrator.release(instanceId);
      return;
    }

    // Garante exclusividade global: fecha qualquer notificação anterior aberta em outro card
    ActiveNoticeArbitrator.claim(instanceId, () => {
      previousFocusRef.current = null;
      onDismissRef.current();
    });

    const savedX = window.scrollX;
    const savedY = window.scrollY;

    if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
    ) {
      previousFocusRef.current = document.activeElement;
    }

    const rafId = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus({ preventScroll: true });
      if (window.scrollY !== savedY || window.scrollX !== savedX) {
        window.scrollTo({ top: savedY, left: savedX, behavior: "auto" });
      }
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        const currX = window.scrollX;
        const currY = window.scrollY;
        const triggerEl = previousFocusRef.current;
        previousFocusRef.current = null;
        ActiveNoticeArbitrator.release(instanceId);
        onDismissRef.current();
        window.requestAnimationFrame(() => {
          if (triggerEl && document.contains(triggerEl)) {
            triggerEl.focus({ preventScroll: true });
          }
          if (window.scrollY !== currY || window.scrollX !== currX) {
            window.scrollTo({ top: currY, left: currX, behavior: "auto" });
          }
        });
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [notice, mounted, instanceId]);

  if (!notice || !mounted) {
    return null;
  }

  const isError = notice.severity === "ERROR";
  const isWarning = notice.severity === "WARNING";
  const isHelp = notice.severity === "HELP";
  const usesModalBackdrop = isError || isHelp;

  const headerClass = isError
    ? "suspended-notice-header suspended-notice-header-error"
    : isHelp
      ? "suspended-notice-header suspended-notice-header-help"
      : isWarning
        ? "suspended-notice-header suspended-notice-header-warning"
        : "suspended-notice-header suspended-notice-header-success";

  const cardClass = isError
    ? "suspended-notice-card suspended-notice-card-error"
    : isHelp
      ? "suspended-notice-card suspended-notice-card-help"
      : isWarning
        ? "suspended-notice-card suspended-notice-card-warning"
        : "suspended-notice-card suspended-notice-card-success";

  const wrapperClass = usesModalBackdrop
    ? "suspended-notice-viewport suspended-notice-viewport-modal"
    : "suspended-notice-viewport";

  const iconSymbol = isError ? "!" : isHelp ? "?" : isWarning ? "!" : "✓";

  const confirmBtnClass = isError
    ? "suspended-notice-confirm-btn suspended-notice-confirm-btn-error"
    : isHelp
      ? "suspended-notice-confirm-btn suspended-notice-confirm-btn-help"
      : "suspended-notice-confirm-btn suspended-notice-confirm-btn-success";

  function renderActionButton(action: SystemNoticeAction, key: string) {
    const btnClass = action.primaryStyle ? "btn-solid-brand" : "btn-outline-brand";
    if (action.href) {
      return (
        <Link
          key={key}
          href={action.href}
          target={action.externalNewTab ? "_blank" : undefined}
          rel={action.externalNewTab ? "noopener noreferrer" : undefined}
          className={btnClass}
          onClick={() => {
            if (!action.externalNewTab) {
              previousFocusRef.current = null;
              ActiveNoticeArbitrator.release(instanceId);
              onDismissRef.current();
            }
          }}
        >
          {action.label}
        </Link>
      );
    }
    return (
      <button
        key={key}
        type="button"
        className={btnClass}
        onClick={() => {
          previousFocusRef.current = null;
          ActiveNoticeArbitrator.release(instanceId);
          onDismissRef.current();
          action.onClick?.();
        }}
      >
        {action.label}
      </button>
    );
  }

  return createPortal(
    <div className={wrapperClass}>
      <div
        className={cardClass}
        role="alertdialog"
        aria-modal={usesModalBackdrop ? "true" : undefined}
        aria-labelledby={headingId}
        aria-describedby={descId}
      >
        <div className={headerClass}>
          <div className="suspended-notice-title-row">
            <span className="suspended-notice-icon" aria-hidden="true">
              {iconSymbol}
            </span>
            <h2 id={headingId} className="suspended-notice-title">
              {notice.title}
            </h2>
          </div>

          <button
            type="button"
            className="suspended-notice-close-x"
            aria-label="Fechar notificação"
            onClick={dismissPreservingScroll}
          >
            ✕
          </button>
        </div>

        <div id={descId} className="suspended-notice-body">
          {notice.targetFieldLabel ? (
            <div
              className={
                isHelp
                  ? "suspended-notice-target-field suspended-notice-target-field-help"
                  : "suspended-notice-target-field"
              }
            >
              <strong>{isHelp ? "Referência:" : "Campo identificado:"}</strong>{" "}
              <code>{notice.targetFieldLabel}</code>
            </div>
          ) : null}

          <p className="suspended-notice-message">{notice.message}</p>

          {notice.guidance ? (
            <div
              className={
                isError
                  ? "suspended-notice-guidance suspended-notice-guidance-error"
                  : isHelp
                    ? "suspended-notice-guidance suspended-notice-guidance-help"
                    : "suspended-notice-guidance"
              }
            >
              <strong>{isHelp ? "Passo a passo:" : "Como proceder:"}</strong>{" "}
              {notice.guidance}
            </div>
          ) : null}
        </div>

        <div className="suspended-notice-footer">
          <span className="suspended-notice-persist-note">
            Este aviso permanece na tela até você fechar.
          </span>

          <div className="suspended-notice-actions">
            {notice.tertiaryAction
              ? renderActionButton(notice.tertiaryAction, "tertiary")
              : null}
            {notice.secondaryAction
              ? renderActionButton(notice.secondaryAction, "secondary")
              : null}

            <button
              ref={closeButtonRef}
              type="button"
              className={confirmBtnClass}
              onClick={dismissPreservingScroll}
            >
              {notice.dismissLabel}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

interface InitialSuspendedNoticeProps {
  severity: SystemNoticeSeverity;
  message: string;
  title?: string;
  guidance?: string;
  actionLabel?: string;
  actionHref?: string;
  clearUrlParamsOnDismiss?: readonly string[];
}

/**
 * Adaptador Cliente para Server Components exibirem notificação suspensa
 * de Erro, Sucesso, Alerta ou Ajuda com fechamento exclusivo pelo usuário
 * e limpeza automática dos query params transitórios (`Consume-On-Dismiss`).
 */
export function InitialSuspendedNotice({
  severity,
  message,
  title,
  guidance,
  actionLabel,
  actionHref,
  clearUrlParamsOnDismiss = [],
}: InitialSuspendedNoticeProps) {
  const [dismissedKey, setDismissedKey] = useState("");
  const currentKey = `${severity}:${title || ""}:${message}`;

  if (!message.trim() || dismissedKey === currentKey) {
    return null;
  }

  const secondaryAction =
    actionLabel && actionHref ? { label: actionLabel, href: actionHref } : undefined;

  const notice =
    severity === "ERROR"
      ? SystemNotice.error(message, { title, guidance, secondaryAction })
      : severity === "HELP"
        ? SystemNotice.help(message, { title, guidance, secondaryAction })
        : severity === "WARNING"
          ? SystemNotice.warning(message, { title, guidance, secondaryAction })
          : SystemNotice.success(message, { title, guidance, secondaryAction });

  function handleDismiss() {
    if (clearUrlParamsOnDismiss.length > 0) {
      TransientUrlParamsCleaner.removeParams(clearUrlParamsOnDismiss);
    }
    setDismissedKey(currentKey);
  }

  return <SuspendedNotice notice={notice} onDismiss={handleDismiss} />;
}

/**
 * Host Global montado uma única vez no `RootLayout` para exibir automaticamente
 * qualquer notificação publicada via `SystemNoticeBus.publish(...)` (Regra 07).
 */
export function GlobalSuspendedNoticeHost() {
  const globalNotice = useSyncExternalStore(
    SystemNoticeBus.subscribe,
    SystemNoticeBus.getSnapshot,
    SystemNoticeBus.getServerSnapshot
  );

  return <SuspendedNotice notice={globalNotice} onDismiss={SystemNoticeBus.clear} />;
}
