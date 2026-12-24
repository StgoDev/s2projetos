"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import InlineSpinner from "./InlineSpinner";

interface AsyncActionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  loading: boolean;
  loadingLabel: string;
  anyBusy?: boolean;
  children: ReactNode;
}

/**
 * Botão acessível padronizado (Regra 06) com spinner vetorial, verbo no gerúndio e `aria-busy`.
 */
export default function AsyncActionButton({
  loading,
  loadingLabel,
  anyBusy = false,
  disabled,
  className = "btn-solid-brand",
  children,
  ...rest
}: AsyncActionButtonProps) {
  const isDisabled = Boolean(disabled || loading || anyBusy);

  return (
    <button
      {...rest}
      disabled={isDisabled}
      aria-busy={loading}
      className={`${className} async-action-btn ${loading ? "async-action-btn-loading" : ""}`}
    >
      {loading ? (
        <>
          <InlineSpinner size={15} />
          <span>{loadingLabel}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
