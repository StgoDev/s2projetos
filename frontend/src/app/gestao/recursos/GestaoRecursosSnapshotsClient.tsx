"use client";

import { useState } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import ResponsiveTable from "@/components/ResponsiveTable";
import SuspendedNotice from "@/components/SuspendedNotice";
import { SystemNotice } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface CargoRef {
  id: string;
  certame_codigo: string;
  codigo: string;
  nome: string;
}

interface RecursoRow {
  id: string;
  codigo_anonimo_recurso: string;
  fase: string;
  questao_referencia: string;
  fundamentacao: string;
  status: string;
  parecer_tecnico: string;
}

interface SnapshotRow {
  id: string;
  cargo_codigo: string;
  tipo: string;
  edital_versao: int_alias;
  gabarito_versao: int_alias;
  snapshot_sha256: string;
  total_classificados: int_alias;
  created_at: string;
}

type int_alias = number;

interface Props {
  cargos: CargoRef[];
  recursos: RecursoRow[];
  snapshots: SnapshotRow[];
  roles: string[];
}

export default function GestaoRecursosSnapshotsClient({
  cargos,
  recursos,
  snapshots,
  roles,
}: Props) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const ehHomologador = roles.includes("HOMOLOGADOR");
  const podeRelatar = ehHomologador || roles.includes("AVALIADOR");

  const [cargoId, setCargoId] = useState(cargos[0]?.id || "");
  const [tipoSnapshot, setTipoSnapshot] = useState("RESULTADO_PRELIMINAR");
  const [anularQ3, setAnularQ3] = useState(false);
  const [pareceres, setPareceres] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");

  async function julgar(recursoId: string, decisao: string) {
    setErro("");
    setMsg("");
    const parecer =
      pareceres[recursoId]?.trim() ||
      "Análise técnica colegiada concluída conforme bibliografia oficial do edital.";
    await runAction(
      `recurso-${recursoId}-${decisao}`,
      `Registrando julgamento (${decisao}) do recurso`,
      async () => {
        try {
          const resp = await fetch(`/api/gestao/proxy/recursos/${recursoId}/julgar`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ decisao, parecer_tecnico: parecer }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha ao julgar recurso.");
            return false;
          }
          setMsg(`Recurso julgado com decisão: ${data.status}.`);
          return true;
        } catch {
          setErro("Erro de conexão ao julgar recurso.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function publicarGabaritoPadrao() {
    if (!cargoId) return;
    setErro("");
    setMsg("");
    await runAction(
      "publicar-gabarito",
      "Homologando nova versão do gabarito oficial",
      async () => {
        try {
          const resp = await fetch("/api/gestao/proxy/avaliacao/gabaritos", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              cargo_id: cargoId,
              elaborado_por_id: "staff:gestor.edital",
              itens: {
                "1": {
                  alternativa: "A",
                  disciplina: "ESPECIFICA",
                  pontos: "4.0000",
                  anulada: false,
                },
                "2": {
                  alternativa: "B",
                  disciplina: "PORTUGUES",
                  pontos: "4.0000",
                  anulada: false,
                },
                "3": {
                  alternativa: "C",
                  disciplina: "GERAIS",
                  pontos: "2.0000",
                  anulada: anularQ3,
                },
              },
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha ao homologar gabarito oficial.");
            return false;
          }
          setMsg(`Gabarito Oficial v${data.versao} publicado e auditado.`);
          return true;
        } catch {
          setErro("Erro de conexão ao publicar gabarito.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function gerarSnapshot() {
    if (!cargoId) return;
    setErro("");
    setMsg("");
    await runAction(
      "gerar-snapshot",
      "Calculando classificação determinística, cotas, desempate e assinatura SHA-256",
      async () => {
        try {
          const resp = await fetch("/api/gestao/proxy/avaliacao/snapshots/gerar", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              cargo_id: cargoId,
              tipo_snapshot: tipoSnapshot,
              data_corte_idade: "2026-12-31",
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha ao gerar snapshot de classificação.");
            return false;
          }
          setMsg(`Snapshot imutável gerado (${data.tipo}) — SHA-256: ${data.snapshot_sha256}`);
          return true;
        } catch {
          setErro("Erro de conexão ao gerar snapshot.");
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
            title: "Não foi possível concluir a operação em Recursos / Classificação",
          },
          successOptions: {
            title: "Operação homologada e auditada",
          },
        })}
        onDismiss={() => {
          setErro("");
          setMsg("");
        }}
      />

      {/* Seção 1: Gabarito Oficial & Geração de Snapshot Imutável */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>
          1. Gabarito Oficial &amp; Motor Determinístico de Classificação (Decimal)
        </h2>
        <div className="form-grid-12">
          <div className="form-field col-6">
            <label htmlFor="snap-cargo" className="form-label">
              Cargo Alvo *
            </label>
            <select
              id="snap-cargo"
              className="form-select"
              value={cargoId}
              onChange={(e) => setCargoId(e.target.value)}
            >
              {cargos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.certame_codigo} / {c.codigo} — {c.nome}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field col-6">
            <label htmlFor="snap-tipo" className="form-label">
              Estágio do Snapshot *
            </label>
            <select
              id="snap-tipo"
              className="form-select"
              value={tipoSnapshot}
              onChange={(e) => setTipoSnapshot(e.target.value)}
            >
              <option value="RESULTADO_PRELIMINAR">Resultado Preliminar</option>
              <option value="RESULTADO_POS_RECURSO">Resultado Pós-Recurso</option>
              <option value="HOMOLOGADO_DEFINITIVO">
                Resultado Final Homologado Definitivo (Habilita Convocação RH)
              </option>
            </select>
          </div>
        </div>

        <div className="checkbox-row" style={{ marginTop: "1rem" }}>
          <input
            id="gab-anular-q3"
            type="checkbox"
            checked={anularQ3}
            onChange={(e) => setAnularQ3(e.target.checked)}
          />
          <label htmlFor="gab-anular-q3">
            Marcar Questão 03 como <strong>ANULADA</strong> na nova versão do gabarito (pontuação
            universal apenas para candidatos presentes)
          </label>
        </div>

        {ehHomologador ? (
          <div className="form-actions-bar">
            <AsyncActionButton
              type="button"
              anyBusy={isBusy}
              loading={isActionBusy("publicar-gabarito")}
              loadingLabel="Homologando gabarito..."
              onClick={publicarGabaritoPadrao}
              className="btn-outline-brand"
            >
              Homologar Nova Versão de Gabarito
            </AsyncActionButton>
            <AsyncActionButton
              type="button"
              anyBusy={isBusy}
              loading={isActionBusy("gerar-snapshot")}
              loadingLabel="Calculando classificação..."
              onClick={gerarSnapshot}
              className="btn-solid-brand"
            >
              Gerar Snapshot Imutável (SHA-256)
            </AsyncActionButton>
          </div>
        ) : (
          <p className="form-hint">
            Apenas o papel <code>HOMOLOGADOR</code> publica gabaritos definitivos e snapshots.
          </p>
        )}
      </div>

      {/* Seção 2: Snapshots Gerados */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>2. Snapshots Imutáveis Publicados ({snapshots.length})</h2>
        {snapshots.length === 0 ? (
          <p className="form-hint">Nenhum snapshot gerado ainda.</p>
        ) : (
          <ResponsiveTable ariaLabel="Snapshots imutáveis de classificação publicados">
          <table className="data-table data-table-stacked">
            <caption>Snapshots reprodutíveis bit a bit</caption>
            <thead>
              <tr>
                <th scope="col">Cargo</th>
                <th scope="col">Tipo</th>
                <th scope="col">Edital / Gabarito</th>
                <th scope="col">Classificados</th>
                <th scope="col">Assinatura SHA-256</th>
              </tr>
            </thead>
            <tbody>
              {snapshots.map((s) => (
                <tr key={s.id}>
                  <td data-label="Cargo">{s.cargo_codigo}</td>
                  <td data-label="Tipo">
                    <span
                      className={
                        s.tipo === "HOMOLOGADO_DEFINITIVO" ? "badge-status" : "badge-warn"
                      }
                    >
                      {s.tipo}
                    </span>
                  </td>
                  <td data-label="Edital / Gabarito">
                    Edital v{s.edital_versao} / Gab. v{s.gabarito_versao}
                  </td>
                  <td data-label="Classificados">{s.total_classificados}</td>
                  <td data-label="Assinatura SHA-256">
                    <code>{s.snapshot_sha256}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </ResponsiveTable>
        )}
      </div>

      {/* Seção 3: Relatoria Cega de Recursos */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>
          3. Relatoria Desidentificada de Recursos ({recursos.length})
        </h2>
        {recursos.length === 0 ? (
          <p className="form-hint">Nenhum recurso protocolado até o momento.</p>
        ) : (
          recursos.map((r) => (
            <article
              key={r.id}
              style={{
                border: "1px solid var(--border)",
                borderRadius: "8px",
                padding: "1rem",
                marginBottom: "0.85rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                <strong>
                  Token Cego: <code>{r.codigo_anonimo_recurso}</code> ({r.fase} —{" "}
                  {r.questao_referencia})
                </strong>
                <span className="badge-warn">{r.status}</span>
              </div>
              <p style={{ margin: "0.5rem 0" }}>{r.fundamentacao}</p>

              {r.status === "PROTOCOLADO" && podeRelatar ? (
                <div>
                  <input
                    type="text"
                    aria-label={`Parecer técnico para ${r.codigo_anonimo_recurso}`}
                    className="form-input"
                    placeholder="Digite o parecer técnico motivado..."
                    value={pareceres[r.id] || ""}
                    onChange={(e) =>
                      setPareceres((prev) => ({ ...prev, [r.id]: e.target.value }))
                    }
                  />
                  <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
                    <AsyncActionButton
                      type="button"
                      anyBusy={isBusy}
                      loading={isActionBusy(`recurso-${r.id}-DEFERIDO`)}
                      loadingLabel="Deferindo..."
                      onClick={() => julgar(r.id, "DEFERIDO")}
                      className="btn-solid-brand"
                    >
                      Deferir
                    </AsyncActionButton>
                    <AsyncActionButton
                      type="button"
                      anyBusy={isBusy}
                      loading={isActionBusy(`recurso-${r.id}-INDEFERIDO`)}
                      loadingLabel="Indeferindo..."
                      onClick={() => julgar(r.id, "INDEFERIDO")}
                      className="btn-outline-brand"
                    >
                      Indeferir
                    </AsyncActionButton>
                  </div>
                </div>
              ) : (
                <p className="form-hint">Parecer: {r.parecer_tecnico || "Aguardando relatoria"}</p>
              )}
            </article>
          ))
        )}
      </div>
    </div>
  );
}
