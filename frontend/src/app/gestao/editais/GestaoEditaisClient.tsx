"use client";

import Link from "next/link";
import { useState } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import ResponsiveTable from "@/components/ResponsiveTable";
import SuspendedNotice from "@/components/SuspendedNotice";
import {
  SystemNotice,
  TransientUrlParamsCleaner,
} from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface CertameItem {
  id: string;
  codigo: string;
  slug: string;
  titulo: string;
  orgao_sigla: string;
  orgao_nome: string;
  numero_edital: string;
  modalidade_certame: string;
  status: string;
  versao_vigente: number;
  validade_meses: number;
  metodos_pagamento_aceitos: string[];
  exige_titulos_na_inscricao: boolean;
  contato_oficial_email: string;
  edital_pdf_sha256: string;
  tem_pdf_anexado: boolean;
  inscricao_aberta_agora: boolean;
  elaborado_por_id: string;
  ultimo_editor_id: string;
  homologado_por_id: string;
  cargos: {
    codigo: string;
    nome: string;
    vagas_imediatas: number;
  }[];
  total_retificacoes: number;
  total_revisoes: number;
}

interface GestaoEditaisClientProps {
  certames: CertameItem[];
  roles: string[];
  actorId: string;
  codigoRecemCriado?: string;
  codigoRecemEditado?: string;
}

type FiltroStatus = "TODOS" | "RASCUNHO" | "ATIVOS" | "OUTROS";

