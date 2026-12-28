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

interface BlindItem {
  cargo_id: string;
  cargo_codigo: string;
  codigo_anonimo: string;
  aberto: boolean;
  nota_lancada: boolean;
  nota_discursiva: string;
  nota_titulos: string;
}

interface Props {
  cargos: CargoRef[];
  itens: BlindItem[];
  roles: string[];
}

export default function CorrecaoCegaClient({ cargos, itens, roles }: Props) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const ehAvaliador = roles.includes("AVALIADOR");
  const ehGestor = roles.includes("GESTOR_EDITAL");
  const ehHomologador = roles.includes("HOMOLOGADOR");

  const [notasTemp, setNotasTemp] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");

  async function gerarMalote(cargoId: string) {
    setErro("");
    setMsg("");
    await runAction(
      `malote-${cargoId}`,
      "Gerando envelopes desidentificados para correção às cegas",
      async () => {
        try {
          const resp = await fetch(
            `/api/gestao/proxy/avaliacao/correcao-cega/gerar-malote/${cargoId}`,
            { method: "POST" }
          );
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Não foi possível gerar tokens do malote cego.");
            return false;
          }
          setMsg(`Malote atualizado: ${data.novos_envelopes} novos envelopes desidentificados.`);
          return true;
        } catch {
          setErro("Erro de conexão ao gerar malote.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function salvarNota(codigoAnonimo: string, padraoAtual: string) {
    setErro("");
    setMsg("");
    const valor = notasTemp[codigoAnonimo] ?? padraoAtual;
    await runAction(
      `nota-${codigoAnonimo}`,
      `Salvando nota do envelope ${codigoAnonimo}`,
      async () => {
        try {
          const resp = await fetch("/api/gestao/proxy/avaliacao/correcao-cega/lancar-nota", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              codigo_anonimo: codigoAnonimo,
              nota_discursiva: valor,
              nota_titulos: "0.0000",
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha ao lançar nota desidentificada.");
            return false;
          }
          setMsg(`Nota registrada para o token ${data.codigo_anonimo}.`);
          return true;
        } catch {
          setErro("Erro de conexão ao salvar nota.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function abrirEnvelopes(cargoId: string) {
    setErro("");
    setMsg("");
    await runAction(
      `abrir-${cargoId}`,
      "Homologando abertura formal dos envelopes cegos",
      async () => {
        try {
          const resp = await fetch(
            `/api/gestao/proxy/avaliacao/correcao-cega/abrir-envelopes/${cargoId}`,
            { method: "POST" }
          );
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Abertura bloqueada pelas regras de custódia/SoD.");
            return false;
          }
          setMsg(
            `Ato BLIND_ENVELOPE_OPENED homologado: ${data.envelopes_abertos} envelopes abertos.`
          );
          return true;
        } catch {
          setErro("Erro de conexão ao abrir envelopes.");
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
            title: "Operação bloqueada na Correção às Cegas",
          },
          successOptions: {
            title: "Ato registrado na Correção às Cegas",
          },
        })}
        onDismiss={() => {
          setErro("");
          setMsg("");
        }}
      />

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Custódia de Malotes por Cargo</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem" }}>
          {cargos.map((c) => (
            <div
              key={c.id}
              style={{
                border: "1px solid var(--border)",
                borderRadius: "8px",
                padding: "0.75rem 1rem",
                background: "var(--bg-alt)",
              }}
            >
              <strong>
                {c.certame_codigo} / {c.codigo}
              </strong>{" "}
              — {c.nome}
              <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
                {ehGestor ? (
                  <AsyncActionButton
                    type="button"
                    anyBusy={isBusy}
                    loading={isActionBusy(`malote-${c.id}`)}
                    loadingLabel="Gerando envelopes..."
                    onClick={() => gerarMalote(c.id)}
                    className="btn-outline-brand"
                  >
                    Gerar Envelopes Cegos
                  </AsyncActionButton>
                ) : null}
                {ehHomologador ? (
                  <AsyncActionButton
                    type="button"
                    anyBusy={isBusy}
                    loading={isActionBusy(`abrir-${c.id}`)}
                    loadingLabel="Abrindo envelopes..."
                    onClick={() => abrirEnvelopes(c.id)}
                    className="btn-solid-brand"
                  >
                    Assinar Abertura de Envelopes
                  </AsyncActionButton>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Grade Desidentificada de Lançamento ({itens.length})</h2>
        {itens.length === 0 ? (
          <p className="form-hint">
            Nenhum envelope cego ativo. Após confirmar inscrições, gere os envelopes com o perfil{" "}
            <code>GESTOR_EDITAL</code>.
          </p>
        ) : (
          <ResponsiveTable ariaLabel="Grade desidentificada de lançamento de notas">
          <table className="data-table data-table-stacked">
            <caption>Lote estritamente identificado por codigo_anonimo</caption>
            <thead>
              <tr>
                <th scope="col">Cargo</th>
                <th scope="col">Token Desidentificado (codigo_anonimo)</th>
                <th scope="col">Custódia</th>
                <th scope="col">Nota Discursiva (Decimal)</th>
                <th scope="col">Ação</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((item) => (
                <tr key={item.codigo_anonimo}>
                  <td data-label="Cargo">{item.cargo_codigo}</td>
                  <td data-label="Token Desidentificado">
                    <code>{item.codigo_anonimo}</code>
                  </td>
                  <td data-label="Custódia">
                    {item.aberto ? "Envelope Aberto" : "Fechado (Cego)"}
                  </td>
                  <td data-label="Nota Discursiva (Decimal)">
                    {ehAvaliador && !item.aberto ? (
                      <input
                        type="text"
                        aria-label={`Nota para ${item.codigo_anonimo}`}
                        className="form-input"
                        style={{ maxWidth: "140px", minHeight: "38px" }}
                        value={notasTemp[item.codigo_anonimo] ?? item.nota_discursiva}
                        onChange={(e) =>
                          setNotasTemp((prev) => ({
                            ...prev,
                            [item.codigo_anonimo]: e.target.value,
                          }))
                        }
                      />
                    ) : (
                      <strong>{item.nota_discursiva}</strong>
                    )}
                  </td>
                  <td data-label="Ação">
                    {ehAvaliador && !item.aberto ? (
                      <AsyncActionButton
                        type="button"
                        anyBusy={isBusy}
                        loading={isActionBusy(`nota-${item.codigo_anonimo}`)}
                        loadingLabel="Salvando..."
                        onClick={() => salvarNota(item.codigo_anonimo, item.nota_discursiva)}
                        className="btn-solid-brand"
                      >
                        Salvar Nota
                      </AsyncActionButton>
                    ) : (
                      <span>{item.nota_lancada ? "Registrada" : "Pendente"}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </ResponsiveTable>
        )}
      </div>
    </div>
  );
}
