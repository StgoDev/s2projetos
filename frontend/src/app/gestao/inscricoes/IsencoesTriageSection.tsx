"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ClearableInput from "@/components/ClearableInput";
import IsencaoDecisionModal, {
  type IsencaoDecisionModalRequest,
} from "@/components/IsencaoDecisionModal";
import ResponsiveTable from "@/components/ResponsiveTable";
import { AuditPaginationRangeCalculator } from "@/domain/auditoria/AuditTrailTypes";
import {
  buildIsencoesQueryString,
  PARECER_DEFERIMENTO_PADRAO,
  type CertameOption,
  type IsencaoQueryCriteria,
  type IsencaoTriageItem,
  type IsencoesPaginatedResponse,
} from "@/domain/inscricoes/InscricoesManagementTypes";
import { SystemNotice, SystemNoticeBus } from "@/domain/ui/SystemNotice";
import type { RunActionFn } from "@/hooks/useAsyncAction";

interface IsencoesTriageSectionProps {
  initialData: IsencoesPaginatedResponse;
  certamesDisponiveis: CertameOption[];
  canJudge: boolean;
  isBusy: boolean;
  isActionBusy: (key: string) => boolean;
  runAction: RunActionFn;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
  onPendingCountChange?: (pendentes: number) => void;
}

