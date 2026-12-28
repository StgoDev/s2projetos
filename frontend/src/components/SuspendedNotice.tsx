"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  SystemNotice,
  type SystemNoticeSeverity,
} from "@/domain/ui/SystemNotice";

interface SuspendedNoticeProps {
  notice: SystemNotice | null;
  onDismiss: () => void;
}

/**
 * Notificação Suspensa Persistente na Viewport (Regra 06 §2).
 *
 * Garantias de UX e Acessibilidade (WCAG 2.1 AA / e-MAG 3.1):
 * 1. Renderizada via Portal em `document.body` com `position: fixed`: sempre visível onde o usuário está
 *    e sem interferir no fluxo/altura do formulário.
 * 2. Preservação estrita da posição da tela: ao abrir ou fechar o aviso de erro, `window.scrollY`
 *    é mantido intacto no exato ponto onde o usuário acionou o botão.
 * 3. Fechamento 100% controlado pelo usuário (NUNCA fecha sozinha por temporizador):
 *    só encerra quando o usuário clica no botão de confirmação, no `✕` ou pressiona `Escape`.
 */
export default function SuspendedNotice({ notice, onDismiss }: SuspendedNoticeProps) {
  const headingId = useId();
  const descId = useId();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  function dismissPreservingScroll() {
    const savedX = window.scrollX;
    const savedY = window.scrollY;
    const triggerEl = previousFocusRef.current;
    previousFocusRef.current = null;
    onDismiss();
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
    if (!notice || !mounted) return;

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
        onDismiss();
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
  }, [notice, mounted, onDismiss]);

  if (!notice || !mounted) {
    return null;
  }

  const isError = notice.severity === "ERROR";
  const isWarning = notice.severity === "WARNING";

  const headerClass = isError
    ? "suspended-notice-header suspended-notice-header-error"
    : isWarning
      ? "suspended-notice-header suspended-notice-header-warning"
      : "suspended-notice-header suspended-notice-header-success";

  const cardClass = isError
    ? "suspended-notice-card suspended-notice-card-error"
    : isWarning
      ? "suspended-notice-card suspended-notice-card-warning"
      : "suspended-notice-card suspended-notice-card-success";

  const wrapperClass = isError
    ? "suspended-notice-viewport suspended-notice-viewport-modal"
    : "suspended-notice-viewport";

  const iconSymbol = isError ? "!" : isWarning ? "!" : "✓";

  return createPortal(
    <div className={wrapperClass}>
      <div
        className={cardClass}
        role="alertdialog"
        aria-modal={isError ? "true" : undefined}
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
            <div className="suspended-notice-target-field">
              <strong>Campo identificado:</strong>{" "}
              <code>{notice.targetFieldLabel}</code>
            </div>
          ) : null}

          <p className="suspended-notice-message">{notice.message}</p>

          {notice.guidance ? (
            <div
              className={
                isError
                  ? "suspended-notice-guidance suspended-notice-guidance-error"
                  : "suspended-notice-guidance"
              }
            >
              <strong>Como proceder:</strong> {notice.guidance}
            </div>
          ) : null}
        </div>

        <div className="suspended-notice-footer">
          <span className="suspended-notice-persist-note">
            Este aviso permanece na tela até você fechar.
          </span>

          <div className="suspended-notice-actions">
            {notice.secondaryAction ? (
              notice.secondaryAction.href ? (
                <Link
                  href={notice.secondaryAction.href}
                  target={notice.secondaryAction.externalNewTab ? "_blank" : undefined}
                  rel={
                    notice.secondaryAction.externalNewTab
                      ? "noopener noreferrer"
                      : undefined
                  }
                  className="btn-outline-brand"
                  onClick={() => {
                    if (!notice.secondaryAction?.externalNewTab) {
                      previousFocusRef.current = null;
                      onDismiss();
                    }
                  }}
                >
                  {notice.secondaryAction.label}
                </Link>
              ) : (
                <button
                  type="button"
                  className="btn-outline-brand"
                  onClick={() => {
                    previousFocusRef.current = null;
                    onDismiss();
                    notice.secondaryAction?.onClick?.();
                  }}
                >
                  {notice.secondaryAction.label}
                </button>
              )
            ) : null}

            <button
              ref={closeButtonRef}
              type="button"
              className={
                isError
                  ? "suspended-notice-confirm-btn suspended-notice-confirm-btn-error"
                  : "suspended-notice-confirm-btn suspended-notice-confirm-btn-success"
              }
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
}

/**
 * Adaptador Cliente para Server Components (SSR query params como `?novo_protocolo`,
 * `?acesso_restrito` ou resultado de busca de protocolo) exibirem notificação suspensa
 * com fechamento exclusivo pelo usuário.
 */
export function InitialSuspendedNotice({
  severity,
  message,
  title,
  guidance,
  actionLabel,
  actionHref,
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
      : severity === "WARNING"
        ? SystemNotice.warning(message, { title, guidance, secondaryAction })
        : SystemNotice.success(message, { title, guidance, secondaryAction });

  return <SuspendedNotice notice={notice} onDismiss={() => setDismissedKey(currentKey)} />;
}
