"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import AuditCrossProfileModal from "@/components/AuditCrossProfileModal";
import AuditVerificationAssetsCard from "@/components/AuditVerificationAssetsCard";
import ClearableInput from "@/components/ClearableInput";
import ResponsiveTable from "@/components/ResponsiveTable";
import {
  AuditHashDisplayFormatter,
  AuditPaginationRangeCalculator,
  buildAuditRegistrosQueryString,
  DEFAULT_AUDIT_QUERY_CRITERIA,
  hasActiveAuditFilters,
  type AuditEntryItem,
  type AuditPaginatedResponse,
  type AuditQueryCriteria,
} from "@/domain/auditoria/AuditTrailTypes";
import { SystemNotice, SystemNoticeBus } from "@/domain/ui/SystemNotice";
import type { RunActionFn } from "@/hooks/useAsyncAction";

interface AuditTrailSectionProps {
  initialData: AuditPaginatedResponse;
  isBusy: boolean;
  isActionBusy: (key: string) => boolean;
  runAction: RunActionFn;
  onVerifyChain: () => void;
  onError: (msg: string) => void;
}

export default function AuditTrailSection({
  initialData,
  isBusy,
  isActionBusy,
  runAction,
  onVerifyChain,
  onError,
}: AuditTrailSectionProps) {
  const [auditPage, setAuditPage] = useState<AuditPaginatedResponse>(initialData);
  const [criteria, setCriteria] = useState<AuditQueryCriteria>({
    ...DEFAULT_AUDIT_QUERY_CRITERIA,
    page: initialData.page || 1,
    pageSize: initialData.page_size || 15,
  });
  const [selectedEntry, setSelectedEntry] = useState<AuditEntryItem | null>(null);

  useEffect(() => {
    if (criteria.page === 1 && !hasActiveAuditFilters(criteria)) {
      setAuditPage(initialData);
    }
  }, [initialData, criteria]);

  async function fetchAuditRegistros(
    nextCriteria: AuditQueryCriteria,
    actionKey: string,
    progressTitle: string
  ) {
    await runAction(actionKey, progressTitle, async () => {
      try {
        const qs = buildAuditRegistrosQueryString(nextCriteria);
        const resp = await fetch(`/api/gestao/proxy/auditoria/registros?${qs}`, {
          cache: "no-store",
        });
        const data = await resp.json();
        if (!resp.ok) {
          onError(data?.detail || "Não foi possível carregar os registros da trilha de auditoria.");
          return false;
        }
        const typed = data as AuditPaginatedResponse;
        setAuditPage(typed);
        setCriteria({
          ...nextCriteria,
          page: typed.page,
          pageSize: typed.page_size,
        });
        return true;
      } catch {
        onError("Falha de comunicação ao consultar a trilha de auditoria.");
        return false;
      }
    });
  }

  async function handleSubmitFiltros(e: FormEvent) {
    e.preventDefault();
    const next: AuditQueryCriteria = { ...criteria, page: 1 };
    await fetchAuditRegistros(
      next,
      "auditoria-filtrar",
      "Cruzando perfis cadastrados e filtrando trilha de auditoria"
    );
  }

  async function handleLimparFiltros() {
    const reset: AuditQueryCriteria = {
      ...DEFAULT_AUDIT_QUERY_CRITERIA,
      pageSize: criteria.pageSize,
    };
    setCriteria(reset);
    await fetchAuditRegistros(
      reset,
      "auditoria-limpar",
      "Restaurando listagem completa da trilha de auditoria"
    );
  }

  async function handleIrParaPagina(targetPage: number) {
    if (targetPage < 1 || targetPage > auditPage.total_pages || targetPage === auditPage.page) {
      return;
    }
    const next: AuditQueryCriteria = { ...criteria, page: targetPage };
    await fetchAuditRegistros(
      next,
      `auditoria-page-${targetPage}`,
      `Carregando página ${targetPage} de ${auditPage.total_pages} da trilha de auditoria`
    );
  }

  async function handleTrocarPageSize(newSize: number) {
    const next: AuditQueryCriteria = { ...criteria, page: 1, pageSize: newSize };
    await fetchAuditRegistros(
      next,
      "auditoria-pagesize",
      `Ajustando paginação para ${newSize} registros por página`
    );
  }

  async function handleIsolarAtor(actorId: string) {
    const next: AuditQueryCriteria = {
      ...criteria,
      page: 1,
      actorId,
    };
    await fetchAuditRegistros(
      next,
      `auditoria-actor-${actorId}`,
      `Individualizando todos os registros de auditoria de ${actorId}`
    );
  }

  async function handleRemoverIsolamentoAtor() {
    const next: AuditQueryCriteria = {
      ...criteria,
      page: 1,
      actorId: "",
    };
    await fetchAuditRegistros(
      next,
      "auditoria-remover-ator",
      "Removendo filtro individual de usuário na trilha de auditoria"
    );
  }

  function abrirAjudaAuditoria() {
    SystemNoticeBus.publish(
      SystemNotice.help(
        "Cada bloco da trilha AuditLogEntry é imutável, carimbado com data e hora oficial de Brasília (America/Sao_Paulo) e cruzado automaticamente com o perfil cadastrado do usuário (Operador RBAC ou Candidato).",
        {
          title: "Como auditar e cruzar Perfis Cadastrados × Registros Salvos",
          guidance:
            "1) Consulte a coluna 'Data e Hora (BRT)' para verificar o dia e o segundo exato de cada ato. 2) Clique em 'Cruzar Perfil & Registro' em qualquer linha para comparar lado a lado o cadastro atual do usuário no sistema com os dados gravados no bloco HMAC-SHA256. 3) Use 'Isolar Usuário' ou a busca acima (por nome, CPF mascarado, e-mail, @login ou protocolo) para listar todas as páginas de atos praticados por um usuário específico.",
        }
      )
    );
  }

  const { startItem, endItem } = AuditPaginationRangeCalculator.describeItemWindow(
    auditPage.page,
    auditPage.page_size,
    auditPage.total_items
  );
  const pageTokens = AuditPaginationRangeCalculator.buildVisiblePageTokens(
    auditPage.page,
    auditPage.total_pages
  );
  const filtrosAtivos = hasActiveAuditFilters(criteria);
  const perfilIsolado = auditPage.perfil_individualizado;

  return (
    <div className="card">
      <AuditCrossProfileModal
        entry={selectedEntry}
        onClose={() => setSelectedEntry(null)}
        onFilterByActor={(actorId) => {
          void handleIsolarAtor(actorId);
        }}
      />

      {/* Cabeçalho do Console de Auditoria */}
      <div className="edital-card-header" style={{ marginBottom: "1rem" }}>
        <div>
          <h2 style={{ margin: 0 }}>
            Trilha de Auditoria Imutável (HMAC-SHA256 Append-Only)
          </h2>
          <p className="form-hint" style={{ margin: "0.2rem 0 0" }}>
            Horário oficial normativo <code>America/Sao_Paulo</code> (BRT), paginação integral e
            individualização cruzada com os perfis cadastrados no sistema.
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
          <button
            type="button"
            className="btn-outline-brand"
            onClick={abrirAjudaAuditoria}
            aria-label="Ajuda sobre o cruzamento de perfis e paginação da trilha de auditoria"
          >
            Ajuda?
          </button>
          <AsyncActionButton
            type="button"
            anyBusy={isBusy}
            loading={isActionBusy("verificar-hmac")}
            loadingLabel="Verificando hashes HMAC..."
            onClick={onVerifyChain}
            className="btn-solid-brand"
          >
            Verificar Integridade Criptográfica da Cadeia
          </AsyncActionButton>
        </div>
      </div>

      {/* KPIs Resumo da Trilha e Perfis Cruzados */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))",
          gap: "0.75rem",
          marginBottom: "1rem",
        }}
      >
        <div
          style={{
            border: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg)",
            borderRadius: "10px",
            padding: "0.7rem 0.9rem",
          }}
        >
          <div style={{ fontSize: "0.76rem", color: "var(--muted)", fontWeight: 700 }}>
            Total de Blocos na Cadeia
          </div>
          <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "var(--navy-900)" }}>
            {auditPage.resumo.total_geral}
          </div>
        </div>

        <div
          style={{
            border: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg)",
            borderRadius: "10px",
            padding: "0.7rem 0.9rem",
          }}
        >
          <div style={{ fontSize: "0.76rem", color: "var(--muted)", fontWeight: 700 }}>
            Registros no Filtro Atual
          </div>
          <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "var(--primary)" }}>
            {auditPage.resumo.total_filtrado}
          </div>
        </div>

        <div
          style={{
            border: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg)",
            borderRadius: "10px",
            padding: "0.7rem 0.9rem",
          }}
        >
          <div style={{ fontSize: "0.76rem", color: "var(--muted)", fontWeight: 700 }}>
            Operadores RBAC com Atos
          </div>
          <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "var(--navy-900)" }}>
            {auditPage.resumo.atores_operadores_distintos}
          </div>
        </div>

        <div
          style={{
            border: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg)",
            borderRadius: "10px",
            padding: "0.7rem 0.9rem",
          }}
        >
          <div style={{ fontSize: "0.76rem", color: "var(--muted)", fontWeight: 700 }}>
            Candidatos com Atos Auditados
          </div>
          <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "var(--accent-fg)" }}>
            {auditPage.resumo.atores_candidatos_distintos}
          </div>
        </div>
      </div>

      {/* Formulário Assíncrono de Busca Cruzada por Perfil, Período e Paginação */}
      <form
        onSubmit={handleSubmitFiltros}
        aria-label="Filtros de busca cruzada e período da trilha de auditoria"
        style={{
          border: "1px solid var(--border-subtle)",
          backgroundColor: "var(--bg)",
          borderRadius: "var(--radius-md)",
          padding: "0.95rem",
          marginBottom: "1rem",
        }}
      >
        <div className="form-grid-12">
          <div className="form-field col-5">
            <label htmlFor="audit-q" className="form-label">
              Buscar Usuário Cadastrado, CPF Mascarado, E-mail, Protocolo ou Ato
            </label>
            <ClearableInput
              id="audit-q"
              type="text"
              placeholder="Ex.: nome do candidato, @gestor.edital, ***.490, INSCRICAO_CREATED..."
              value={criteria.q}
              disabled={isBusy}
              clearLabel="Limpar termo de busca da auditoria"
              onValueChange={(val) => setCriteria((prev) => ({ ...prev, q: val }))}
              onClear={() => {
                const cleared = { ...criteria, q: "", page: 1 };
                setCriteria(cleared);
                void fetchAuditRegistros(
                  cleared,
                  "auditoria-clear-q",
                  "Atualizando trilha de auditoria após limpar busca"
                );
              }}
            />
          </div>

          <div className="form-field col-3">
            <label htmlFor="audit-perfil-tipo" className="form-label">
              Vínculo de Perfil
            </label>
            <select
              id="audit-perfil-tipo"
              className="form-select"
              value={criteria.perfilTipo}
              disabled={isBusy}
              onChange={(e) =>
                setCriteria((prev) => ({ ...prev, perfilTipo: e.target.value }))
              }
            >
              <option value="">Todos os Perfis</option>
              <option value="OPERADOR_STAFF">Operadores Administrativos (RBAC)</option>
              <option value="CANDIDATO">Candidatos Cadastrados</option>
              <option value="SISTEMA_AUTOMATIZADO">Sistema / Workers / Webhooks</option>
            </select>
          </div>

          <div className="form-field col-2">
            <label htmlFor="audit-dt-ini" className="form-label">
              Data Inicial (BRT)
            </label>
            <input
              id="audit-dt-ini"
              type="date"
              className="form-input"
              value={criteria.dataInicio}
              disabled={isBusy}
              onChange={(e) =>
                setCriteria((prev) => ({ ...prev, dataInicio: e.target.value }))
              }
            />
          </div>

          <div className="form-field col-2">
            <label htmlFor="audit-dt-fim" className="form-label">
              Data Final (BRT)
            </label>
            <input
              id="audit-dt-fim"
              type="date"
              className="form-input"
              value={criteria.dataFim}
              disabled={isBusy}
              onChange={(e) =>
                setCriteria((prev) => ({ ...prev, dataFim: e.target.value }))
              }
            />
          </div>
        </div>

        <div
          style={{
            marginTop: "0.75rem",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <label
              htmlFor="audit-page-size"
              style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--muted)" }}
            >
              Registros por página:
            </label>
            <select
              id="audit-page-size"
              className="form-select"
              style={{ width: "auto", minWidth: "90px", padding: "0.35rem 0.6rem" }}
              value={criteria.pageSize}
              disabled={isBusy}
              onChange={(e) => {
                void handleTrocarPageSize(Number(e.target.value));
              }}
            >
              <option value={10}>10</option>
              <option value={15}>15</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            {filtrosAtivos ? (
              <AsyncActionButton
                type="button"
                className="btn-outline-brand"
                anyBusy={isBusy}
                loading={isActionBusy("auditoria-limpar")}
                loadingLabel="Limpando filtros..."
                onClick={handleLimparFiltros}
              >
                Limpar Filtros
              </AsyncActionButton>
            ) : null}
            <AsyncActionButton
              type="submit"
              className="btn-solid-brand"
              anyBusy={isBusy}
              loading={isActionBusy("auditoria-filtrar")}
              loadingLabel="Consultando trilha..."
            >
              Consultar Registros
            </AsyncActionButton>
          </div>
        </div>
      </form>

      {/* Painel de Individualização Cruzada quando um Usuário Específico está Isolado */}
      {perfilIsolado ? (
        <section
          aria-label="Ficha de individualização cruzada do usuário selecionado"
          style={{
            border: "1px solid var(--primary)",
            backgroundColor: "#f0f9ff",
            borderRadius: "var(--radius-md)",
            padding: "0.95rem 1.1rem",
            marginBottom: "1rem",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: "0.75rem",
            }}
          >
            <div>
              <span
                style={{
                  display: "inline-block",
                  fontSize: "0.73rem",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  backgroundColor: "var(--primary)",
                  color: "#ffffff",
                  padding: "0.15rem 0.55rem",
                  borderRadius: "999px",
                  marginBottom: "0.3rem",
                }}
              >
                Individualização Cruzada Ativa • {perfilIsolado.profile_kind_label}
              </span>
              <h3 style={{ margin: "0 0 0.2rem", fontSize: "1.05rem", color: "var(--navy-900)" }}>
                {perfilIsolado.display_name}{" "}
                <span style={{ fontWeight: 500, fontSize: "0.9rem", color: "var(--muted)" }}>
                  ({perfilIsolado.secondary_identifier})
                </span>
              </h3>
              <div style={{ fontSize: "0.85rem", color: "var(--text)" }}>
                <strong>Ator na Trilha:</strong> <code>{perfilIsolado.actor_id}</code>
                {perfilIsolado.email ? (
                  <>
                    {" "}
                    • <strong>E-mail:</strong> {perfilIsolado.email}
                  </>
                ) : null}
                {perfilIsolado.registered_roles_labels.length > 0 ? (
                  <>
                    {" "}
                    • <strong>Perfis Cadastrados:</strong>{" "}
                    {perfilIsolado.registered_roles_labels.join(", ")}
                  </>
                ) : null}
                {perfilIsolado.registered_at_brt ? (
                  <>
                    {" "}
                    • <strong>Cadastro:</strong> {perfilIsolado.registered_at_brt}
                  </>
                ) : null}{" "}
                • <strong>Total na Auditoria:</strong> {perfilIsolado.total_audit_events} ato(s)
              </div>
            </div>

            <AsyncActionButton
              type="button"
              className="btn-outline-brand"
              anyBusy={isBusy}
              loading={isActionBusy("auditoria-remover-ator")}
              loadingLabel="Exibindo todos..."
              onClick={handleRemoverIsolamentoAtor}
            >
              ✕ Encerrar Individualização (Ver Todos)
            </AsyncActionButton>
          </div>

          <AuditVerificationAssetsCard
            candidatoId={perfilIsolado.verificacao_candidato_id || ""}
            displayName={perfilIsolado.display_name}
            profileKind={perfilIsolado.profile_kind}
            cadastroVerificado={perfilIsolado.cadastro_verificado}
            verificadoEmBrt={perfilIsolado.verificado_em_brt}
            possuiFoto={Boolean(perfilIsolado.possui_foto_verificacao)}
            fotoSha256={perfilIsolado.foto_verificacao_sha256 || ""}
            possuiDocumento={Boolean(perfilIsolado.possui_documento_verificacao)}
            docTipoLabel={perfilIsolado.doc_identidade_tipo_label || ""}
            docSha256={perfilIsolado.doc_identidade_sha256 || ""}
            variant="banner"
          />
        </section>
      ) : null}

      {/* Resumo Superior da Janela Paginada */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.5rem",
          marginBottom: "0.65rem",
          fontSize: "0.86rem",
          color: "var(--muted)",
        }}
      >
        <span>
          {auditPage.total_items > 0 ? (
            <>
              Exibindo registros <strong>{startItem}</strong> a <strong>{endItem}</strong> de{" "}
              <strong>{auditPage.total_items}</strong> (Página{" "}
              <strong>{auditPage.page}</strong> de <strong>{auditPage.total_pages}</strong>)
            </>
          ) : (
            "Nenhum registro de auditoria encontrado para os filtros informados."
          )}
        </span>
        <span>Fuso oficial: Brasília (America/Sao_Paulo • BRT)</span>
      </div>

      {/* Tabela Responsiva com Data/Hora, Cruzamento de Perfil e Hashes */}
      <ResponsiveTable ariaLabel="Trilha de auditoria imutável HMAC-SHA256 com data, hora e perfil cruzado">
        <table className="data-table data-table-stacked">
          <caption>
            Registros de auditoria encadeados por HMAC-SHA256 cruzados com perfis cadastrados
          </caption>
          <thead>
            <tr>
              <th scope="col">Bloco / Data e Hora (BRT)</th>
              <th scope="col">Perfil Cadastrado × Ator no Log</th>
              <th scope="col">Ato Registrado</th>
              <th scope="col">Entidade / Vínculo</th>
              <th scope="col">Hash (anterior → atual)</th>
              <th scope="col">Individualização</th>
            </tr>
          </thead>
          <tbody>
            {auditPage.items.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: "1.5rem" }}>
                  Nenhum evento localizado para o critério selecionado.
                </td>
              </tr>
            ) : (
              auditPage.items.map((ev) => {
                const prof = ev.actor_profile;
                const tgt = ev.target_context;
                const ehIsoladoAtual = criteria.actorId === ev.actor_id;

                let badgeBg = "#f1f5f9";
                let badgeFg = "#334155";
                let badgeText = "Sistema";
                if (prof.profile_kind === "OPERADOR_STAFF" && prof.is_registered_user) {
                  badgeBg = "#e0f2fe";
                  badgeFg = "#075985";
                  badgeText = "✓ Operador Cadastrado";
                } else if (prof.profile_kind === "CANDIDATO" && prof.is_registered_user) {
                  badgeBg = prof.cadastro_verificado ? "var(--badge-open-bg)" : "#fef9c3";
                  badgeFg = prof.cadastro_verificado ? "var(--badge-open-fg)" : "#854d0e";
                  badgeText = prof.cadastro_verificado
                    ? "✓ Candidato Verificado"
                    : "Candidato Cadastrado";
                } else if (!prof.is_registered_user && prof.profile_kind === "NAO_VINCULADO") {
                  badgeBg = "#fee2e2";
                  badgeFg = "#991b1b";
                  badgeText = "⚠ Sem Vínculo Ativo";
                }

                return (
                  <tr key={ev.id}>
                    <td data-label="Bloco / Data e Hora">
                      <div style={{ fontWeight: 800, color: "var(--navy-900)" }}>
                        #{ev.id} • {ev.data_brt}
                      </div>
                      <div style={{ fontSize: "0.82rem", color: "var(--muted)" }}>
                        <code>{ev.hora_brt}</code> BRT
                      </div>
                    </td>

                    <td data-label="Perfil Cadastrado × Ator">
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          alignItems: "center",
                          gap: "0.4rem",
                          marginBottom: "0.18rem",
                        }}
                      >
                        {prof.possui_foto_verificacao && prof.verificacao_candidato_id ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={`/api/gestao/auditoria/candidatos/${encodeURIComponent(
                              prof.verificacao_candidato_id
                            )}/foto?v=${encodeURIComponent(
                              (prof.foto_verificacao_sha256 || "").slice(0, 10) || "1"
                            )}`}
                            alt={`Foto cadastrada de ${prof.display_name}`}
                            style={{
                              width: "26px",
                              height: "26px",
                              borderRadius: "999px",
                              objectFit: "cover",
                              border: "1px solid var(--primary)",
                              flexShrink: 0,
                            }}
                          />
                        ) : null}
                        <strong>{prof.display_name}</strong>
                        <span
                          style={{
                            fontSize: "0.71rem",
                            fontWeight: 700,
                            padding: "0.1rem 0.45rem",
                            borderRadius: "999px",
                            backgroundColor: badgeBg,
                            color: badgeFg,
                          }}
                        >
                          {badgeText}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                        {prof.secondary_identifier}
                        {prof.email ? ` • ${prof.email}` : ""}
                      </div>
                      <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
                        Log: <code>{ev.actor_id}</code> ({ev.actor_role_label})
                      </div>
                    </td>

                    <td data-label="Ato Registrado">
                      <div style={{ fontWeight: 700 }}>{ev.action_label}</div>
                      <div style={{ fontSize: "0.77rem", color: "var(--muted)" }}>
                        <code>{ev.action}</code>
                      </div>
                    </td>

                    <td data-label="Entidade / Vínculo">
                      <div style={{ fontWeight: 600 }}>{tgt.summary}</div>
                      {tgt.linked_candidato_nome &&
                      tgt.linked_candidato_actor_id !== ev.actor_id ? (
                        <div style={{ fontSize: "0.78rem", color: "var(--primary)" }}>
                          Titular: <strong>{tgt.linked_candidato_nome}</strong> (
                          <code>{tgt.linked_candidato_cpf_mascarado}</code>)
                        </div>
                      ) : (
                        <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
                          {tgt.entity_label} • <code>{ev.entity_id.slice(0, 12)}</code>
                        </div>
                      )}
                    </td>

                    <td data-label="Hash Encadeado">
                      <code style={{ fontSize: "0.78rem" }}>
                        {AuditHashDisplayFormatter.formatPreviousHashShort(ev.prev_hash)} →{" "}
                        {ev.entry_hash.slice(0, 12)}…
                      </code>
                    </td>

                    <td data-label="Individualização">
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                        <button
                          type="button"
                          className="btn-solid-brand"
                          style={{ fontSize: "0.78rem", padding: "0.32rem 0.6rem" }}
                          onClick={() => setSelectedEntry(ev)}
                        >
                          Cruzar Perfil &amp; Registro
                        </button>
                        {!ehIsoladoAtual ? (
                          <AsyncActionButton
                            type="button"
                            className="btn-outline-brand"
                            style={{ fontSize: "0.76rem", padding: "0.28rem 0.55rem" }}
                            anyBusy={isBusy}
                            loading={isActionBusy(`auditoria-actor-${ev.actor_id}`)}
                            loadingLabel="Isolando..."
                            onClick={() => {
                              void handleIsolarAtor(ev.actor_id);
                            }}
                          >
                            Isolar Usuário ({prof.total_audit_events})
                          </AsyncActionButton>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </ResponsiveTable>

      {/* Barra de Paginação Completa Assíncrona */}
      {auditPage.total_pages > 1 ? (
        <nav
          aria-label="Paginação dos registros da trilha de auditoria"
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
            Página <strong>{auditPage.page}</strong> de{" "}
            <strong>{auditPage.total_pages}</strong> ({auditPage.total_items} registros no total)
          </span>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", alignItems: "center" }}>
            <AsyncActionButton
              type="button"
              className="btn-outline-brand"
              style={{ padding: "0.35rem 0.65rem", fontSize: "0.82rem" }}
              disabled={!auditPage.has_previous}
              anyBusy={isBusy}
              loading={isActionBusy("auditoria-page-1") && auditPage.page !== 1}
              loadingLabel="«"
              aria-label="Ir para a primeira página da auditoria"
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
              disabled={!auditPage.has_previous}
              anyBusy={isBusy}
              loading={isActionBusy(`auditoria-page-${auditPage.page - 1}`)}
              loadingLabel="Carregando..."
              aria-label="Ir para a página anterior da auditoria"
              onClick={() => {
                void handleIrParaPagina(auditPage.page - 1);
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
                  className={tk === auditPage.page ? "btn-solid-brand" : "btn-outline-brand"}
                  style={{ padding: "0.35rem 0.68rem", fontSize: "0.82rem", minWidth: "2.2rem" }}
                  aria-current={tk === auditPage.page ? "page" : undefined}
                  aria-label={`Ir para a página ${tk} da auditoria`}
                  disabled={tk === auditPage.page}
                  anyBusy={isBusy}
                  loading={isActionBusy(`auditoria-page-${tk}`)}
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
              disabled={!auditPage.has_next}
              anyBusy={isBusy}
              loading={isActionBusy(`auditoria-page-${auditPage.page + 1}`)}
              loadingLabel="Carregando..."
              aria-label="Ir para a próxima página da auditoria"
              onClick={() => {
                void handleIrParaPagina(auditPage.page + 1);
              }}
            >
              Próxima ›
            </AsyncActionButton>

            <AsyncActionButton
              type="button"
              className="btn-outline-brand"
              style={{ padding: "0.35rem 0.65rem", fontSize: "0.82rem" }}
              disabled={!auditPage.has_next}
              anyBusy={isBusy}
              loading={
                isActionBusy(`auditoria-page-${auditPage.total_pages}`) &&
                auditPage.page !== auditPage.total_pages
              }
              loadingLabel="»"
              aria-label="Ir para a última página da auditoria"
              onClick={() => {
                void handleIrParaPagina(auditPage.total_pages);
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
