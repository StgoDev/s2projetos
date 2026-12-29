"use client";

import { useState } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import SuspendedNotice from "@/components/SuspendedNotice";
import { SystemNotice } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface DocItem {
  id: string;
  categoria: string;
  arquivo_sha256: string;
  tamanho_bytes: number;
}

interface CandidatoComissao {
  inscricao_id: string;
  protocolo: string;
  cargo_codigo: string;
  candidato_nome: string;
  cpf_mascarado: string;
  modalidade_solicitada: string;
  pcd_deferido: boolean;
  cota_racial_deferida: boolean;
  documentos: DocItem[];
}

interface Props {
  fila: CandidatoComissao[];
  roles: string[];
}

export default function ComissoesSplitViewClient({ fila, roles }: Props) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const podeJulgar = roles.includes("COMISSAO_COTAS") || roles.includes("PERICIA_PCD");
  const tipoPadrao = roles.includes("PERICIA_PCD") ? "BIOPSICOSSOCIAL_PCD" : "HETEROIDENTIFICACAO";

  const [selecionado, setSelecionado] = useState<CandidatoComissao | null>(fila[0] || null);
  const [urlTemporaria, setUrlTemporaria] = useState("");
  const [parecerTexto, setParecerTexto] = useState("");
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");

  async function abrirDocumentoAuditado(docId: string) {
    setErro("");
    setMsg("");
    await runAction(`doc-url-${docId}`, "Gerando link privado temporário e gravando auditoria", async () => {
      try {
        const resp = await fetch(
          `/api/gestao/proxy/avaliacao/comissoes/documentos/${docId}/url-temporaria`,
          { method: "POST" }
        );
        const data = await resp.json();
        if (!resp.ok) {
          setErro(data?.detail || "Acesso ao documento sensível bloqueado.");
          return false;
        }
        setUrlTemporaria(data.url_temporaria);
        setMsg(
          `Evento DOCUMENT_ACCESSED gravado na trilha de auditoria. URL temporária válida por ${data.ttl_segundos}s.`
        );
        return true;
      } catch {
        setErro("Erro de conexão ao gerar acesso temporário.");
        return false;
      }
    });
  }

  async function registrarParecer(deferido: boolean) {
    if (!selecionado) return;
    setErro("");
    setMsg("");
    await runAction(
      deferido ? "parecer-deferir" : "parecer-indeferir",
      deferido
        ? "Registrando deferimento fundamentado da comissão"
        : "Registrando indeferimento fundamentado da comissão",
      async () => {
        try {
          const resp = await fetch("/api/gestao/proxy/avaliacao/comissoes/parecer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              inscricao_id: selecionado.inscricao_id,
              tipo_comissao: tipoPadrao,
              deferido,
              parecer_fundamentado:
                parecerTexto.trim() ||
                (deferido
                  ? "Enquadramento confirmado pela comissão conforme critérios legais do edital."
                  : "Não atendidos os requisitos fenotípicos/biopsicossociais previstos no edital."),
              eliminado_por_fraude: false,
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha ao registrar parecer da comissão.");
            return false;
          }
          setMsg(`Parecer ${data.status} registrado com sucesso.`);
          setParecerTexto("");
          return true;
        } catch {
          setErro("Erro de conexão ao registrar parecer.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  return (
    <div>
      <ProcessingNoticeBar state={opState} />

      <SuspendedNotice
        notice={SystemNotice.fromErrorOrSuccess({
          error: erro,
          success: msg,
          errorOptions: {
            title: "Não foi possível concluir o ato da comissão",
          },
          successOptions: {
            title: "Registro auditado pela comissão",
            secondaryAction: urlTemporaria
              ? {
                  label: "Abrir Artefato Privado Assinado ↗",
                  href: urlTemporaria,
                  externalNewTab: true,
                  primaryStyle: true,
                }
              : undefined,
          },
        })}
        onDismiss={() => {
          setErro("");
          setMsg("");
        }}
      />

      <div className="split-view-grid">
        {/* Coluna Esquerda: Fila + Visualizador Privado Temporário (<= 120s) */}
        <div className="card">
          <h2 style={{ marginTop: 0 }}>1. Inscrições em Reserva Legal &amp; Laudos Privados</h2>
          {fila.length === 0 ? (
            <p className="form-hint">Nenhuma inscrição optante por reserva de vagas no momento.</p>
          ) : (
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.6rem" }}>
              {fila.map((item) => (
                <li
                  key={item.inscricao_id}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                    padding: "0.75rem",
                    background:
                      selecionado?.inscricao_id === item.inscricao_id
                        ? "var(--bg-alt)"
                        : "var(--surface)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                    <strong>{item.candidato_nome}</strong>
                    <span className="badge-status">{item.modalidade_solicitada}</span>
                  </div>
                  <div className="form-hint">
                    Protocolo: <code>{item.protocolo}</code> • CPF: <code>{item.cpf_mascarado}</code>
                  </div>
                  <div style={{ marginTop: "0.5rem", display: "flex", gap: "0.5rem" }}>
                    <button
                      type="button"
                      className="btn-outline-brand"
                      onClick={() => {
                        setSelecionado(item);
                        setUrlTemporaria("");
                      }}
                    >
                      Selecionar para Análise
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {selecionado ? (
            <div style={{ marginTop: "1.25rem", borderTop: "1px solid var(--border)", paddingTop: "1rem" }}>
              <h3 style={{ marginTop: 0 }}>
                Artefatos em <code>s2-docs-private</code> ({selecionado.documentos.length})
              </h3>
              {selecionado.documentos.length === 0 ? (
                <p className="form-hint">Nenhum anexo privado enviado para esta inscrição.</p>
              ) : (
                selecionado.documentos.map((doc) => (
                  <div key={doc.id} style={{ marginBottom: "0.65rem" }}>
                    <div>
                      <strong>{doc.categoria}</strong> ({doc.tamanho_bytes} bytes)
                    </div>
                    <code className="hash-box">SHA-256: {doc.arquivo_sha256}</code>
                    <AsyncActionButton
                      type="button"
                      anyBusy={isBusy}
                      loading={isActionBusy(`doc-url-${doc.id}`)}
                      loadingLabel="Gerando link seguro..."
                      onClick={() => abrirDocumentoAuditado(doc.id)}
                      className="btn-outline-brand"
                      style={{ marginTop: "0.45rem" }}
                    >
                      Gerar URL Temporária Auditada (120s)
                    </AsyncActionButton>
                  </div>
                ))
              )}

              {urlTemporaria ? (
                <div className="editable-item-card" style={{ marginTop: "0.85rem", marginBottom: 0 }}>
                  <strong>Acesso Temporário Liberado:</strong>{" "}
                  <a href={urlTemporaria} target="_blank" rel="noreferrer">
                    Abrir Artefato Privado Assinado ↗
                  </a>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Coluna Direita: Emissão do Parecer Fundamentado */}
        <div className="card">
          <h2 style={{ marginTop: 0 }}>2. Emissão de Parecer Fundamentado ({tipoPadrao})</h2>
          {!selecionado ? (
            <p className="form-hint">Selecione um candidato à esquerda para lavrar o parecer.</p>
          ) : (
            <div>
              <p>
                <strong>Analisando:</strong> {selecionado.candidato_nome} (
                <code>{selecionado.protocolo}</code>)
              </p>
              <p className="form-hint">
                Status atual — PcD:{" "}
                <strong>{selecionado.pcd_deferido ? "DEFERIDO" : "PENDENTE/INDEFERIDO"}</strong> •
                Cota Racial:{" "}
                <strong>
                  {selecionado.cota_racial_deferida ? "DEFERIDA" : "PENDENTE/INDEFERIDA"}
                </strong>
              </p>

              <div className="form-field" style={{ marginTop: "1rem" }}>
                <label htmlFor="parecer-comissao-txt" className="form-label">
                  Motivação Técnica / Fenotípica / Biopsicossocial *
                </label>
                <textarea
                  id="parecer-comissao-txt"
                  rows={5}
                  className="form-textarea"
                  value={parecerTexto}
                  onChange={(e) => setParecerTexto(e.target.value)}
                  placeholder="Descreva os fundamentos objetivos da decisão colegiada..."
                />
              </div>

              {podeJulgar ? (
                <div className="edital-actions">
                  <AsyncActionButton
                    type="button"
                    anyBusy={isBusy}
                    loading={isActionBusy("parecer-deferir")}
                    loadingLabel="Deferindo enquadramento..."
                    onClick={() => registrarParecer(true)}
                    className="btn-solid-brand"
                  >
                    Deferir Enquadramento na Cota
                  </AsyncActionButton>
                  <AsyncActionButton
                    type="button"
                    anyBusy={isBusy}
                    loading={isActionBusy("parecer-indeferir")}
                    loadingLabel="Registrando indeferimento..."
                    onClick={() => registrarParecer(false)}
                    className="btn-outline-brand"
                  >
                    Indeferir (Manter na Ampla Concorrência)
                  </AsyncActionButton>
                </div>
              ) : (
                <p className="form-hint">Modo auditoria (somente leitura).</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
