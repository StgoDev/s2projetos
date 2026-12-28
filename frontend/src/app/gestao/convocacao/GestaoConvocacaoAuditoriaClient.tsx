"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import ResponsiveTable from "@/components/ResponsiveTable";
import SuspendedNotice from "@/components/SuspendedNotice";
import { SystemNotice } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface SnapshotElegivel {
  id: string;
  cargo_id: string;
  cargo_codigo: string;
  snapshot_sha256: string;
  total_classificados: number;
}

interface ItemConvocacao {
  id: string;
  numero_vaga_global: number;
  origem_vaga_legal: string;
  lista_efetiva_utilizada: string;
  candidato_nome: string;
  cpf_mascarado: string;
  status: string;
  ordem_fim_de_fila: number | null;
}

interface LoteConvocacao {
  id: string;
  numero_edital_convocacao: string;
  cargo_codigo: string;
  quantidade_vagas: number;
  export_rh_sha256: string;
  itens: ItemConvocacao[];
}

interface AuditEntry {
  id: number;
  occurred_at: string;
  actor_id: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  prev_hash: string;
  entry_hash: string;
}

interface Props {
  snapshots: SnapshotElegivel[];
  lotes: LoteConvocacao[];
  auditoria: AuditEntry[];
  roles: string[];
}

