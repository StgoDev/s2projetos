"use client";

import { useState } from "react";
import type { ChangeEvent } from "react";
import InlineSpinner from "@/components/InlineSpinner";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface DocumentoUploadBoxProps {
  inscricaoId: string;
  exigeTitulos: boolean;
}

export default function DocumentoUploadBox({
  inscricaoId,
  exigeTitulos,
}: DocumentoUploadBoxProps) {
  const { opState, isBusy, runAction } = useAsyncAction();
  const [categoria, setCategoria] = useState(exigeTitulos ? "TITULOS" : "IDENTIDADE");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;
    inputEl.value = "";

    setErro("");
    setMensagem("");

    await runAction(
      `upload-doc-${inscricaoId}`,
      `Enviando "${file.name}" e validando assinatura digital...`,
      async () => {
        try {
          const formData = new FormData();
          formData.append("categoria", categoria);
          formData.append("arquivo", file);

          const resp = await fetch(`/api/candidato/documentos/${encodeURIComponent(inscricaoId)}`, {
            method: "POST",
            body: formData,
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Não foi possível armazenar o documento.");
            return false;
          }
          setMensagem(
            `Arquivo anexado com sucesso no cofre privado LGPD (Código: ${String(
              data.arquivo_sha256
            ).slice(0, 16)}...).`
          );
          return true;
        } catch {
          setErro("Falha de conexão ao enviar arquivo PDF.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  return (
    <div
      style={{
        marginTop: "0.85rem",
        padding: "0.85rem 1rem",
        borderRadius: "8px",
        border: "1px solid #cbd5e1",
        background: "#ffffff",
      }}
    >
      <strong>Envio Seguro de Documentos / Prova de Títulos (PDF — Cofre Privado LGPD)</strong>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "0.65rem",
          alignItems: "center",
          marginTop: "0.5rem",
        }}
      >
        <select
          aria-label="Categoria do documento para envio"
          className="form-select"
          style={{ maxWidth: "310px" }}
          disabled={isBusy}
          value={categoria}
          onChange={(e) => setCategoria(e.target.value)}
        >
          <option value="TITULOS">Prova de Títulos + Documentos (PDF Único)</option>
          <option value="ISENCAO_CADUNICO">Requerimento de Isenção / CadÚnico / CTPS</option>
          <option value="LAUDO_MEDICO_PCD">Laudo Médico PcD (Art. 11 LGPD)</option>
          <option value="HETEROIDENTIFICACAO">Autodeclaração Étnico-Racial + Documento</option>
        </select>

        <label
          className="btn-outline-brand async-action-btn"
          aria-busy={isBusy}
          style={{
            cursor: isBusy ? "wait" : "pointer",
            display: "inline-flex",
            opacity: isBusy ? 0.88 : 1,
          }}
        >
          {isBusy ? (
            <>
              <InlineSpinner size={15} />
              <span>
                {opState.phase === "REFRESHING_VIEW"
                  ? "Atualizando lista..."
                  : "Enviando PDF..."}
              </span>
            </>
          ) : (
            "Anexar PDF"
          )}
          <input
            type="file"
            accept="application/pdf,.pdf"
            disabled={isBusy}
            onChange={handleFileChange}
            style={{ display: "none" }}
          />
        </label>
      </div>
      {isBusy ? (
        <p className="form-hint" style={{ color: "#075985", fontWeight: 700, margin: "0.45rem 0 0" }}>
          {opState.bannerNotice}
        </p>
      ) : null}
      {erro ? (
        <p className="form-hint" style={{ color: "#b91c1c", margin: "0.45rem 0 0" }}>
          {erro}
        </p>
      ) : null}
      {mensagem ? (
        <p className="form-hint" style={{ color: "#15803d", margin: "0.45rem 0 0" }}>
          {mensagem}
        </p>
      ) : null}
    </div>
  );
}
