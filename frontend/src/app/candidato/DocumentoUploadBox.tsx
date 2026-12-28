"use client";

import { useState } from "react";
import type { ChangeEvent } from "react";
import InlineSpinner from "@/components/InlineSpinner";
import SuspendedNotice from "@/components/SuspendedNotice";
import { SystemNotice } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface DocumentoUploadBoxProps {
  inscricaoId: string;
  exigeTitulos: boolean;
  aguardandoPagamento?: boolean;
  comprovanteEnviado?: boolean;
}

export default function DocumentoUploadBox({
  inscricaoId,
  exigeTitulos,
  aguardandoPagamento = false,
  comprovanteEnviado = false,
}: DocumentoUploadBoxProps) {
  const { opState, isBusy, runAction } = useAsyncAction();

  const defaultCategoria =
    aguardandoPagamento && !comprovanteEnviado
      ? "COMPROVANTE_PAGAMENTO"
      : exigeTitulos
        ? "TITULOS"
        : "COMPROVANTE_PAGAMENTO";

  const [categoria, setCategoria] = useState(defaultCategoria);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [ajudaNotice, setAjudaNotice] = useState<SystemNotice | null>(null);

  function abrirAjudaEnvioDocumentos() {
    setAjudaNotice(
      SystemNotice.help(
        "Escolha na lista a categoria exata do arquivo que deseja anexar à sua inscrição.",
        {
          title: "Qual arquivo enviar neste painel?",
          guidance:
            "• Comprovante de Pagamento: anexe o recibo efetivo do banco (PDF, PNG ou JPG até 10 MB — não envie apenas agendamento). • Prova de Títulos: reúna diplomas e certificados em um único arquivo PDF. • Isenção, Laudo PcD ou Heteroidentificação: anexe a documentação exigida no edital. Todos os arquivos ficam guardados com sigilo LGPD.",
        }
      )
    );
  }

  const ehProvaTitulos = categoria === "TITULOS";
  const acceptFormat = ehProvaTitulos
    ? "application/pdf,.pdf"
    : "application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg";

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;
    inputEl.value = "";

    setErro("");
    setMensagem("");

    await runAction(
      `upload-doc-${inscricaoId}`,
      categoria === "COMPROVANTE_PAGAMENTO"
        ? `Enviando comprovante de pagamento "${file.name}" para conferência financeira...`
        : `Enviando "${file.name}" ao cofre seguro LGPD...`,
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
            setErro(data?.detail || "Não foi possível armazenar o arquivo.");
            return false;
          }
          setMensagem(
            categoria === "COMPROVANTE_PAGAMENTO"
              ? "Comprovante recebido com segurança! Nossa equipe financeira fará a conferência para confirmar sua inscrição."
              : `Documento anexado com sucesso no cofre privado LGPD (Código: ${String(
                  data.arquivo_sha256
                ).slice(0, 16)}...).`
          );
          return true;
        } catch {
          setErro("Falha de conexão ao enviar o arquivo.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  return (
    <div
      style={{
        marginTop: "0.9rem",
        padding: "0.95rem 1.05rem",
        borderRadius: "8px",
        border: aguardandoPagamento && !comprovanteEnviado ? "1.5px solid #0284c7" : "1px solid #cbd5e1",
        background: aguardandoPagamento && !comprovanteEnviado ? "#f8fafc" : "#ffffff",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.5rem",
        }}
      >
        <strong>
          Envio Seguro de Comprovante de Pagamento, Documentos e Prova de Títulos (Cofre Privado
          LGPD)
        </strong>
        <button
          type="button"
          className="btn-help-inline"
          onClick={abrirAjudaEnvioDocumentos}
        >
          <span className="btn-help-badge" aria-hidden="true">
            ?
          </span>
          <span>Qual arquivo enviar?</span>
        </button>
      </div>
      <p className="form-hint" style={{ marginTop: "0.2rem", marginBottom: "0.6rem" }}>
        {ehProvaTitulos
          ? "Formato exigido para Prova de Títulos: arquivo único em PDF (.pdf, até 10 MB)."
          : "Formatos aceitos para comprovantes e documentos: PDF, PNG ou JPG (foto/comprovante do app bancário, até 10 MB)."}
      </p>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "0.65rem",
          alignItems: "center",
        }}
      >
        <select
          aria-label="Categoria do arquivo para envio"
          className="form-select"
          style={{ maxWidth: "390px" }}
          disabled={isBusy}
          value={categoria}
          onChange={(e) => setCategoria(e.target.value)}
        >
          <option value="COMPROVANTE_PAGAMENTO">
            Comprovante de Pagamento da Taxa (Boleto / DAM / PIX)
          </option>
          <option value="TITULOS">Prova de Títulos + Documentos (PDF Único)</option>
          <option value="ISENCAO_CADUNICO">Requerimento de Isenção / CadÚnico / CTPS</option>
          <option value="LAUDO_MEDICO_PCD">Laudo Médico PcD (Art. 11 LGPD)</option>
          <option value="HETEROIDENTIFICACAO">Autodeclaração Étnico-Racial + Documento</option>
          <option value="IDENTIDADE">Documento Civil Complementar</option>
        </select>

        <label
          className={
            categoria === "COMPROVANTE_PAGAMENTO" && aguardandoPagamento && !comprovanteEnviado
              ? "btn-solid-brand async-action-btn"
              : "btn-outline-brand async-action-btn"
          }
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
                  ? "Atualizando inscrição..."
                  : "Enviando arquivo..."}
              </span>
            </>
          ) : categoria === "COMPROVANTE_PAGAMENTO" ? (
            comprovanteEnviado ? (
              "Enviar Novo Comprovante"
            ) : (
              "Anexar Comprovante de Pagamento"
            )
          ) : ehProvaTitulos ? (
            "Anexar PDF de Títulos"
          ) : (
            "Anexar Arquivo"
          )}
          <input
            type="file"
            accept={acceptFormat}
            disabled={isBusy}
            onChange={handleFileChange}
            style={{ display: "none" }}
          />
        </label>
      </div>

      <SuspendedNotice
        notice={
          SystemNotice.fromErrorOrSuccess({
            error: erro,
            success: mensagem,
            errorOptions: {
              title: "Não foi possível anexar o arquivo",
            },
            successOptions: {
              title:
                categoria === "COMPROVANTE_PAGAMENTO"
                  ? "Comprovante enviado para conferência financeira"
                  : "Documento armazenado no cofre privado LGPD",
            },
          }) || ajudaNotice
        }
        onDismiss={() => {
          setErro("");
          setMensagem("");
          setAjudaNotice(null);
        }}
      />

      {isBusy ? (
        <p className="form-hint" style={{ color: "#075985", fontWeight: 700, margin: "0.45rem 0 0" }}>
          {opState.bannerNotice}
        </p>
      ) : null}
    </div>
  );
}
