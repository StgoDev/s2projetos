"use client";

import Link from "next/link";
import { useState } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import EditalVisibilityConfirmModal, {
  type EditalVisibilityTarget,
} from "@/components/EditalVisibilityConfirmModal";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import ResponsiveTable from "@/components/ResponsiveTable";
import SuspendedNotice from "@/components/SuspendedNotice";
import {
  SystemNotice,
  type SystemNoticeAction,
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
  visivel_externamente?: boolean;
  ocultado_motivo?: string;
  ocultado_em?: string;
  ocultado_por_id?: string;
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

type FiltroStatus = "TODOS" | "RASCUNHO" | "NO_AR" | "FORA_DO_AR";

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
  const podeGerirVisibilidade = ehGestor || ehHomologador;

  const [filtro, setFiltro] = useState<FiltroStatus>("TODOS");
  const [msgSucesso, setMsgSucesso] = useState(
    codigoRecemCriado
      ? `Rascunho ${codigoRecemCriado} salvo com sucesso! Use o botão 'SSR Público' para conferir como a página ficará antes da homologação e liberação externa.`
      : codigoRecemEditado
        ? `Edição do certame ${codigoRecemEditado} gravada com sucesso e registrada no Histórico Antes/Depois com assinatura HMAC-SHA256.`
        : ""
  );
  const [acaoSecundariaSucesso, setAcaoSecundariaSucesso] = useState<
    SystemNoticeAction | undefined
  >(
    codigoRecemEditado
      ? {
          label: `Abrir Histórico Antes / Depois (${codigoRecemEditado})`,
          href: `/gestao/editais/${encodeURIComponent(codigoRecemEditado)}/historico`,
        }
      : undefined
  );
  const [msgErro, setMsgErro] = useState("");
  const [ajudaNotice, setAjudaNotice] = useState<SystemNotice | null>(null);
  const [visibilidadeModalAlvo, setVisibilidadeModalAlvo] =
    useState<EditalVisibilityTarget | null>(null);

  const [pdfPreviewSha, setPdfPreviewSha] = useState("");
  const [pdfPreviewLabel, setPdfPreviewLabel] = useState("");

  const qtdRascunhos = certames.filter((c) => c.status === "RASCUNHO").length;
  const qtdNoAr = certames.filter(
    (c) => c.status !== "RASCUNHO" && c.visivel_externamente !== false
  ).length;
  const qtdForaDoAr = certames.filter(
    (c) => c.status !== "RASCUNHO" && c.visivel_externamente === false
  ).length;

  const certamesFiltrados = certames.filter((c) => {
    if (filtro === "RASCUNHO") return c.status === "RASCUNHO";
    if (filtro === "NO_AR") {
      return c.status !== "RASCUNHO" && c.visivel_externamente !== false;
    }
    if (filtro === "FORA_DO_AR") {
      return c.status !== "RASCUNHO" && c.visivel_externamente === false;
    }
    return true;
  });

  function abrirAjudaVisibilidade() {
    setAjudaNotice(
      SystemNotice.help(
        "Nesta tela você controla tanto o status normativo quanto a presença imediata de cada edital no portal externo.",
        {
          title: "Como conferir no SSR Público, Liberar ou Tornar Indisponível um Edital",
          guidance:
            "1) Pré-visualização antes de liberar: clique em 'SSR Público' em qualquer edital (mesmo em Rascunho ou Indisponível) para ver exatamente como a página ficará para o candidato, sem expô-la ao público externo. 2) Liberar Edital: após conferir, clique em '✓ Liberar Edital' (na tabela ou dentro da prévia SSR) para disponibilizá-lo na vitrine externa. 3) Contingência: se precisar suspender a exibição externa imediatamente, clique em 'Tornar indisponível', informe o motivo e confirme — o acesso externo é bloqueado no mesmo segundo, preservando todos os dados internos.",
        }
      )
    );
  }

  async function transicionar(certameAlvo: CertameItem, novoStatus: string) {
    setMsgErro("");
    setMsgSucesso("");
    setAcaoSecundariaSucesso(undefined);
    setAjudaNotice(null);

    const cod = certameAlvo.codigo;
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

          const continuaOculto = data.visivel_externamente === false;
          if (continuaOculto) {
            setMsgSucesso(
              `Certame ${cod} atualizado para ${data.status}! Ele permanece indisponível ao público externo para conferência — abra o 'SSR Público' e clique em '✓ Liberar Edital' para disponibilizá-lo no portal.`
            );
            setAcaoSecundariaSucesso({
              label: "Abrir Prévia SSR Público ↗",
              href: `/editais/${encodeURIComponent(certameAlvo.slug)}?preview=1`,
              externalNewTab: true,
              primaryStyle: true,
            });
          } else {
            setMsgSucesso(
              `Certame ${cod} atualizado para ${data.status} e portal público revalidado.`
            );
          }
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
    setAcaoSecundariaSucesso(undefined);
    setAjudaNotice(null);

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

  async function executarAlteracaoVisibilidade(params: {
    target: EditalVisibilityTarget;
    motivo: string;
  }) {
    setVisibilidadeModalAlvo(null);
    setMsgErro("");
    setMsgSucesso("");
    setAcaoSecundariaSucesso(undefined);
    setAjudaNotice(null);

    const { target, motivo } = params;
    const actionKey = `visib-${target.codigo}-${target.visivelAlvo ? "on" : "off"}`;
    const label = target.visivelAlvo
      ? `Disponibilizando edital ${target.codigo} para visualização externa no portal...`
      : `Tornando edital ${target.codigo} indisponível para visualização externa...`;

    await runAction(
      actionKey,
      label,
      async () => {
        try {
          const resp = await fetch(
            `/api/gestao/editais/${encodeURIComponent(target.codigo)}/visibilidade`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                visivel_externamente: target.visivelAlvo,
                motivo,
                homologar_se_rascunho: Boolean(target.homologarSeRascunho),
              }),
            }
          );
          const data = await resp.json();
          if (!resp.ok) {
            setMsgErro(data?.detail || "Não foi possível alterar a visibilidade externa do edital.");
            return false;
          }

          if (target.visivelAlvo) {
            setMsgSucesso(
              `Edital ${target.codigo} LIBERADO com sucesso! A página pública, o download do PDF e o portal do candidato já estão disponíveis.`
            );
            setAcaoSecundariaSucesso({
              label: "Abrir Página Pública ↗",
              href: `/editais/${encodeURIComponent(target.slug)}`,
              externalNewTab: true,
            });
          } else {
            setMsgSucesso(
              `Edital ${target.codigo} tornado INDISPONÍVEL para visualização externa com sucesso. Ele não aparece mais nas listagens públicas nem recebe novas inscrições, permanecendo acessível na Gestão Interna e na prévia 'SSR Público'.`
            );
          }
          return true;
        } catch {
          setMsgErro("Falha de conexão ao atualizar a visibilidade externa do edital.");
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

      <EditalVisibilityConfirmModal
        target={visibilidadeModalAlvo}
        onCancel={() => setVisibilidadeModalAlvo(null)}
        onConfirm={executarAlteracaoVisibilidade}
      />

      <SuspendedNotice
        notice={
          SystemNotice.fromErrorOrSuccess({
            error: msgErro,
            success: msgSucesso,
            errorOptions: {
              title: "Operação bloqueada nas regras do certame",
            },
            successOptions: {
              title: "Atualização registrada no certame",
              secondaryAction: acaoSecundariaSucesso,
            },
          }) || ajudaNotice
        }
        onDismiss={() => {
          TransientUrlParamsCleaner.removeParams(["criado", "editado"]);
          setMsgErro("");
          setMsgSucesso("");
          setAcaoSecundariaSucesso(undefined);
          setAjudaNotice(null);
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
          <span className="kpi-label">Em Rascunho (Internos)</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-value" style={{ color: "#14532d" }}>
            {qtdNoAr}
          </span>
          <span className="kpi-label">Disponíveis no Portal</span>
        </div>
        <div className="kpi-card">
          <span
            className="kpi-value"
            style={qtdForaDoAr > 0 ? { color: "#7f1d1d" } : undefined}
          >
            {qtdForaDoAr}
          </span>
          <span className="kpi-label">Indisponíveis (Contingência)</span>
        </div>
      </div>

      {!ehGestor ? (
        <div className="card" style={{ borderLeft: "4px solid #0284c7" }} role="note">
          <strong>Segregação de Funções:</strong> Você está autenticado como{" "}
          <code>{actorId}</code> ({roles.join(", ")}). Utilize o botão{" "}
          <strong>SSR Público</strong> para pré-visualizar o edital antes de homologar e liberar no
          portal.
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
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.65rem" }}>
            <h2 style={{ margin: 0 }}>Relação de Editais Administrados</h2>
            <button
              type="button"
              className="btn-help-inline"
              onClick={abrirAjudaVisibilidade}
            >
              <span className="btn-help-badge" aria-hidden="true">
                ?
              </span>
              <span>Prévia SSR, Liberar e Contingência</span>
            </button>
          </div>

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
              onClick={() => setFiltro("NO_AR")}
              className={filtro === "NO_AR" ? "tab-btn tab-btn-active" : "tab-btn"}
            >
              Disponíveis ({qtdNoAr})
            </button>
            <button
              type="button"
              onClick={() => setFiltro("FORA_DO_AR")}
              className={filtro === "FORA_DO_AR" ? "tab-btn tab-btn-active" : "tab-btn"}
            >
              Indisponíveis ({qtdForaDoAr})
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
              <caption>
                Lista oficial de editais, visibilidade externa, prévia SSR e histórico auditável
              </caption>
              <thead>
                <tr>
                  <th scope="col">Código / Edital</th>
                  <th scope="col">Órgão Contratante</th>
                  <th scope="col">Cargos &amp; Regras</th>
                  <th scope="col">Status &amp; Exibição Externa</th>
                  <th scope="col">Ações &amp; Auditoria</th>
                </tr>
              </thead>
              <tbody>
                {certamesFiltrados.map((c) => {
                  const somaVagas = c.cargos.reduce((s, cg) => s + cg.vagas_imediatas, 0);
                  const sendoVisualizado =
                    pdfPreviewSha === c.edital_pdf_sha256 && pdfPreviewSha !== "";
                  const editavel = !["ENCERRADO", "ANULADO"].includes(c.status);
                  const ehRascunho = c.status === "RASCUNHO";
                  const visivelNoPortal = !ehRascunho && c.visivel_externamente !== false;
                  const ocultoContingenciaOuPrevia =
                    !ehRascunho && c.visivel_externamente === false;

                  return (
                    <tr
                      key={c.id}
                      style={
                        ocultoContingenciaOuPrevia
                          ? { background: "#fff5f5" }
                          : codigoDestaque && c.codigo === codigoDestaque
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

                      <td data-label="Status & Exibição Externa">
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
                          <span className={ehRascunho ? "badge-warn" : "badge-status"}>
                            {c.status}
                          </span>
                          {ehRascunho ? (
                            <span className="badge-warn">Apenas Interno</span>
                          ) : visivelNoPortal ? (
                            <span
                              style={{
                                display: "inline-block",
                                background: "#14532d",
                                color: "#ffffff",
                                padding: "0.2rem 0.65rem",
                                borderRadius: "999px",
                                fontSize: "0.78rem",
                                fontWeight: 800,
                              }}
                            >
                              ● Disponível no Portal
                            </span>
                          ) : (
                            <span
                              style={{
                                display: "inline-block",
                                background: "#7f1d1d",
                                color: "#ffffff",
                                padding: "0.2rem 0.65rem",
                                borderRadius: "999px",
                                fontSize: "0.78rem",
                                fontWeight: 800,
                              }}
                            >
                              ⊘ Indisponível
                            </span>
                          )}
                        </div>

                        <div className="form-hint" style={{ marginTop: "0.25rem" }}>
                          {ocultoContingenciaOuPrevia ? (
                            <span style={{ color: "#7f1d1d", fontWeight: 600 }}>
                              {c.ocultado_motivo || "Aguardando liberação externa"}
                            </span>
                          ) : c.inscricao_aberta_agora ? (
                            "Inscrições abertas agora"
                          ) : (
                            "Janela agendada / encerrada"
                          )}
                        </div>
                      </td>

                      <td data-label="Ações & Auditoria">
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                          {/* Pré-visualização SSR Público sempre presente (antes e depois de liberar) */}
                          <Link
                            href={`/editais/${encodeURIComponent(c.slug)}?preview=1`}
                            target="_blank"
                            className="btn-outline-brand"
                            title="Visualizar exatamente como a página pública do edital aparece para o candidato"
                          >
                            SSR Público
                          </Link>

                          {/* Controle direto de Liberação Externa ou Retirada por Contingência */}
                          {ocultoContingenciaOuPrevia &&
                          podeGerirVisibilidade &&
                          c.status !== "ANULADO" ? (
                            <AsyncActionButton
                              type="button"
                              anyBusy={isBusy}
                              loading={isActionBusy(`visib-${c.codigo}-on`)}
                              loadingLabel="Liberando..."
                              className="btn-solid-brand"
                              style={{
                                background: "#14532d",
                                borderColor: "#14532d",
                                cursor: "pointer",
                              }}
                              onClick={() =>
                                setVisibilidadeModalAlvo({
                                  codigo: c.codigo,
                                  slug: c.slug,
                                  titulo: c.titulo,
                                  orgaoSigla: c.orgao_sigla,
                                  numeroEdital: c.numero_edital,
                                  statusAtual: c.status,
                                  visivelAlvo: true,
                                })
                              }
                            >
                              ✓ Liberar Edital
                            </AsyncActionButton>
                          ) : null}

                          {visivelNoPortal && podeGerirVisibilidade ? (
                            <AsyncActionButton
                              type="button"
                              anyBusy={isBusy}
                              loading={isActionBusy(`visib-${c.codigo}-off`)}
                              loadingLabel="Tornando indisponível..."
                              className="btn-danger-outline"
                              onClick={() =>
                                setVisibilidadeModalAlvo({
                                  codigo: c.codigo,
                                  slug: c.slug,
                                  titulo: c.titulo,
                                  orgaoSigla: c.orgao_sigla,
                                  numeroEdital: c.numero_edital,
                                  statusAtual: c.status,
                                  visivelAlvo: false,
                                })
                              }
                            >
                              Tornar indisponível
                            </AsyncActionButton>
                          ) : null}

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

                          {ehRascunho && ehHomologador ? (
                            <AsyncActionButton
                              type="button"
                              anyBusy={isBusy}
                              loading={isActionBusy(`transicionar-${c.codigo}-PUBLICADO`)}
                              loadingLabel="Homologando..."
                              onClick={() => transicionar(c, "PUBLICADO")}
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
                              onClick={() => transicionar(c, "INSCRICOES_ABERTAS")}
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