export default function GestaoConvocacaoAuditoriaClient({
  snapshots,
  lotes,
  auditoria,
  roles,
}: Props) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const ehRh = roles.includes("RH_ORGAO");
  const podeAuditar = roles.includes("AUDITOR_CONTROLE_INTERNO") || roles.includes("HOMOLOGADOR");

  const [snapshotId, setSnapshotId] = useState(snapshots[0]?.id || "");
  const [editalConv, setEditalConv] = useState("CONV-001/2027");
  const [qtdVagas, setQtdVagas] = useState(3);
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");

  async function abrirLote(e: FormEvent) {
    e.preventDefault();
    if (!snapshotId) return;
    setErro("");
    setMsg("");
    await runAction(
      "abrir-lote-rh",
      "Calculando ordem legal de alternância AC / Cotas e gerando chamada",
      async () => {
        try {
          const resp = await fetch("/api/gestao/proxy/convocacao/lotes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              snapshot_id: snapshotId,
              numero_edital_convocacao: editalConv,
              quantidade_vagas: qtdVagas,
              prazo_dias: 15,
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha ao abrir lote de convocação.");
            return false;
          }
          setMsg(
            `Lote de convocação gerado com ${data.itens} candidatos chamados na ordem legal.`
          );
          return true;
        } catch {
          setErro("Erro de conexão ao gerar lote de convocação.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function registrarEvento(itemId: string, novoStatus: string) {
    setErro("");
    setMsg("");
    await runAction(
      `conv-ev-${itemId}-${novoStatus}`,
      `Registrando situação ${novoStatus} do candidato convocado`,
      async () => {
        try {
          const resp = await fetch(`/api/gestao/proxy/convocacao/itens/${itemId}/evento`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ novo_status: novoStatus, convocar_substituto: true }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha ao registrar transição do convocado.");
            return false;
          }
          const extra = data.substituto_convocado
            ? ` Substituto da mesma lista convocado automaticamente: ${data.substituto_convocado}.`
            : "";
          setMsg(`Situação do candidato atualizada para ${novoStatus}.${extra}`);
          return true;
        } catch {
          setErro("Erro de conexão ao atualizar convocado.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function exportarDossieRh(loteId: string) {
    setErro("");
    setMsg("");
    await runAction(
      `export-rh-${loteId}`,
      "Gerando pacote criptografado de dossiê privado para o RH",
      async () => {
        try {
          const resp = await fetch(`/api/gestao/proxy/convocacao/lotes/${loteId}/exportar-rh`, {
            method: "POST",
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha ao exportar dossiê privado ao RH.");
            return false;
          }
          setMsg(
            `Dossiê RH exportado em s2-docs-private (${data.quantidade_registros} registros) — SHA-256: ${data.sha256}`
          );
          return true;
        } catch {
          setErro("Erro de conexão ao exportar dossiê RH.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function verificarCadeiaHmac() {
    setErro("");
    setMsg("");
    await runAction(
      "verificar-hmac",
      "Verificando matematicamente todos os elos HMAC-SHA256 da trilha de auditoria",
      async () => {
        try {
          const resp = await fetch("/api/gestao/proxy/auditoria/verificar-integridade");
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Erro ao verificar cadeia de auditoria.");
            return false;
          }
          if (data.chain_intact) {
            setMsg(
              `Integridade Criptográfica COMPROVADA: ${data.verified_entries} blocos verificados desde GENESIS até ${data.head_hash.slice(0, 16)}... (0 adulterações).`
            );
          } else {
            setErro(`ALERTA CRÍTICO: Quebra de hash detectada no evento #${data.broken_at_id}!`);
          }
          return true;
        } catch {
          setErro("Erro de conexão ao auditar cadeia.");
          return false;
        }
      }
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
            title: "Alerta na Convocação RH / Trilha de Auditoria",
          },
          successOptions: {
            title: "Operação concluída e verificada",
          },
        })}
        onDismiss={() => {
          setErro("");
          setMsg("");
        }}
      />

      {/* Abertura de Lote de Convocação RH */}
      {ehRh ? (
        <form className="card" onSubmit={abrirLote} aria-labelledby="novo-lote-rh-heading">
          <h2 id="novo-lote-rh-heading" style={{ marginTop: 0 }}>
            Abrir Novo Lote de Convocação (Alternância Proporcional AC / PPP / PcD)
          </h2>
          {snapshots.length === 0 ? (
            <p className="form-hint">
              Nenhum snapshot com status <code>HOMOLOGADO_DEFINITIVO</code> disponível ainda.
            </p>
          ) : (
            <>
              <div className="form-grid-12">
                <div className="form-field col-6">
                  <label htmlFor="rh-snap" className="form-label">
                    Snapshot Homologado Definitivo *
                  </label>
                  <select
                    id="rh-snap"
                    className="form-select"
                    value={snapshotId}
                    onChange={(e) => setSnapshotId(e.target.value)}
                  >
                    {snapshots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.cargo_codigo} ({s.total_classificados} aprovados) — SHA:{" "}
                        {s.snapshot_sha256.slice(0, 12)}...
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-field col-4">
                  <label htmlFor="rh-num" className="form-label">
                    Nº Edital de Convocação *
                  </label>
                  <input
                    id="rh-num"
                    type="text"
                    required
                    className="form-input"
                    value={editalConv}
                    onChange={(e) => setEditalConv(e.target.value)}
                  />
                </div>

                <div className="form-field col-2">
                  <label htmlFor="rh-vagas" className="form-label">
                    Vagas *
                  </label>
                  <input
                    id="rh-vagas"
                    type="number"
                    min={1}
                    required
                    className="form-input"
                    value={qtdVagas}
                    onChange={(e) => setQtdVagas(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="form-actions-bar">
                <AsyncActionButton
                  type="submit"
                  className="btn-solid-brand"
                  anyBusy={isBusy}
                  loading={isActionBusy("abrir-lote-rh")}
                  loadingLabel="Gerando chamada oficial..."
                >
                  Gerar Chamada Oficial
                </AsyncActionButton>
              </div>
            </>
          )}
        </form>
      ) : null}

      {/* Lista de Lotes e Controle de Aceite / Desistência / Fim de Fila */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Lotes de Convocação e Exportação RH ({lotes.length})</h2>
        {lotes.length === 0 ? (
          <p className="form-hint">Nenhum lote de convocação aberto até o momento.</p>
        ) : (
          lotes.map((lt) => (
            <div key={lt.id} style={{ marginBottom: "1.25rem" }}>
              <div className="edital-card-header">
                <strong>
                  {lt.numero_edital_convocacao} — Cargo {lt.cargo_codigo}
                </strong>
                {ehRh ? (
                  <AsyncActionButton
                    type="button"
                    anyBusy={isBusy}
                    loading={isActionBusy(`export-rh-${lt.id}`)}
                    loadingLabel="Exportando dossiê..."
                    onClick={() => exportarDossieRh(lt.id)}
                    className="btn-outline-brand"
                  >
                    Exportar Dossiê Privado RH (s2-docs-private)
                  </AsyncActionButton>
                ) : null}
              </div>

              {lt.export_rh_sha256 ? (
                <code className="hash-box">SHA-256 Pacote RH: {lt.export_rh_sha256}</code>
              ) : null}

              <ResponsiveTable ariaLabel={`Lista de convocados do lote ${lt.numero_edital_convocacao}`}>
              <table className="data-table data-table-stacked">
                <caption>Ordem legal de chamada e status individual</caption>
                <thead>
                  <tr>
                    <th scope="col">Vaga</th>
                    <th scope="col">Origem / Lista</th>
                    <th scope="col">Candidato</th>
                    <th scope="col">Status</th>
                    <th scope="col">Ações RH</th>
                  </tr>
                </thead>
                <tbody>
                  {lt.itens.map((it) => (
                    <tr key={it.id}>
                      <td data-label="Vaga">#{it.numero_vaga_global}</td>
                      <td data-label="Origem / Lista">
                        {it.origem_vaga_legal} → {it.lista_efetiva_utilizada}
                      </td>
                      <td data-label="Candidato">
                        {it.candidato_nome} (<code>{it.cpf_mascarado}</code>)
                      </td>
                      <td data-label="Status">{it.status}</td>
                      <td data-label="Ações RH">
                        {ehRh && it.status === "CONVOCADO" ? (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
                            <AsyncActionButton
                              type="button"
                              anyBusy={isBusy}
                              loading={isActionBusy(`conv-ev-${it.id}-APTO_POSSE`)}
                              loadingLabel="Confirmando..."
                              onClick={() => registrarEvento(it.id, "APTO_POSSE")}
                              className="btn-solid-brand"
                            >
                              Apto Posse
                            </AsyncActionButton>
                            <AsyncActionButton
                              type="button"
                              anyBusy={isBusy}
                              loading={isActionBusy(`conv-ev-${it.id}-DESISTENTE`)}
                              loadingLabel="Convocando próximo..."
                              onClick={() => registrarEvento(it.id, "DESISTENTE")}
                              className="btn-outline-brand"
                            >
                              Desistência (+Chamar Próximo)
                            </AsyncActionButton>
                            <AsyncActionButton
                              type="button"
                              anyBusy={isBusy}
                              loading={isActionBusy(`conv-ev-${it.id}-FIM_DE_FILA`)}
                              loadingLabel="Reposicionando..."
                              onClick={() => registrarEvento(it.id, "FIM_DE_FILA")}
                              className="btn-outline-brand"
                            >
                              Fim de Fila
                            </AsyncActionButton>
                          </div>
                        ) : (
                          <span>—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </ResponsiveTable>
            </div>
          ))
        )}
      </div>

      {/* Console de Auditoria Criptográfica Append-Only */}
      {podeAuditar ? (
        <div className="card">
          <div className="edital-card-header">
            <h2 style={{ margin: 0 }}>
              Trilha de Auditoria Imutável (HMAC-SHA256 Append-Only)
            </h2>
            <AsyncActionButton
              type="button"
              anyBusy={isBusy}
              loading={isActionBusy("verificar-hmac")}
              loadingLabel="Verificando hashes HMAC..."
              onClick={verificarCadeiaHmac}
              className="btn-solid-brand"
            >
              Verificar Integridade Criptográfica da Cadeia
            </AsyncActionButton>
          </div>

          <ResponsiveTable ariaLabel="Trilha de auditoria imutável HMAC-SHA256">
          <table className="data-table data-table-stacked">
            <caption>Últimos atos administrativos encadeados por hash</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Ator / Papel</th>
                <th scope="col">Ação</th>
                <th scope="col">Entidade</th>
                <th scope="col">Hash Encadeado (prev → entry)</th>
              </tr>
            </thead>
            <tbody>
              {auditoria.map((ev) => (
                <tr key={ev.id}>
                  <td data-label="#">{ev.id}</td>
                  <td data-label="Ator / Papel">
                    <code>{ev.actor_id}</code> ({ev.actor_role})
                  </td>
                  <td data-label="Ação">
                    <strong>{ev.action}</strong>
                  </td>
                  <td data-label="Entidade">
                    {ev.entity_type} ({ev.entity_id.slice(0, 12)})
                  </td>
                  <td data-label="Hash Encadeado">
                    <code>
                      {ev.prev_hash.slice(0, 10)}… → {ev.entry_hash.slice(0, 14)}…
                    </code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </ResponsiveTable>
        </div>
      ) : null}
    </div>
  );
}
