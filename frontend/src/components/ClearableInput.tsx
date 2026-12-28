"use client";

import { useRef } from "react";
import type { CSSProperties, InputHTMLAttributes } from "react";

interface ClearableInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> {
  value: string;
  onValueChange: (nextValue: string) => void;
  onClear: () => void;
  clearLabel?: string;
  wrapperStyle?: CSSProperties;
}

/**
 * Campo de texto reutilizável com botão integrado e acessível de limpeza rápida (`✕`)
 * conforme Regra 07 §3.5 (SOLID SRP/OCP & WCAG 2.1 AA).
 *
 * Ao clicar em `✕`, executa `onClear()` (limpando input, estado em memória e URL transitória)
 * e devolve o foco ao campo com `preventScroll: true`.
 */
export default function ClearableInput({
  value,
  onValueChange,
  onClear,
  clearLabel = "Limpar campo",
  wrapperStyle,
  className = "form-input",
  disabled,
  ...rest
}: ClearableInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hasContent = value.length > 0;

  function handleClearClick() {
    onClear();
    window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
  }

  return (
    <div className="clearable-input-wrapper" style={wrapperStyle}>
      <input
        {...rest}
        ref={inputRef}
        value={value}
        disabled={disabled}
        onChange={(e) => onValueChange(e.target.value)}
        className={hasContent ? `${className} clearable-input-has-btn` : className}
      />
      {hasContent && !disabled ? (
        <button
          type="button"
          className="clearable-input-btn"
          aria-label={clearLabel}
          title={clearLabel}
          onClick={handleClearClick}
        >
          ✕
        </button>
      ) : null}
    </div>
  );
}