export default function GestaoEditaisClient({
  certames,
  roles,
  actorId,
  codigoRecemCriado = "",
  codigoRecemEditado = "",
}: GestaoEditaisClientProps) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const ehGestor = roles.includes("GESTOR_EDITAL");
  const ehHomologador = roles.includes("HOMOLOGADOR");

  const [filtro, setFiltro] = useState<FiltroStatus>("TODOS");
  const [msgSucesso, setMsgSucesso] = useState(
    codigoRecemCriado
      ? `Rascunho ${codigoRecemCriado} salvo com sucesso! Agora aguarda conferência do PDF e homologação pelo perfil HOMOLOGADOR.`
      : codigoRecemEditado
        ? `Edição do certame ${codigoRecemEditado} gravada com sucesso e registrada no Histórico Antes/Depois com assinatura HMAC-SHA256.`
        : ""
  );
  const [msgErro, setMsgErro] = useState("");

  const [pdfPreviewSha, setPdfPreviewSha] = useState("");
  const [pdfPreviewLabel, setPdfPreviewLabel] = useState("");

  const qtdRascunhos = certames.filter((c) => c.status === "RASCUNHO").length;
  const qtdAtivos = certames.filter((c) =>
    ["PUBLICADO", "INSCRICOES_ABERTAS"].includes(c.status)
  ).length;
  const qtdOutros = certames.length - qtdRascunhos - qtdAtivos;

  const certamesFiltrados = certames.filter((c) => {
    if (filtro === "RASCUNHO") return c.status === "RASCUNHO";
    if (filtro === "ATIVOS") return ["PUBLICADO", "INSCRICOES_ABERTAS"].includes(c.status);
    if (filtro === "OUTROS") {
      return !["RASCUNHO", "PUBLICADO", "INSCRICOES_ABERTAS"].includes(c.status);
    }
    return true;
  });

  async function transicionar(cod: string, novoStatus: string) {
    setMsgErro("");
    setMsgSucesso("");
    const rotulo =
      novoStatus === "PUBLICADO"
        ? `Homologando publicação do edital ${cod}`
        : `Abrindo inscrições do edital ${cod}`;

    await runAction(
      `transicionar-${cod}-${novoStatus}`,
      rotulo,
      async () => {
        try {
          const resp = await fetch(`/api/gestao/proxy/editais/certames/${cod}/transicionar`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              novo_status: novoStatus,
              motivo: `Ato administrativo via Gestão Interna Next.js por ${actorId}`,
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setMsgErro(data?.detail || "Transição bloqueada pelas regras de negócio/SoD.");
            return false;
          }
          setMsgSucesso(
            `Certame ${cod} atualizado para ${data.status} e portal público revalidado.`
          );
          return true;
        } catch {
          setMsgErro("Falha de conexão ao executar transição do certame.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function anteciparJanelaInscricao(cod: string) {
    setMsgErro("");
    setMsgSucesso("");
    await runAction(
      `antecipar-${cod}`,
      `Liberando imediatamente a janela de inscrições de ${cod}`,
      async () => {
        try {
          const resp = await fetch(
            `/api/gestao/proxy/editais/certames/${cod}/antecipar-inscricao`,
            { method: "POST" }
          );
          const data = await resp.json();
          if (!resp.ok) {
            setMsgErro(data?.detail || "Não foi possível abrir a janela temporal agora.");
            return false;
          }
          setMsgSucesso(
            `Janela de inscrição do certame ${data.codigo} aberta imediatamente com registro histórico auditado.`
          );
          return true;
        } catch {
          setMsgErro("Falha de conexão ao liberar janela de inscrição.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  const codigoDestaque = codigoRecemCriado || codigoRecemEditado;

  return (
    <div>
      <ProcessingNoticeBar state={opState} />

      <SuspendedNotice
        notice={SystemNotice.fromErrorOrSuccess({
          error: msgErro,
          success: msgSucesso,
          errorOptions: {
            title: "Operação bloqueada nas regras do certame",
          },
          successOptions: {
            title: "Atualização registrada no certame",
            secondaryAction: codigoRecemEditado
              ? {
                  label: `Abrir Histórico Antes / Depois (${codigoRecemEditado})`,
                  href: `/gestao/editais/${encodeURIComponent(codigoRecemEditado)}/historico`,
                }
              : undefined,
          },
        })}
        onDismiss={() => {
          TransientUrlParamsCleaner.removeParams(["criado", "editado"]);
          setMsgErro("");
          setMsgSucesso("");
        }}
      />

      {/* Resumo Rápido da Carteira de Editais */}
      <div className="kpi-grid" aria-label="Resumo dos editais cadastrados">
        <div className="kpi-card">
          <span className="kpi-value">{certames.length}</span>
          <span className="kpi-label">Total de Editais</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-value">{qtdRascunhos}</span>
          <span className="kpi-label">Aguardando Homologação</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-value">{qtdAtivos}</span>
          <span className="kpi-label">Publicados / Inscrições Abertas</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-value">{qtdOutros}</span>
          <span className="kpi-label">Em Avaliação / Homologados</span>
        </div>
      </div>

      {!ehGestor ? (
        <div className="card" style={{ borderLeft: "4px solid #0284c7" }} role="note">
          <strong>Segregação de Funções:</strong> Você está autenticado como{" "}
          <code>{actorId}</code> ({roles.join(", ")}). Confira o PDF oficial e o{" "}
          <strong>Histórico</strong> de alterações antes de homologar a publicação.
        </div>
      ) : null}

      {/* Visualizador Inline do PDF Oficial do Certame Selecionado */}
      {pdfPreviewSha ? (
        <div className="card" style={{ border: "2px solid var(--primary)" }}>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.75rem",
              marginBottom: "0.65rem",
            }}
          >
            <div>
              <h2 style={{ margin: 0, fontSize: "1.15rem" }}>
                Visualizando PDF Oficial: {pdfPreviewLabel}
              </h2>
              <div className="form-hint">
                Integridade SHA-256: <code>{pdfPreviewSha}</code>
              </div>
            </div>
            <button
              type="button"
              className="btn-outline-brand"
              onClick={() => setPdfPreviewSha("")}
            >
              Fechar Visualizador PDF
            </button>
          </div>
          <iframe
            title={`Visualizador do PDF ${pdfPreviewLabel}`}
            src={`/api/gestao/editais/pdf/${encodeURIComponent(pdfPreviewSha)}`}
            style={{
              width: "100%",
              height: "680px",
              border: "1px solid var(--border-subtle, #cbd5e1)",
              borderRadius: "8px",
            }}
          />
        </div>
      ) : null}

      {/* Tabela Principal de Controle dos Editais Administrados */}
      <div className="card">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            marginBottom: "1rem",
          }}
        >
          <h2 style={{ margin: 0 }}>Relação de Editais Administrados</h2>

          <div className="tab-bar" style={{ marginBottom: 0, paddingBottom: 0, borderBottom: 0 }}>
            <button
              type="button"
              onClick={() => setFiltro("TODOS")}
              className={filtro === "TODOS" ? "tab-btn tab-btn-active" : "tab-btn"}
            >
              Todos ({certames.length})
            </button>
            <button
              type="button"
              onClick={() => setFiltro("RASCUNHO")}
              className={filtro === "RASCUNHO" ? "tab-btn tab-btn-active" : "tab-btn"}
            >
              Rascunhos ({qtdRascunhos})
            </button>
            <button
              type="button"
              onClick={() => setFiltro("ATIVOS")}
              className={filtro === "ATIVOS" ? "tab-btn tab-btn-active" : "tab-btn"}
            >
              Publicados / Abertos ({qtdAtivos})
            </button>
          </div>
        </div>

        {certamesFiltrados.length === 0 ? (
          <div style={{ padding: "1rem 0" }}>
            <p className="form-hint" style={{ marginBottom: "0.85rem" }}>
              Nenhum edital encontrado para o filtro selecionado.
            </p>
            {ehGestor ? (
              <Link href="/gestao/editais/novo" className="btn-solid-brand">
                + Cadastrar Novo Edital a partir do PDF
              </Link>
            ) : null}
          </div>
        ) : (
          <ResponsiveTable ariaLabel="Tabela de editais administrados pelo sistema">
          <table className="data-table data-table-stacked">
            <caption>Lista oficial de editais, status normativo e histórico auditável</caption>
            <thead>
              <tr>
                <th scope="col">Código / Edital</th>
                <th scope="col">Órgão Contratante</th>
                <th scope="col">Cargos &amp; Regras</th>
                <th scope="col">Status &amp; Janela</th>
                <th scope="col">Ações &amp; Auditoria</th>
              </tr>
            </thead>
            <tbody>
              {certamesFiltrados.map((c) => {
                const somaVagas = c.cargos.reduce((s, cg) => s + cg.vagas_imediatas, 0);
                const sendoVisualizado =
                  pdfPreviewSha === c.edital_pdf_sha256 && pdfPreviewSha !== "";
                const editavel = !["ENCERRADO", "ANULADO"].includes(c.status);

                return (
                  <tr
                    key={c.id}
                    style={
                      codigoDestaque && c.codigo === codigoDestaque
                        ? { background: "#f0fdf4" }
                        : undefined
                    }
                  >
                    <td data-label="Código / Edital">
                      <strong>{c.codigo}</strong>{" "}
                      <span className="form-hint">
                        (Edital nº {c.numero_edital} • v{c.versao_vigente})
                      </span>
                      <div style={{ fontSize: "0.9rem", marginTop: "0.15rem" }}>{c.titulo}</div>
                      <div className="form-hint">
                        Criador: <code>{c.elaborado_por_id}</code>
                        {c.ultimo_editor_id ? (
                          <>
                            {" "}
                            • Últ. edição: <code>{c.ultimo_editor_id}</code>
                          </>
                        ) : null}
                        {c.homologado_por_id ? (
                          <>
                            {" "}
                            • Homologador: <code>{c.homologado_por_id}</code>
                          </>
                        ) : null}
                      </div>
                    </td>
                    <td data-label="Órgão Contratante">
                      <strong>{c.orgao_sigla}</strong>
                      <div className="form-hint">{c.orgao_nome}</div>
                    </td>
                    <td data-label="Cargos & Regras">
                      <strong>{c.cargos.length} cargo(s)</strong> ({somaVagas} vagas + CR)
                      <div className="form-hint">
                        Pagamento: <code>{c.metodos_pagamento_aceitos.join(", ")}</code>
                        {c.exige_titulos_na_inscricao ? " • Títulos na inscrição" : ""}
                      </div>
                    </td>
                    <td data-label="Status & Janela">
                      <span className={c.status === "RASCUNHO" ? "badge-warn" : "badge-status"}>
                        {c.status}
                      </span>
                      <div className="form-hint" style={{ marginTop: "0.25rem" }}>
                        {c.inscricao_aberta_agora
                          ? "Inscrições abertas agora"
                          : "Janela agendada / encerrada"}
                      </div>
                    </td>
                    <td data-label="Ações & Auditoria">
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                        {ehGestor && editavel ? (
                          <Link
                            href={`/gestao/editais/${encodeURIComponent(c.codigo)}/editar`}
                            className="btn-solid-brand"
                          >
                            Editar
                          </Link>
                        ) : null}

                        <Link
                          href={`/gestao/editais/${encodeURIComponent(c.codigo)}/historico`}
                          className="btn-outline-brand"
                        >
                          Histórico ({c.total_revisoes || 1})
                        </Link>

                        {c.edital_pdf_sha256 ? (
                          <button
                            type="button"
                            className="btn-outline-brand"
                            onClick={() => {
                              if (sendoVisualizado) {
                                setPdfPreviewSha("");
                              } else {
                                setPdfPreviewSha(c.edital_pdf_sha256);
                                setPdfPreviewLabel(`${c.codigo} — Edital nº ${c.numero_edital}`);
                              }
                            }}
                          >
                            {sendoVisualizado ? "Ocultar PDF" : "Ver PDF"}
                          </button>
                        ) : null}

                        {c.status === "RASCUNHO" && ehHomologador ? (
                          <AsyncActionButton
                            type="button"
                            anyBusy={isBusy}
                            loading={isActionBusy(`transicionar-${c.codigo}-PUBLICADO`)}
                            loadingLabel="Homologando..."
                            onClick={() => transicionar(c.codigo, "PUBLICADO")}
                            className="btn-solid-brand"
                          >
                            Homologar Publicação
                          </AsyncActionButton>
                        ) : null}

                        {c.status === "PUBLICADO" && (ehHomologador || ehGestor) ? (
                          <AsyncActionButton
                            type="button"
                            anyBusy={isBusy}
                            loading={isActionBusy(`transicionar-${c.codigo}-INSCRICOES_ABERTAS`)}
                            loadingLabel="Abrindo inscrições..."
                            onClick={() => transicionar(c.codigo, "INSCRICOES_ABERTAS")}
                            className="btn-solid-brand"
                          >
                            Abrir Inscrições
                          </AsyncActionButton>
                        ) : null}

                        {c.status === "INSCRICOES_ABERTAS" &&
                        !c.inscricao_aberta_agora &&
                        (ehHomologador || ehGestor) ? (
                          <AsyncActionButton
                            type="button"
                            anyBusy={isBusy}
                            loading={isActionBusy(`antecipar-${c.codigo}`)}
                            loadingLabel="Liberando janela..."
                            onClick={() => anteciparJanelaInscricao(c.codigo)}
                            className="btn-outline-brand"
                          >
                            Liberar Janela Agora
                          </AsyncActionButton>
                        ) : null}

                        {c.status !== "RASCUNHO" ? (
                          <Link
                            href={`/editais/${encodeURIComponent(c.slug)}`}
                            target="_blank"
                            className="btn-outline-brand"
                          >
                            SSR Público
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </ResponsiveTable>
        )}
      </div>
    </div>
  );
}
