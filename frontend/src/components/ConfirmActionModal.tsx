"use client";

import { useEffect, useRef } from "react";
import type { DeletionConfirmationRequest } from "@/domain/editais/DeletionConfirmation";

interface ConfirmActionModalProps {
  request: DeletionConfirmationRequest | null;
  onCancel: () => void;
  onConfirmed: () => void;
}

export default function ConfirmActionModal({
  request,
  onCancel,
  onConfirmed,
}: ConfirmActionModalProps) {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!request) return;
    cancelBtnRef.current?.focus({ preventScroll: true });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onCancel();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [request, onCancel]);

  if (!request) {
    return null;
  }

  return (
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
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        aria-describedby="confirm-modal-desc"
      >
        <h2 id="confirm-modal-title" style={{ margin: "0 0 0.45rem", fontSize: "1.22rem" }}>
          {request.dialogHeading}
        </h2>
        <p id="confirm-modal-desc" className="form-hint" style={{ margin: 0 }}>
          Confira atentamente os dados do item abaixo antes de confirmar:
        </p>

        <div className="confirm-modal-target">
          <div style={{ fontSize: "0.78rem", fontWeight: 800, textTransform: "uppercase" }}>
            Item que será {request.verb === "Arquivar" ? "arquivado" : "removido"} —{" "}
            {request.categoryLabel}
          </div>
          <div style={{ fontSize: "1.02rem", fontWeight: 700, margin: "0.25rem 0" }}>
            <code>{request.identifier}</code> — {request.title}
          </div>
          <div style={{ fontSize: "0.87rem" }}>{request.details}</div>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "flex-end",
            gap: "0.65rem",
          }}
        >
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn-outline-brand"
            onClick={onCancel}
          >
            Cancelar e Manter
          </button>
          <button
            type="button"
            className="btn-danger-solid"
            onClick={() => {
              request.confirm();
              onConfirmed();
            }}
          >
            {request.confirmButtonLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
