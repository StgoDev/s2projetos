"use client";

import { useState } from "react";
import type { ChangeEvent } from "react";
import ConfirmActionModal from "@/components/ConfirmActionModal";
import InlineSpinner from "@/components/InlineSpinner";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import SuspendedNotice from "@/components/SuspendedNotice";
import { DeletionConfirmationRequest } from "@/domain/editais/DeletionConfirmation";
import { SystemNotice } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface VerificacaoCandidatoCardProps {
  possuiFoto: boolean;
  fotoSha256: string;
  possuiDocumentoFoto: boolean;
  docIdentidadeTipo: string;
  docIdentidadeSha256: string;
  cadastroVerificado: boolean;
  dataNascimentoFormatada: string;
}

const TIPOS_DOC_LABELS: Record<string, string> = {
  RG_CIN: "RG / Carteira de Identidade Nacional (CIN)",
  CNH: "CNH — Carteira Nacional de Habilitação",
  CONSELHO_CLASSE: "Carteira de Conselho Profissional (OAB, CREF, CRM, etc.)",
  CTPS: "Carteira de Trabalho (CTPS)",
  PASSAPORTE: "Passaporte Brasileiro Vigente",
};

export default function VerificacaoCandidatoCard({
  possuiFoto,
  fotoSha256,
  possuiDocumentoFoto,
  docIdentidadeTipo,
  docIdentidadeSha256,
  cadastroVerificado,
  dataNascimentoFormatada,
}: VerificacaoCandidatoCardProps) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const [expandido, setExpandido] = useState(!cadastroVerificado);
  const [tipoDoc, setTipoDoc] = useState(docIdentidadeTipo || "RG_CIN");
  const [msgSucesso, setMsgSucesso] = useState("");
  const [msgErro, setMsgErro] = useState("");
  const [ajudaNotice, setAjudaNotice] = useState<SystemNotice | null>(null);
  const [confirmacao, setConfirmacao] = useState<DeletionConfirmationRequest | null>(null);

  function abrirAjudaVerificacao() {
    setAjudaNotice(
      SystemNotice.help(
        "A verificação confirma sua identidade cadastral para todos os certames em que você participar na plataforma S2 Projetos.",
        {
          title: "Como funciona a Verificação de Candidato",
          guidance:
            "1) Envie uma foto nítida do seu rosto (3x4 ou perfil em PNG/JPG até 5 MB). 2) Selecione o tipo do seu documento oficial com foto (RG/CIN, CNH, Carteira Profissional, CTPS ou Passaporte) e anexe o arquivo legível (PDF, PNG ou JPG até 10 MB). Seus arquivos ficam protegidos em cofre privado criptografado (LGPD).",
        }
      )
    );
  }

  const enviandoFoto = isActionBusy("upload-foto");
  const enviandoDoc = isActionBusy("upload-doc");

  async function handleFotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;
    inputEl.value = "";

    setMsgErro("");
    setMsgSucesso("");

    await runAction(
      "upload-foto",
      `Enviando foto "${file.name}" e atualizando seu perfil`,
      async () => {
        try {
          const formData = new FormData();
          formData.append("arquivo", file);
          const resp = await fetch("/api/candidato/verificacao/foto", {
            method: "POST",
            body: formData,
          });
          const data = await resp.json();
          if (!resp.ok) {
            setMsgErro(data?.detail || "Não foi possível salvar sua foto.");
            return false;
          }
          setMsgSucesso(
            data?.cadastro_verificado
              ? "Foto salva! Seu perfil agora possui o selo Candidato Verificado."
              : "Foto salva com sucesso e exibida no topo do seu painel!"
          );
          return true;
        } catch {
          setMsgErro("Falha de comunicação ao enviar a foto.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function handleDocumentoUpload(e: ChangeEvent<HTMLInputElement>) {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;
    inputEl.value = "";

    setMsgErro("");
    setMsgSucesso("");

    await runAction(
      "upload-doc",
      `Criptografando e salvando documento "${file.name}" no cofre seguro`,
      async () => {
        try {
          const formData = new FormData();
          formData.append("tipo_documento", tipoDoc);
          formData.append("arquivo", file);
          const resp = await fetch("/api/candidato/verificacao/documento", {
            method: "POST",
            body: formData,
          });
          const data = await resp.json();
          if (!resp.ok) {
            setMsgErro(data?.detail || "Não foi possível salvar seu documento com foto.");
            return false;
          }
          setMsgSucesso(
            data?.cadastro_verificado
              ? "Documento salvo! Seu perfil agora possui o selo Candidato Verificado."
              : "Documento oficial com foto armazenado com sucesso no cofre privado LGPD."
          );
          return true;
        } catch {
          setMsgErro("Falha de comunicação ao enviar o documento.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function executarRemocao(alvo: "foto" | "documento") {
    setMsgErro("");
    setMsgSucesso("");
    await runAction(
      `remover-${alvo}`,
      alvo === "foto" ? "Removendo foto do perfil" : "Removendo documento do perfil",
      async () => {
        try {
          const resp = await fetch(`/api/candidato/verificacao/${alvo}`, {
            method: "DELETE",
          });
          const data = await resp.json();
          if (!resp.ok) {
            setMsgErro(data?.detail || "Não foi possível remover o item.");
            return false;
          }
          setMsgSucesso(
            alvo === "foto"
              ? "Foto removida do perfil. Você pode enviar uma nova imagem quando desejar."
              : "Documento removido do perfil. Envie um novo documento com foto para reativar o selo."
          );
          setExpandido(true);
          return true;
        } catch {
          setMsgErro("Erro de conexão ao remover item.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  return (
    <section className="card" aria-labelledby="verificacao-candidato-heading">
      <ConfirmActionModal
        request={confirmacao}
        onCancel={() => setConfirmacao(null)}
        onConfirmed={() => setConfirmacao(null)}
      />

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
        }}
      >
        <div>
          <span className="section-eyebrow">Identificação &amp; Segurança Cadastral (LGPD)</span>
          <h2 id="verificacao-candidato-heading" style={{ margin: "0.15rem 0 0", fontSize: "1.25rem" }}>
            {cadastroVerificado
              ? "✓ Cadastro de Candidato Verificado"
              : "Complete sua Verificação de Candidato (Foto + Documento Oficial com Foto)"}
          </h2>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.55rem" }}>
          <button
            type="button"
            className="btn-help-inline"
            onClick={abrirAjudaVerificacao}
          >
            <span className="btn-help-badge" aria-hidden="true">
              ?
            </span>
            <span>Ajuda sobre verificação</span>
          </button>

          <button
            type="button"
            className="btn-outline-brand"
            onClick={() => setExpandido((v) => !v)}
          >
            {expandido ? "Recolher Painel de Verificação" : "Gerenciar Foto e Documento"}
          </button>
        </div>
      </div>

      <div style={{ marginTop: opState.isBusy ? "0.85rem" : 0 }}>
        <ProcessingNoticeBar state={opState} />
      </div>

      <SuspendedNotice
        notice={
          SystemNotice.fromErrorOrSuccess({
            error: msgErro,
            success: msgSucesso,
            errorOptions: {
              title: "Não foi possível atualizar sua verificação cadastral",
            },
            successOptions: {
              title: "Verificação cadastral atualizada",
            },
          }) || ajudaNotice
        }
        onDismiss={() => {
          setMsgErro("");
          setMsgSucesso("");
          setAjudaNotice(null);
        }}
      />

      {expandido ? (
        <div style={{ marginTop: "1rem" }}>
          <p className="form-hint" style={{ marginTop: 0, marginBottom: "1rem" }}>
            Sua <strong>Data de Nascimento ({dataNascimentoFormatada})</strong> e seu{" "}
            <strong>CPF</strong> já estão validados. Envie abaixo sua foto de perfil e um documento
            oficial com foto — ambos ficam protegidos no bucket privado{" "}
            <code>s2-docs-private</code>.
          </p>

          <div className="form-grid-12">
            {/* Passo A: Foto de Identificação do Candidato */}
            <div className="editable-item-card col-6" style={{ marginBottom: 0 }}>
              <div className="editable-item-header">
                <strong>1. Minha Foto de Identificação (3x4 / Perfil)</strong>
                <span className={possuiFoto ? "badge-status" : "badge-warn"}>
                  {possuiFoto ? "Enviada" : "Pendente"}
                </span>
              </div>

              <p className="form-hint" style={{ marginTop: 0, marginBottom: "0.85rem" }}>
                Formatos aceitos: <strong>PNG ou JPEG</strong> (até 5 MB). Esta foto é exibida ao
                lado do seu nome no topo da Área do Candidato.
              </p>

              {possuiFoto ? (
                <p className="form-hint" style={{ marginBottom: "0.85rem" }}>
                  SHA-256 registrado: <code>{fotoSha256.slice(0, 20)}...</code>
                </p>
              ) : null}

              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.55rem" }}>
                <label
                  className="btn-solid-brand async-action-btn"
                  aria-busy={enviandoFoto}
                  style={{ cursor: isBusy ? "wait" : "pointer", display: "inline-flex" }}
                >
                  {enviandoFoto ? (
                    <>
                      <InlineSpinner size={15} />
                      <span>Salvando Foto...</span>
                    </>
                  ) : possuiFoto ? (
                    "Substituir Minha Foto"
                  ) : (
                    "Enviar Minha Foto"
                  )}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                    disabled={isBusy}
                    onChange={handleFotoUpload}
                    style={{ display: "none" }}
                  />
                </label>

                {possuiFoto ? (
                  <button
                    type="button"
                    className="btn-danger-outline"
                    onClick={() =>
                      setConfirmacao(
                        DeletionConfirmationRequest.forCandidateVerificationItem({
                          itemType: "FOTO",
                          sha256: fotoSha256,
                          onConfirm: () => executarRemocao("foto"),
                        })
                      )
                    }
                  >
                    ✕ Remover Foto
                  </button>
                ) : null}
              </div>
            </div>

            {/* Passo B: Documento Oficial com Foto */}
            <div className="editable-item-card col-6" style={{ marginBottom: 0 }}>
              <div className="editable-item-header">
                <strong>2. Documento Oficial com Foto</strong>
                <span className={possuiDocumentoFoto ? "badge-status" : "badge-warn"}>
                  {possuiDocumentoFoto ? "Enviado" : "Pendente"}
                </span>
              </div>

              <div className="form-field" style={{ marginBottom: "0.75rem" }}>
                <label htmlFor="verif-tipo-doc" className="form-label">
                  Tipo de Documento Oficial *
                </label>
                <select
                  id="verif-tipo-doc"
                  className="form-select"
                  value={tipoDoc}
                  onChange={(e) => setTipoDoc(e.target.value)}
                >
                  {Object.entries(TIPOS_DOC_LABELS).map(([cod, rotulo]) => (
                    <option key={cod} value={cod}>
                      {rotulo}
                    </option>
                  ))}
                </select>
              </div>

              <p className="form-hint" style={{ marginTop: 0, marginBottom: "0.85rem" }}>
                Formatos aceitos: <strong>PDF, PNG ou JPEG</strong> (até 10 MB, frente e verso
                legíveis).
                {possuiDocumentoFoto ? (
                  <>
                    {" "}
                    • Atual: <strong>{TIPOS_DOC_LABELS[docIdentidadeTipo] || docIdentidadeTipo}</strong>{" "}
                    (<code>{docIdentidadeSha256.slice(0, 16)}...</code>)
                  </>
                ) : null}
              </p>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.55rem" }}>
                <label
                  className="btn-solid-brand async-action-btn"
                  aria-busy={enviandoDoc}
                  style={{ cursor: isBusy ? "wait" : "pointer", display: "inline-flex" }}
                >
                  {enviandoDoc ? (
                    <>
                      <InlineSpinner size={15} />
                      <span>Salvando Documento...</span>
                    </>
                  ) : possuiDocumentoFoto ? (
                    "Substituir Documento"
                  ) : (
                    "Anexar Documento com Foto"
                  )}
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg"
                    disabled={isBusy}
                    onChange={handleDocumentoUpload}
                    style={{ display: "none" }}
                  />
                </label>

                {possuiDocumentoFoto ? (
                  <a
                    href="/api/candidato/verificacao/documento"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-outline-brand"
                  >
                    Visualizar Meu Documento
                  </a>
                ) : null}

                {possuiDocumentoFoto ? (
                  <button
                    type="button"
                    className="btn-danger-outline"
                    onClick={() =>
                      setConfirmacao(
                        DeletionConfirmationRequest.forCandidateVerificationItem({
                          itemType: "DOCUMENTO",
                          sha256: docIdentidadeSha256,
                          docSubtypeLabel:
                            TIPOS_DOC_LABELS[docIdentidadeTipo] || docIdentidadeTipo,
                          onConfirm: () => executarRemocao("documento"),
                        })
                      )
                    }
                  >
                    ✕ Remover
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
