"use client";

import type { DestructiveVerb, EtapaPreviewSnapshot } from "@/domain/editais/DeletionConfirmation";

interface CronogramaStageCardProps {
  index: number;
  etapa: EtapaPreviewSnapshot;
  canRemove: boolean;
  actionVerb: DestructiveVerb;
  onFieldChange: <K extends keyof EtapaPreviewSnapshot>(
    index: number,
    field: K,
    value: EtapaPreviewSnapshot[K]
  ) => void;
  onRequestRemove: (index: number) => void;
}

export default function CronogramaStageCard({
  index,
  etapa,
  canRemove,
  actionVerb,
  onFieldChange,
  onRequestRemove,
}: CronogramaStageCardProps) {
  const codeId = `etapa-cod-${index}`;
  const titleId = `etapa-tit-${index}`;
  const startId = `etapa-ini-${index}`;
  const endId = `etapa-fim-${index}`;

  return (
    <div className="editable-item-card">
      <div className="editable-item-header">
        <strong>
          Etapa #{index + 1} — <code>{etapa.codigo_etapa || "NOVA_ETAPA"}</code>
        </strong>

        {canRemove ? (
          <button
            type="button"
            className="btn-danger-outline"
            aria-label={`${actionVerb} etapa ${etapa.titulo || etapa.codigo_etapa}`}
            onClick={() => onRequestRemove(index)}
          >
            ✕ {actionVerb} Etapa
          </button>
        ) : null}
      </div>

      {/* Linha 1: Código e Descrição da Atividade */}
      <div className="form-grid-12" style={{ marginBottom: "0.95rem" }}>
        <div className="form-field col-4">
          <label htmlFor={codeId} className="form-label">
            Código da Etapa *
          </label>
          <input
            id={codeId}
            type="text"
            required
            className="form-input"
            value={etapa.codigo_etapa}
            onChange={(e) =>
              onFieldChange(index, "codigo_etapa", e.target.value.toUpperCase())
            }
          />
        </div>

        <div className="form-field col-8">
          <label htmlFor={titleId} className="form-label">
            Descrição da Atividade / Etapa *
          </label>
          <input
            id={titleId}
            type="text"
            required
            className="form-input"
            value={etapa.titulo}
            onChange={(e) => onFieldChange(index, "titulo", e.target.value)}
          />
        </div>
      </div>

      {/* Linha 2: Datas e Horários de Início e Encerramento */}
      <div className="form-grid-12">
        <div className="form-field col-6">
          <label htmlFor={startId} className="form-label">
            Data e Hora de Início *
          </label>
          <input
            id={startId}
            type="datetime-local"
            required
            className="form-input"
            value={etapa.inicio_local}
            onChange={(e) => onFieldChange(index, "inicio_local", e.target.value)}
          />
        </div>

        <div className="form-field col-6">
          <label htmlFor={endId} className="form-label">
            Data e Hora de Encerramento *
          </label>
          <input
            id={endId}
            type="datetime-local"
            required
            className="form-input"
            value={etapa.fim_local}
            onChange={(e) => onFieldChange(index, "fim_local", e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
