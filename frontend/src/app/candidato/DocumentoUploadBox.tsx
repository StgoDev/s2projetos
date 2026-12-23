"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ChangeEvent } from "react";

interface DocumentoUploadBoxProps {
  inscricaoId: string;
  exigeTitulos: boolean;
}

export default function DocumentoUploadBox({
  inscricaoId,
  exigeTitulos,
}: DocumentoUploadBoxProps) {
  const router = useRouter();
  const [categoria, setCategoria] = useState(exigeTitulos ? "TITULOS" : "IDENTIDADE");
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setErro("");
    setMensagem("");
    setEnviando(true);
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
        return;
      }
      setMensagem(
        `Arquivo anexado com sucesso no cofre privado LGPD (SHA-256: ${String(
          data.arquivo_sha256
        ).slice(0, 16)}...).`
      );
      router.refresh();
    } catch {
      setErro("Falha de conexão ao enviar arquivo PDF.");
    } finally {
      setEnviando(false);
      e.target.value = "";
    }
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
          value={categoria}
          onChange={(e) => setCategoria(e.target.value)}
        >
          <option value="TITULOS">Prova de Títulos + Documentos (PDF Único)</option>
          <option value="ISENCAO_CADUNICO">Requerimento de Isenção / CadÚnico / CTPS</option>
          <option value="LAUDO_MEDICO_PCD">Laudo Médico PcD (Art. 11 LGPD)</option>
          <option value="HETEROIDENTIFICACAO">Autodeclaração Étnico-Racial + Documento</option>
        </select>

        <label
          className="btn-outline-brand"
          style={{ cursor: enviando ? "wait" : "pointer", display: "inline-block" }}
        >
          {enviando ? "Criptografando e Enviando..." : "Anexar PDF"}
          <input
            type="file"
            accept="application/pdf,.pdf"
            disabled={enviando}
            onChange={handleFileChange}
            style={{ display: "none" }}
          />
        </label>
      </div>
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