export default function IsencoesTriageSection({
  initialData,
  certamesDisponiveis,
  canJudge,
  isBusy,
  isActionBusy,
  runAction,
  onSuccess,
  onError,
  onPendingCountChange,
}: IsencoesTriageSectionProps) {
  const [pageData, setPageData] = useState<IsencoesPaginatedResponse>(initialData);
  const [criteria, setCriteria] = useState<IsencaoQueryCriteria>({
    page: initialData.page || 1,
    pageSize: initialData.page_size || 25,
    status: initialData.status_filtro_aplicado || "PENDENTE",
    q: "",
    certameCodigo: "",
    ordenacao: "fila_fifo",
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [modalRequest, setModalRequest] = useState<IsencaoDecisionModalRequest | null>(null);

  useEffect(() => {
    if (criteria.page === 1 && !criteria.q.trim() && !criteria.certameCodigo) {
      setPageData(initialData);
    }
  }, [initialData, criteria.page, criteria.q, criteria.certameCodigo]);

  async function fetchIsencoes(
    next: IsencaoQueryCriteria,
    actionKey: string,
    progressLabel: string
  ) {
    await runAction(actionKey, progressLabel, async () => {
      try {
        const qs = buildIsencoesQueryString(next);
        const resp = await fetch(`/api/gestao/proxy/inscricoes/isencoes?${qs}`, {
          cache: "no-store",
        });
        const data = await resp.json();
        if (!resp.ok) {
          onError(data?.detail || "Não foi possível consultar a fila de isenções.");
          return false;
        }
        const typed = data as IsencoesPaginatedResponse;
        setPageData(typed);
        setCriteria({
          ...next,
          page: typed.page,
          pageSize: typed.page_size,
          status: typed.status_filtro_aplicado,
        });
        setSelectedIds([]);
        onPendingCountChange?.(typed.contadores.pendentes);
        return true;
      } catch {
        onError("Erro de conexão ao consultar solicitações de isenção.");
        return false;
      }
    });
  }

  async function handleTrocarAbaStatus(novoStatus: string) {
    const next: IsencaoQueryCriteria = {
      ...criteria,
      status: novoStatus,
      page: 1,
    };
    await fetchIsencoes(
      next,
      `isencao-tab-${novoStatus}`,
      `Carregando solicitações de isenção (${novoStatus})`
    );
  }

  async function handleSubmitBusca(e: FormEvent) {
    e.preventDefault();
    await fetchIsencoes(
      { ...criteria, page: 1 },
      "isencao-filtrar",
      "Pesquisando solicitações de isenção na fila"
    );
  }

  async function handleIrParaPagina(targetPage: number) {
    if (targetPage < 1 || targetPage > pageData.total_pages || targetPage === pageData.page) {
      return;
    }
    await fetchIsencoes(
      { ...criteria, page: targetPage },
      `isencao-page-${targetPage}`,
      `Carregando página ${targetPage} de ${pageData.total_pages} da triagem de isenções`
    );
  }

  async function handleDeferirIndividualRapido(item: IsencaoTriageItem) {
    await runAction(
      `isencao-fast-def-${item.id}`,
      `Deferindo solicitação de isenção #${item.numero_ordem}º (${item.protocolo})`,
      async () => {
        try {
          const resp = await fetch(
            `/api/gestao/proxy/inscricoes/isencoes/${encodeURIComponent(item.id)}/decidir`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                deferido: true,
                parecer: PARECER_DEFERIMENTO_PADRAO,
              }),
            }
          );
          const data = await resp.json();
          if (!resp.ok) {
            onError(data?.detail || "Falha ao deferir solicitação de isenção.");
            return false;
          }

          await reloadCurrentQueueSilently();
          onSuccess(
            `Isenção #${item.numero_ordem}º (${item.protocolo} — ${item.candidato_nome}) DEFERIDA com sucesso. A inscrição passou para CONFIRMADA.`
          );
          return true;
        } catch {
          onError("Erro de conexão ao deferir solicitação de isenção.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function reloadCurrentQueueSilently() {
    const qs = buildIsencoesQueryString(criteria);
    const listResp = await fetch(`/api/gestao/proxy/inscricoes/isencoes?${qs}`, {
      cache: "no-store",
    });
    if (listResp.ok) {
      const updated = (await listResp.json()) as IsencoesPaginatedResponse;
      setPageData(updated);
      setCriteria((prev) => ({ ...prev, page: updated.page }));
      setSelectedIds([]);
      onPendingCountChange?.(updated.contadores.pendentes);
    }
  }

  async function handleConfirmModalDecision(req: IsencaoDecisionModalRequest, parecer: string) {
    const isBatch = req.items.length > 1;
    await runAction(
      "isencao-modal-confirm",
      isBatch
        ? `Processando ${req.deferido ? "deferimento" : "indeferimento"} em lote de ${req.items.length} solicitações de isenção`
        : `Registrando ${req.deferido ? "deferimento" : "indeferimento"} fundamentado de isenção (${req.items[0].protocolo})`,
      async () => {
        try {
          if (isBatch) {
            const resp = await fetch("/api/gestao/proxy/inscricoes/isencoes/decidir-lote", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                isencao_ids: req.items.map((i) => i.id),
                deferido: req.deferido,
                parecer,
              }),
            });
            const data = await resp.json();
            if (!resp.ok) {
              onError(data?.detail || "Falha ao processar decisão em lote.");
              return false;
            }
            setModalRequest(null);
            await reloadCurrentQueueSilently();
            onSuccess(
              `Triagem em lote concluída: ${data.processadas} solicitação(ões) atualizadas para ${data.status} com auditoria individual registrada.`
            );
            return true;
          }

          const single = req.items[0];
          const resp = await fetch(
            `/api/gestao/proxy/inscricoes/isencoes/${encodeURIComponent(single.id)}/decidir`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                deferido: req.deferido,
                parecer,
              }),
            }
          );
          const data = await resp.json();
          if (!resp.ok) {
            onError(data?.detail || "Falha ao registrar decisão de isenção.");
            return false;
          }
          setModalRequest(null);
          await reloadCurrentQueueSilently();
          onSuccess(
            `Solicitação #${single.numero_ordem}º (${single.protocolo}) atualizada para ${data.status}.`
          );
          return true;
        } catch {
          onError("Erro de conexão ao salvar decisão de isenção.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  function abrirAjudaIsencoes() {
    SystemNoticeBus.publish(
      SystemNotice.help(
        "Esta estação foi desenhada para triagem rápida e segura de grandes volumes de pedidos de isenção de taxa dentro do cronograma do edital.",
        {
          title: "Como operar a Triagem de Isenções em Alta Demanda",
          guidance:
            "1) Na coluna 'Comprovante', clique em 'Ver Comprovante ↗' para conferir o anexo enviado pelo candidato no cofre privado. 2) Use 'Deferir' para aprovação imediata ou 'Indeferir' para escolher um modelo de fundamentação legal (obrigatório para eventual fase recursal). 3) Para julgar dezenas de pedidos já conferidos de uma vez, marque as caixas à esquerda e utilize 'Deferir Selecionadas' ou 'Indeferir Selecionadas'.",
        }
      )
    );
  }

  const pendentesNaPagina = pageData.items.filter((i) => i.status === "PENDENTE");
  const todasPendentesSelecionadas =
    pendentesNaPagina.length > 0 &&
    pendentesNaPagina.every((i) => selectedIds.includes(i.id));

  function toggleSelectAllPage() {
    if (todasPendentesSelecionadas) {
      setSelectedIds([]);
    } else {
      setSelectedIds(pendentesNaPagina.map((i) => i.id));
    }
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  const itensSelecionadosObj = pendentesNaPagina.filter((i) => selectedIds.includes(i.id));

  const { startItem, endItem } = AuditPaginationRangeCalculator.describeItemWindow(
    pageData.page,
    pageData.page_size,
    pageData.total_items
  );
  const pageTokens = AuditPaginationRangeCalculator.buildVisiblePageTokens(
    pageData.page,
    pageData.total_pages
  );

  const tabs: Array<{ code: string; label: string; count: number }> = [
    { code: "PENDENTE", label: "Pendentes de Análise", count: pageData.contadores.pendentes },
    { code: "DEFERIDO", label: "Deferidas", count: pageData.contadores.deferidas },
    { code: "INDEFERIDO", label: "Indeferidas", count: pageData.contadores.indeferidas },
    { code: "TODAS", label: "Todas", count: pageData.contadores.todas },
  ];

  return (
    <div className="card">
      <IsencaoDecisionModal
        request={modalRequest}
        busy={isActionBusy("isencao-modal-confirm")}
        onCancel={() => setModalRequest(null)}
        onConfirm={(req, parecer) => {
          void handleConfirmModalDecision(req, parecer);
        }}
      />

      <div className="edital-card-header" style={{ marginBottom: "0.85rem" }}>
        <div>
          <h2 style={{ margin: 0 }}>
            Triagem de Solicitações de Isenção de Taxa ({pageData.contadores.todas})
          </h2>
          <p className="form-hint" style={{ margin: "0.2rem 0 0" }}>
            Fila ordenada por chegada (<code>America/Sao_Paulo</code>), conferência direta do
            comprovante privado, parecer fundamentado e decisão em lote.
          </p>
        </div>
        <button
          type="button"
          className="btn-outline-brand"
          onClick={abrirAjudaIsencoes}
          aria-label="Ajuda sobre a triagem individual e em lote de solicitações de isenção"
        >
          Ajuda?
        </button>
      </div>

      {/* Abas Rápidas de Fila com Contadores */}
      <div
        role="tablist"
        aria-label="Filtro por situação das solicitações de isenção"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "0.45rem",
          marginBottom: "1rem",
        }}
      >
        {tabs.map((tb) => {
          const active = criteria.status === tb.code;
          return (
            <AsyncActionButton
              key={tb.code}
              type="button"
              role="tab"
              aria-selected={active}
              className={active ? "btn-solid-brand" : "btn-outline-brand"}
              style={{ fontSize: "0.84rem", padding: "0.42rem 0.85rem" }}
              anyBusy={isBusy}
              loading={isActionBusy(`isencao-tab-${tb.code}`)}
              loadingLabel={`${tb.label}...`}
              onClick={() => {
                void handleTrocarAbaStatus(tb.code);
              }}
            >
              {tb.label} ({tb.count})
            </AsyncActionButton>
          );
        })}
      </div>

      {/* Barra de Busca e Filtros da Triagem */}
      <form
        onSubmit={handleSubmitBusca}
        aria-label="Busca e filtros de solicitações de isenção"
        style={{
          border: "1px solid var(--border-subtle)",
          backgroundColor: "var(--bg)",
          borderRadius: "var(--radius-md)",
          padding: "0.9rem",
          marginBottom: "1rem",
        }}
      >
        <div className="form-grid-12">
          <div className="form-field col-5">
            <label htmlFor="iso-q" className="form-label">
              Buscar Candidato, CPF Mascarado, Protocolo ou Hipótese Legal
            </label>
            <ClearableInput
              id="iso-q"
              type="text"
              placeholder="Ex.: CadÚnico, Doador, nome do candidato, INSC-..."
              value={criteria.q}
              disabled={isBusy}
              clearLabel="Limpar busca de isenções"
              onValueChange={(val) => setCriteria((prev) => ({ ...prev, q: val }))}
              onClear={() => {
                const cleared = { ...criteria, q: "", page: 1 };
                setCriteria(cleared);
                void fetchIsencoes(
                  cleared,
                  "isencao-clear-q",
                  "Atualizando fila de isenções após limpar busca"
                );
              }}
            />
          </div>

          <div className="form-field col-3">
            <label htmlFor="iso-certame" className="form-label">
              Edital / Certame
            </label>
            <select
              id="iso-certame"
              className="form-select"
              value={criteria.certameCodigo}
              disabled={isBusy}
              onChange={(e) =>
                setCriteria((prev) => ({ ...prev, certameCodigo: e.target.value }))
              }
            >
              <option value="">Todos os Certames</option>
              {certamesDisponiveis.map((c) => (
                <option key={c.codigo} value={c.codigo}>
                  {c.codigo} — {c.titulo}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field col-2">
            <label htmlFor="iso-ordem" className="form-label">
              Ordem da Fila
            </label>
            <select
              id="iso-ordem"
              className="form-select"
              value={criteria.ordenacao}
              disabled={isBusy}
              onChange={(e) =>
                setCriteria((prev) => ({
                  ...prev,
                  ordenacao: e.target.value as "fila_fifo" | "recentes",
                }))
              }
            >
              <option value="fila_fifo">Chegada (1º → Nº)</option>
              <option value="recentes">Mais recentes</option>
            </select>
          </div>

          <div className="form-field col-2">
            <label htmlFor="iso-pagesize" className="form-label">
              Por página
            </label>
            <select
              id="iso-pagesize"
              className="form-select"
              value={criteria.pageSize}
              disabled={isBusy}
              onChange={(e) => {
                const sz = Number(e.target.value);
                const next = { ...criteria, page: 1, pageSize: sz };
                setCriteria(next);
                void fetchIsencoes(
                  next,
                  "isencao-pagesize",
                  `Ajustando triagem para ${sz} solicitações por página`
                );
              }}
            >
              <option value={15}>15</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>

        <div
          style={{
            marginTop: "0.7rem",
            display: "flex",
            justifyContent: "flex-end",
            gap: "0.5rem",
          }}
        >
          {criteria.q.trim() || criteria.certameCodigo ? (
            <AsyncActionButton
              type="button"
              className="btn-outline-brand"
              anyBusy={isBusy}
              loading={isActionBusy("isencao-limpar")}
              loadingLabel="Limpando..."
              onClick={() => {
                const reset: IsencaoQueryCriteria = {
                  ...criteria,
                  q: "",
                  certameCodigo: "",
                  page: 1,
                };
                setCriteria(reset);
                void fetchIsencoes(reset, "isencao-limpar", "Limpando filtros da fila de isenções");
              }}
            >
              Limpar Filtros
            </AsyncActionButton>
          ) : null}
          <AsyncActionButton
            type="submit"
            className="btn-solid-brand"
            anyBusy={isBusy}
            loading={isActionBusy("isencao-filtrar")}
            loadingLabel="Consultando..."
          >
            Consultar Fila
          </AsyncActionButton>
        </div>
      </form>

      {/* Barra de Ação em Lote quando existem Pendentes na Página */}
      {canJudge && pendentesNaPagina.length > 0 ? (
        <div
          style={{
            border: "1px solid var(--border)",
            backgroundColor: itensSelecionadosObj.length > 0 ? "#f0f9ff" : "var(--bg)",
            borderRadius: "10px",
            padding: "0.7rem 0.95rem",
            marginBottom: "0.85rem",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.65rem",
          }}
        >
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.5rem",
              fontWeight: 700,
              fontSize: "0.86rem",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={todasPendentesSelecionadas}
              disabled={isBusy}
              onChange={toggleSelectAllPage}
            />
            <span>
              Selecionar pendentes desta página ({itensSelecionadosObj.length} de{" "}
              {pendentesNaPagina.length} selecionada(s))
            </span>
          </label>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
            <button
              type="button"
              className="btn-solid-brand"
              disabled={isBusy || itensSelecionadosObj.length === 0}
              style={{ fontSize: "0.82rem", padding: "0.35rem 0.75rem" }}
              onClick={() =>
                setModalRequest({ items: itensSelecionadosObj, deferido: true })
              }
            >
              ✓ Deferir Selecionadas ({itensSelecionadosObj.length})
            </button>
            <button
              type="button"
              className="btn-danger-outline"
              disabled={isBusy || itensSelecionadosObj.length === 0}
              style={{ fontSize: "0.82rem", padding: "0.35rem 0.75rem" }}
              onClick={() =>
                setModalRequest({ items: itensSelecionadosObj, deferido: false })
              }
            >
              ✕ Indeferir Selecionadas ({itensSelecionadosObj.length})
            </button>
          </div>
        </div>
      ) : null}

      {/* Resumo da Janela Paginada */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          gap: "0.5rem",
          marginBottom: "0.65rem",
          fontSize: "0.85rem",
          color: "var(--muted)",
        }}
      >
        <span>
          {pageData.total_items > 0 ? (
            <>
              Exibindo <strong>{startItem}</strong> a <strong>{endItem}</strong> de{" "}
              <strong>{pageData.total_items}</strong> solicitação(ões) • Página{" "}
              <strong>{pageData.page}</strong> de <strong>{pageData.total_pages}</strong>
            </>
          ) : (
            "Nenhuma solicitação de isenção nesta visualização."
          )}
        </span>
        <span>Fuso oficial: Brasília (BRT)</span>
      </div>

      {/* Tabela Responsiva de Triagem */}
      <ResponsiveTable ariaLabel="Estação paginada de triagem de solicitações de isenção de taxa">
        <table className="data-table data-table-stacked">
          <caption>Pedidos de isenção com ordem cronológica, comprovante privado e decisão</caption>
          <thead>
            <tr>
              <th scope="col">Nº Ordem</th>
              <th scope="col">Data/Hora Pedido</th>
              <th scope="col">Protocolo / Cargo</th>
              <th scope="col">Candidato (LGPD)</th>
              <th scope="col">Hipótese Legal &amp; Comprovante</th>
              <th scope="col">Situação &amp; Decisão</th>
            </tr>
          </thead>
          <tbody>
            {pageData.items.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: "1.5rem" }}>
                  Nenhuma solicitação de isenção encontrada para o filtro selecionado.
                </td>
              </tr>
            ) : (
              pageData.items.map((iso) => {
                const ehPendente = iso.status === "PENDENTE";
                const checked = selectedIds.includes(iso.id);
                return (
                  <tr key={iso.id}>
                    <td data-label="Nº Ordem">
                      <div style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                        {canJudge && ehPendente ? (
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={isBusy}
                            aria-label={`Selecionar pedido de isenção ${iso.protocolo}`}
                            onChange={() => toggleSelectOne(iso.id)}
                          />
                        ) : null}
                        <span
                          style={{
                            fontWeight: 800,
                            fontSize: "0.85rem",
                            color: "var(--navy-900)",
                            backgroundColor: "var(--bg-alt)",
                            border: "1px solid var(--border)",
                            borderRadius: "8px",
                            padding: "0.16rem 0.5rem",
                          }}
                        >
                          #{iso.numero_ordem}º
                        </span>
                      </div>
                    </td>

                    <td data-label="Data/Hora Pedido">
                      <div style={{ fontWeight: 700, color: "var(--navy-900)" }}>
                        {iso.solicitado_data_brt || "—"}
                      </div>
                      <div style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                        <code>{iso.solicitado_hora_brt || "—"}</code> BRT
                      </div>
                    </td>

                    <td data-label="Protocolo / Cargo">
                      <code>{iso.protocolo}</code>
                      <div className="form-hint" style={{ margin: "0.15rem 0 0" }}>
                        {iso.certame_codigo} / <strong>{iso.cargo_codigo}</strong>
                      </div>
                    </td>

                    <td data-label="Candidato (LGPD)">
                      <strong>{iso.candidato_nome}</strong>
                      <div className="form-hint" style={{ margin: "0.12rem 0 0" }}>
                        CPF: <code>{iso.cpf_mascarado}</code>
                      </div>
                    </td>

                    <td data-label="Hipótese Legal & Comprovante">
                      <div style={{ fontWeight: 600, marginBottom: "0.3rem" }}>
                        {iso.hipotese_legal}
                      </div>
                      {iso.comprovante_doc_id ? (
                        <a
                          href={`/api/gestao/inscricoes/documentos/${encodeURIComponent(
                            iso.comprovante_doc_id
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-outline-brand"
                          style={{ fontSize: "0.76rem", padding: "0.22rem 0.55rem" }}
                        >
                          Ver Comprovante ({iso.comprovante_formato || "PDF"}) ↗
                        </a>
                      ) : (
                        <span
                          style={{
                            fontSize: "0.74rem",
                            fontWeight: 700,
                            padding: "0.14rem 0.5rem",
                            borderRadius: "999px",
                            backgroundColor: "#fef3c7",
                            color: "#92400e",
                          }}
                        >
                          Sem anexo enviado
                        </span>
                      )}
                    </td>

                    <td data-label="Situação & Decisão">
                      {canJudge && ehPendente ? (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                          <AsyncActionButton
                            type="button"
                            anyBusy={isBusy}
                            loading={isActionBusy(`isencao-fast-def-${iso.id}`)}
                            loadingLabel="Deferindo..."
                            onClick={() => {
                              void handleDeferirIndividualRapido(iso);
                            }}
                            className="btn-solid-brand"
                            style={{ fontSize: "0.8rem", padding: "0.32rem 0.65rem" }}
                          >
                            Deferir
                          </AsyncActionButton>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setModalRequest({ items: [iso], deferido: false })
                            }
                            className="btn-danger-outline"
                            style={{ fontSize: "0.8rem", padding: "0.32rem 0.65rem" }}
                          >
                            Indeferir
                          </button>
                        </div>
                      ) : (
                        <div>
                          <span
                            className={
                              iso.status === "DEFERIDO" ? "badge-status" : "badge-warn"
                            }
                          >
                            {iso.status}
                          </span>
                          {iso.parecer ? (
                            <div
                              style={{
                                fontSize: "0.76rem",
                                color: "var(--muted)",
                                marginTop: "0.25rem",
                                maxWidth: "260px",
                              }}
                            >
                              {iso.parecer}
                            </div>
                          ) : null}
                          {iso.analisado_em_brt ? (
                            <div style={{ fontSize: "0.72rem", color: "var(--muted)" }}>
                              {iso.analisado_por_id} • {iso.analisado_em_brt}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </ResponsiveTable>

      {/* Barra de Paginação Assíncrona da Triagem */}
      {pageData.total_pages > 1 ? (
        <nav
          aria-label="Paginação de solicitações de isenção"
          style={{
            marginTop: "1rem",
            paddingTop: "0.85rem",
            borderTop: "1px solid var(--border-subtle)",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
          }}
        >
          <span style={{ fontSize: "0.84rem", color: "var(--muted)" }}>
            Página <strong>{pageData.page}</strong> de{" "}
            <strong>{pageData.total_pages}</strong> ({pageData.total_items} solicitações)
          </span>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", alignItems: "center" }}>
            <AsyncActionButton
              type="button"
              className="btn-outline-brand"
              style={{ padding: "0.35rem 0.65rem", fontSize: "0.82rem" }}
              disabled={!pageData.has_previous}
              anyBusy={isBusy}
              loading={isActionBusy("isencao-page-1") && pageData.page !== 1}
              loadingLabel="«"
              onClick={() => {
                void handleIrParaPagina(1);
              }}
            >
              « Primeira
            </AsyncActionButton>

            <AsyncActionButton
              type="button"
              className="btn-outline-brand"
              style={{ padding: "0.35rem 0.65rem", fontSize: "0.82rem" }}
              disabled={!pageData.has_previous}
              anyBusy={isBusy}
              loading={isActionBusy(`isencao-page-${pageData.page - 1}`)}
              loadingLabel="Carregando..."
              onClick={() => {
                void handleIrParaPagina(pageData.page - 1);
              }}
            >
              ‹ Anterior
            </AsyncActionButton>

            {pageTokens.map((tk) =>
              typeof tk === "string" ? (
                <span
                  key={tk}
                  aria-hidden="true"
                  style={{ padding: "0.25rem 0.4rem", color: "var(--muted)" }}
                >
                  …
                </span>
              ) : (
                <AsyncActionButton
                  key={tk}
                  type="button"
                  className={tk === pageData.page ? "btn-solid-brand" : "btn-outline-brand"}
                  style={{ padding: "0.35rem 0.68rem", fontSize: "0.82rem", minWidth: "2.2rem" }}
                  aria-current={tk === pageData.page ? "page" : undefined}
                  disabled={tk === pageData.page}
                  anyBusy={isBusy}
                  loading={isActionBusy(`isencao-page-${tk}`)}
                  loadingLabel={`${tk}`}
                  onClick={() => {
                    void handleIrParaPagina(tk);
                  }}
                >
                  {tk}
                </AsyncActionButton>
              )
            )}

            <AsyncActionButton
              type="button"
              className="btn-outline-brand"
              style={{ padding: "0.35rem 0.65rem", fontSize: "0.82rem" }}
              disabled={!pageData.has_next}
              anyBusy={isBusy}
              loading={isActionBusy(`isencao-page-${pageData.page + 1}`)}
              loadingLabel="Carregando..."
              onClick={() => {
                void handleIrParaPagina(pageData.page + 1);
              }}
            >
              Próxima ›
            </AsyncActionButton>

            <AsyncActionButton
              type="button"
              className="btn-outline-brand"
              style={{ padding: "0.35rem 0.65rem", fontSize: "0.82rem" }}
              disabled={!pageData.has_next}
              anyBusy={isBusy}
              loading={
                isActionBusy(`isencao-page-${pageData.total_pages}`) &&
                pageData.page !== pageData.total_pages
              }
              loadingLabel="»"
              onClick={() => {
                void handleIrParaPagina(pageData.total_pages);
              }}
            >
              Última »
            </AsyncActionButton>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
