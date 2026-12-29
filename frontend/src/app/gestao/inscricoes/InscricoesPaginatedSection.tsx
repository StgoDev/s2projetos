"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ClearableInput from "@/components/ClearableInput";
import InscricaoDeleteConfirmModal from "@/components/InscricaoDeleteConfirmModal";
import ResponsiveTable from "@/components/ResponsiveTable";
import { AuditPaginationRangeCalculator } from "@/domain/auditoria/AuditTrailTypes";
import {
  buildInscricoesQueryString,
  DEFAULT_INSCRICAO_CRITERIA,
  hasActiveInscricaoFilters,
  type InscricaoAdminItem,
  type InscricaoQueryCriteria,
  type InscricoesPaginatedResponse,
} from "@/domain/inscricoes/InscricoesManagementTypes";
import { SystemNotice, SystemNoticeBus } from "@/domain/ui/SystemNotice";
import type { RunActionFn } from "@/hooks/useAsyncAction";

interface InscricoesPaginatedSectionProps {
  initialData: InscricoesPaginatedResponse;
  canJudge: boolean;
  isBusy: boolean;
  isActionBusy: (key: string) => boolean;
  runAction: RunActionFn;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
  onSummaryChange?: (totalAtivas: number) => void;
}

export default function InscricoesPaginatedSection({
  initialData,
  canJudge,
  isBusy,
  isActionBusy,
  runAction,
  onSuccess,
  onError,
  onSummaryChange,
}: InscricoesPaginatedSectionProps) {
  const [pageData, setPageData] = useState<InscricoesPaginatedResponse>(initialData);
  const [criteria, setCriteria] = useState<InscricaoQueryCriteria>({
    ...DEFAULT_INSCRICAO_CRITERIA,
    page: initialData.page || 1,
    pageSize: initialData.page_size || 25,
  });
  const [deleteTarget, setDeleteTarget] = useState<InscricaoAdminItem | null>(null);

  useEffect(() => {
    if (criteria.page === 1 && !hasActiveInscricaoFilters(criteria)) {
      setPageData(initialData);
    }
  }, [initialData, criteria]);

  async function loadPage(
    next: InscricaoQueryCriteria,
    actionKey: string,
    progressLabel: string
  ): Promise<boolean> {
    let ok = false;
    await runAction(actionKey, progressLabel, async () => {
      try {
        const qs = buildInscricoesQueryString(next);
        const resp = await fetch(`/api/gestao/proxy/inscricoes/registros?${qs}`, {
          cache: "no-store",
        });
        const data = await resp.json();
        if (!resp.ok) {
          onError(data?.detail || "Falha ao carregar lista paginada de inscrições.");
          return false;
        }
        const typed = data as InscricoesPaginatedResponse;
        setPageData(typed);
        setCriteria({
          ...next,
          page: typed.page,
          pageSize: typed.page_size,
        });
        onSummaryChange?.(typed.resumo.total_ativas);
        ok = true;
        return true;
      } catch {
        onError("Erro de conexão ao consultar inscrições registradas.");
        return false;
      }
    });
    return ok;
  }

  async function handleSubmitFiltros(e: FormEvent) {
    e.preventDefault();
    await loadPage(
      { ...criteria, page: 1 },
      "insc-filtrar",
      "Filtrando inscrições registradas e calculando ordem cronológica"
    );
  }

  async function handleLimparFiltros() {
    const reset: InscricaoQueryCriteria = {
      ...DEFAULT_INSCRICAO_CRITERIA,
      pageSize: criteria.pageSize,
    };
    setCriteria(reset);
    await loadPage(
      reset,
      "insc-limpar",
      "Restaurando relação completa de inscrições ativas"
    );
  }

  async function handleIrParaPagina(targetPage: number) {
    if (targetPage < 1 || targetPage > pageData.total_pages || targetPage === pageData.page) {
      return;
    }
    await loadPage(
      { ...criteria, page: targetPage },
      `insc-page-${targetPage}`,
      `Carregando página ${targetPage} de ${pageData.total_pages} de inscrições`
    );
  }

  async function handleConfirmDelete(alvo: InscricaoAdminItem, motivo: string) {
    await runAction(
      `excluir-insc-${alvo.id}`,
      `Arquivando administrativamente a inscrição #${alvo.numero_ordem}º (${alvo.protocolo})`,
      async () => {
        try {
          const resp = await fetch(
            `/api/gestao/proxy/inscricoes/${encodeURIComponent(alvo.id)}/excluir`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ motivo }),
            }
          );
          const data = await resp.json();
          if (!resp.ok) {
            onError(data?.detail || "Não foi possível excluir a inscrição selecionada.");
            return false;
          }

          setDeleteTarget(null);

          // Recarrega imediatamente a página atual para refletir nova contagem e ordem
          const qs = buildInscricoesQueryString(criteria);
          const listResp = await fetch(`/api/gestao/proxy/inscricoes/registros?${qs}`, {
            cache: "no-store",
          });
          if (listResp.ok) {
            const updated = (await listResp.json()) as InscricoesPaginatedResponse;
            setPageData(updated);
            setCriteria((prev) => ({ ...prev, page: updated.page }));
            onSummaryChange?.(updated.resumo.total_ativas);
          }

          onSuccess(
            `Inscrição #${alvo.numero_ordem}º (${alvo.protocolo}) excluída da relação ativa e registrada na trilha de auditoria. O cadastro do candidato ${alvo.candidato_nome} permaneceu intacto.`
          );
          return true;
        } catch {
          onError("Erro de comunicação ao excluir inscrição.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  function handleSolicitarExclusao(row: InscricaoAdminItem) {
    if (!row.permite_excluir) {
      SystemNoticeBus.publish(
        SystemNotice.warning(
          `A inscrição #${row.numero_ordem}º (${row.protocolo}) não pode ser excluída diretamente: ${row.motivo_bloqueio_exclusao || "registro protegido por vínculo financeiro ou homologatório"}.`,
          {
            title: "Exclusão bloqueada por integridade contábil / homologatória",
            guidance:
              "Inscrições com taxa já paga/conciliada ou incluídas em classificação oficial/convocação possuem proteção contra exclusão para resguardar a contabilidade do certame.",
          }
        )
      );
      return;
    }
    setDeleteTarget(row);
  }

  function abrirAjudaInscricoes() {
    SystemNoticeBus.publish(
      SystemNotice.help(
        "Esta listagem suporta grande volume de inscritos com paginação no servidor, numeração exata de ordem cronológica e horário oficial de Brasília (America/Sao_Paulo).",
        {
          title: "Gestão de Inscrições em Alta Demanda",
          guidance:
            "1) A coluna 'Nº Ordem' indica a posição cronológica exata da inscrição (1º, 2º, 3º...), preservada mesmo ao filtrar por nome ou protocolo. 2) Use 'Excluir' para arquivar inscrições duplicadas ou de teste com registro em auditoria — o cadastro do candidato não é afetado. 3) Inscrições já pagas ou classificadas possuem bloqueio automático de segurança.",
        }
      )
    );
  }

  const { startItem, endItem } = AuditPaginationRangeCalculator.describeItemWindow(
    pageData.page,
    pageData.page_size,
    pageData.total_items
  );
  const pageTokens = AuditPaginationRangeCalculator.buildVisiblePageTokens(
    pageData.page,
    pageData.total_pages
  );
  const filtrosAtivos = hasActiveInscricaoFilters(criteria);

  return (
    <div className="card">
      <InscricaoDeleteConfirmModal
        target={deleteTarget}
        busy={deleteTarget ? isActionBusy(`excluir-insc-${deleteTarget.id}`) : false}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={(alvo, motivo) => {
          void handleConfirmDelete(alvo, motivo);
        }}
      />

      <div className="edital-card-header" style={{ marginBottom: "1rem" }}>
        <div>
          <h2 style={{ margin: 0 }}>
            Inscrições Registradas ({pageData.resumo.total_ativas})
          </h2>
          <p className="form-hint" style={{ margin: "0.2rem 0 0" }}>
            Ordem cronológica de entrada, data e hora oficial <code>America/Sao_Paulo</code> (BRT),
            paginação de alta demanda e exclusão administrativa auditada.
          </p>
        </div>
        <button
          type="button"
          className="btn-outline-brand"
          onClick={abrirAjudaInscricoes}
          aria-label="Ajuda sobre numeração de ordem, paginação e exclusão de inscrições"
        >
          Ajuda?
        </button>
      </div>

      {/* KPIs do Escopo de Inscrições */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
          gap: "0.7rem",
          marginBottom: "1rem",
        }}
      >
        <div
          style={{
            border: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg)",
            borderRadius: "10px",
            padding: "0.65rem 0.85rem",
          }}
        >
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", fontWeight: 700 }}>
            Total Ativas
          </div>
          <div style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--navy-900)" }}>
            {pageData.resumo.total_ativas}
          </div>
        </div>

        <div
          style={{
            border: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg)",
            borderRadius: "10px",
            padding: "0.65rem 0.85rem",
          }}
        >
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", fontWeight: 700 }}>
            Confirmadas / Homologadas
          </div>
          <div style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--badge-open-fg)" }}>
            {pageData.resumo.confirmadas}
          </div>
        </div>

        <div
          style={{
            border: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg)",
            borderRadius: "10px",
            padding: "0.65rem 0.85rem",
          }}
        >
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", fontWeight: 700 }}>
            Aguardando Pagamento
          </div>
          <div style={{ fontSize: "1.2rem", fontWeight: 800, color: "#92400e" }}>
            {pageData.resumo.aguardando_pagamento}
          </div>
        </div>

        <div
          style={{
            border: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg)",
            borderRadius: "10px",
            padding: "0.65rem 0.85rem",
          }}
        >
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", fontWeight: 700 }}>
            Isenção em Análise
          </div>
          <div style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--primary)" }}>
            {pageData.resumo.isencao_em_analise}
          </div>
        </div>
      </div>

      {/* Barra Assíncrona de Filtros para Alta Demanda */}
      <form
        onSubmit={handleSubmitFiltros}
        aria-label="Filtros e busca de inscrições registradas"
        style={{
          border: "1px solid var(--border-subtle)",
          backgroundColor: "var(--bg)",
          borderRadius: "var(--radius-md)",
          padding: "0.95rem",
          marginBottom: "1rem",
        }}
      >
        <div className="form-grid-12">
          <div className="form-field col-4">
            <label htmlFor="insc-q" className="form-label">
              Protocolo, Candidato, CPF Mascarado ou Cargo
            </label>
            <ClearableInput
              id="insc-q"
              type="text"
              placeholder="Ex.: INSC-..., nome do candidato, ***.490..."
              value={criteria.q}
              disabled={isBusy}
              clearLabel="Limpar busca de inscrições"
              onValueChange={(val) => setCriteria((prev) => ({ ...prev, q: val }))}
              onClear={() => {
                const cleared = { ...criteria, q: "", page: 1 };
                setCriteria(cleared);
                void loadPage(
                  cleared,
                  "insc-clear-q",
                  "Recarregando inscrições após limpar busca"
                );
              }}
            />
          </div>

          <div className="form-field col-3">
            <label htmlFor="insc-certame" className="form-label">
              Edital / Certame
            </label>
            <select
              id="insc-certame"
              className="form-select"
              value={criteria.certameCodigo}
              disabled={isBusy}
              onChange={(e) =>
                setCriteria((prev) => ({ ...prev, certameCodigo: e.target.value }))
              }
            >
              <option value="">Todos os Certames</option>
              {pageData.certames_disponiveis.map((c) => (
                <option key={c.codigo} value={c.codigo}>
                  {c.codigo} — {c.titulo}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field col-3">
            <label htmlFor="insc-status" className="form-label">
              Situação
            </label>
            <select
              id="insc-status"
              className="form-select"
              value={criteria.status}
              disabled={isBusy}
              onChange={(e) =>
                setCriteria((prev) => ({ ...prev, status: e.target.value }))
              }
            >
              <option value="">Todas as Situações</option>
              <option value="CONFIRMADA">Confirmada / Homologada</option>
              <option value="AGUARDANDO_PAGAMENTO">Aguardando Pagamento</option>
              <option value="COMPROVANTE_PENDENTE">Comprovante em Análise</option>
              <option value="ISENCAO_EM_ANALISE">Isenção em Análise</option>
              <option value="INDEFERIDA">Indeferida</option>
            </select>
          </div>

          <div className="form-field col-2">
            <label htmlFor="insc-mod" className="form-label">
              Modalidade
            </label>
            <select
              id="insc-mod"
              className="form-select"
              value={criteria.modalidade}
              disabled={isBusy}
              onChange={(e) =>
                setCriteria((prev) => ({ ...prev, modalidade: e.target.value }))
              }
            >
              <option value="">Todas</option>
              <option value="AC">Ampla (AC)</option>
              <option value="PCD">PcD</option>
              <option value="PPP">Pretos/Pardos (PPP)</option>
            </select>
          </div>

          <div className="form-field col-3">
            <label htmlFor="insc-dt-ini" className="form-label">
              Data Inicial (BRT)
            </label>
            <input
              id="insc-dt-ini"
              type="date"
              className="form-input"
              value={criteria.dataInicio}
              disabled={isBusy}
              onChange={(e) =>
                setCriteria((prev) => ({ ...prev, dataInicio: e.target.value }))
              }
            />
          </div>

          <div className="form-field col-3">
            <label htmlFor="insc-dt-fim" className="form-label">
              Data Final (BRT)
            </label>
            <input
              id="insc-dt-fim"
              type="date"
              className="form-input"
              value={criteria.dataFim}
              disabled={isBusy}
              onChange={(e) =>
                setCriteria((prev) => ({ ...prev, dataFim: e.target.value }))
              }
            />
          </div>

          <div className="form-field col-3">
            <label htmlFor="insc-ordem" className="form-label">
              Ordenação
            </label>
            <select
              id="insc-ordem"
              className="form-select"
              value={criteria.ordenacao}
              disabled={isBusy}
              onChange={(e) =>
                setCriteria((prev) => ({
                  ...prev,
                  ordenacao: e.target.value as "recentes" | "ordem_asc",
                }))
              }
            >
              <option value="recentes">Mais recentes primeiro</option>
              <option value="ordem_asc">Nº de Ordem (1º → Nº)</option>
            </select>
          </div>

          <div className="form-field col-3">
            <label htmlFor="insc-pagesize" className="form-label">
              Registros por página
            </label>
            <select
              id="insc-pagesize"
              className="form-select"
              value={criteria.pageSize}
              disabled={isBusy}
              onChange={(e) => {
                const sz = Number(e.target.value);
                const next = { ...criteria, page: 1, pageSize: sz };
                setCriteria(next);
                void loadPage(
                  next,
                  "insc-pagesize",
                  `Ajustando exibição para ${sz} inscrições por página`
                );
              }}
            >
              <option value={15}>15 por página</option>
              <option value={25}>25 por página</option>
              <option value={50}>50 por página</option>
              <option value={100}>100 por página</option>
            </select>
          </div>
        </div>

        <div
          style={{
            marginTop: "0.75rem",
            display: "flex",
            justifyContent: "flex-end",
            flexWrap: "wrap",
            gap: "0.5rem",
          }}
        >
          {filtrosAtivos ? (
            <AsyncActionButton
              type="button"
              className="btn-outline-brand"
              anyBusy={isBusy}
              loading={isActionBusy("insc-limpar")}
              loadingLabel="Limpando..."
              onClick={handleLimparFiltros}
            >
              Limpar Filtros
            </AsyncActionButton>
          ) : null}
          <AsyncActionButton
            type="submit"
            className="btn-solid-brand"
            anyBusy={isBusy}
            loading={isActionBusy("insc-filtrar")}
            loadingLabel="Consultando..."
          >
            Consultar Inscrições
          </AsyncActionButton>
        </div>
      </form>

      {/* Indicador de Janela Paginada */}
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
              <strong>{pageData.total_items}</strong> inscrição(ões) • Página{" "}
              <strong>{pageData.page}</strong> de <strong>{pageData.total_pages}</strong>
            </>
          ) : (
            "Nenhuma inscrição localizada para os filtros informados."
          )}
        </span>
        <span>Horário Oficial de Brasília (America/Sao_Paulo • BRT)</span>
      </div>

      {/* Tabela Responsiva de Inscrições com Nº de Ordem, Data/Hora e Exclusão */}
      <ResponsiveTable ariaLabel="Lista paginada de inscrições registradas com número de ordem e data/hora">
        <table className="data-table data-table-stacked">
          <caption>Inscrições registradas por ordem cronológica com proteção LGPD</caption>
          <thead>
            <tr>
              <th scope="col">Nº Ordem</th>
              <th scope="col">Data e Hora (BRT)</th>
              <th scope="col">Protocolo / Certame &amp; Cargo</th>
              <th scope="col">Candidato</th>
              <th scope="col">Modalidade &amp; Situação</th>
              <th scope="col">CCI</th>
              {canJudge ? <th scope="col">Ações</th> : null}
            </tr>
          </thead>
          <tbody>
            {pageData.items.length === 0 ? (
              <tr>
                <td colSpan={canJudge ? 7 : 6} style={{ textAlign: "center", padding: "1.5rem" }}>
                  Nenhuma inscrição ativa encontrada para este filtro.
                </td>
              </tr>
            ) : (
              pageData.items.map((i) => (
                <tr key={i.id}>
                  <td data-label="Nº Ordem">
                    <span
                      style={{
                        display: "inline-block",
                        fontWeight: 800,
                        fontSize: "0.86rem",
                        color: "var(--navy-900)",
                        backgroundColor: "var(--bg-alt)",
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        padding: "0.18rem 0.55rem",
                      }}
                    >
                      #{i.numero_ordem}º
                    </span>
                  </td>

                  <td data-label="Data e Hora (BRT)">
                    <div style={{ fontWeight: 700, color: "var(--navy-900)" }}>
                      {i.data_brt || "—"}
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                      <code>{i.hora_brt || "—"}</code> BRT
                    </div>
                  </td>

                  <td data-label="Protocolo / Certame & Cargo">
                    <code>{i.protocolo}</code>
                    <div className="form-hint" style={{ margin: "0.15rem 0 0" }}>
                      {i.certame_codigo} / <strong>{i.cargo_codigo}</strong>
                      {i.cargo_nome ? ` — ${i.cargo_nome}` : ""}
                    </div>
                  </td>

                  <td data-label="Candidato">
                    <strong>{i.candidato_nome}</strong>
                    <div className="form-hint" style={{ margin: "0.12rem 0 0" }}>
                      CPF: <code>{i.cpf_mascarado}</code>
                    </div>
                  </td>

                  <td data-label="Modalidade & Situação">
                    <div style={{ fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.2rem" }}>
                      Modalidade: {i.modalidade}
                    </div>
                    <span className={i.status === "CONFIRMADA" ? "badge-status" : "badge-warn"}>
                      {i.comprovante_pendente ? "COMPROVANTE EM ANÁLISE" : i.status}
                    </span>
                  </td>

                  <td data-label="CCI">{i.cci_emitido ? "Emitido" : "Pendente"}</td>

                  {canJudge ? (
                    <td data-label="Ações">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSolicitarExclusao(i)}
                        className="btn-danger-outline"
                        style={{
                          fontSize: "0.8rem",
                          padding: "0.3rem 0.65rem",
                          opacity: i.permite_excluir ? 1 : 0.65,
                        }}
                        aria-label={`Excluir inscrição número ${i.numero_ordem} de ${i.candidato_nome}`}
                        title={
                          i.permite_excluir
                            ? "Excluir administrativamente esta inscrição (com confirmação)"
                            : i.motivo_bloqueio_exclusao
                        }
                      >
                        Excluir
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </ResponsiveTable>

      {/* Barra de Paginação Completa Assíncrona */}
      {pageData.total_pages > 1 ? (
        <nav
          aria-label="Paginação de inscrições registradas"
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
            <strong>{pageData.total_pages}</strong> ({pageData.total_items} registros)
          </span>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", alignItems: "center" }}>
            <AsyncActionButton
              type="button"
              className="btn-outline-brand"
              style={{ padding: "0.35rem 0.65rem", fontSize: "0.82rem" }}
              disabled={!pageData.has_previous}
              anyBusy={isBusy}
              loading={isActionBusy("insc-page-1") && pageData.page !== 1}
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
              loading={isActionBusy(`insc-page-${pageData.page - 1}`)}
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
                  loading={isActionBusy(`insc-page-${tk}`)}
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
              loading={isActionBusy(`insc-page-${pageData.page + 1}`)}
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
                isActionBusy(`insc-page-${pageData.total_pages}`) &&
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
