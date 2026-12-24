"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import ResponsiveTable from "@/components/ResponsiveTable";

interface InscricaoRow {
  id: string;
  protocolo: string;
  certame_codigo: string;
  cargo_codigo: string;
  candidato_nome: string;
  cpf_mascarado: str_alias;
  modalidade: string;
  status: string;
  cci_emitido: boolean;
}

type str_alias = string;

interface IsencaoRow {
  id: string;
  protocolo: string;
  candidato_nome: string;
  cpf_mascarado: string;
  hipotese_legal: string;
  status: string;
}

interface ArrecadacaoRow {
  certame_codigo: string;
  certame_titulo: string;
  total_cobrancas: number;
  cobrancas_pagas: number;
  total_arrecadado: string;
}

interface Props {
  inscricoes: InscricaoRow[];
  isencoes: IsencaoRow[];
  arrecadacao: ArrecadacaoRow[];
  canJudge: boolean;
}

export default function GestaoInscricoesClient({
  inscricoes,
  isencoes,
  arrecadacao,
  canJudge,
}: Props) {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function decidirIsencao(id: string, deferido: boolean) {
    setErro("");
    setMsg("");
    setOcupado(true);
    try {
      const resp = await fetch(`/api/gestao/proxy/inscricoes/isencoes/${id}/decidir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deferido,
          parecer: deferido
            ? "Documentação comprobatória validada conforme requisitos do edital."
            : "Requisitos documentais não atendidos no prazo regulamentar.",
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErro(data?.detail || "Falha ao registrar decisão de isenção.");
        return;
      }
      setMsg(`Solicitação de isenção atualizada para ${data.status}.`);
      router.refresh();
    } finally {
      setOcupado(false);
    }
  }

  async function enfileirarCci(certameCodigo: string) {
    setErro("");
    setMsg("");
    setOcupado(true);
    try {
      const resp = await fetch(`/api/gestao/proxy/inscricoes/emitir-cci/${certameCodigo}`, {
        method: "POST",
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErro(data?.detail || "Falha ao enfileirar emissão de CCI.");
        return;
      }
      setMsg(`Worker Celery acionado: ${data.enfileirados} cartões CCI enfileirados.`);
      router.refresh();
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div>
      {erro ? (
        <div className="alert-error" role="alert">
          {erro}
        </div>
      ) : null}
      {msg ? (
        <div className="alert-success" role="status">
          {msg}
        </div>
      ) : null}

      {/* Conciliação Financeira por Certame */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Conciliação Financeira Segregada por Certame (Decimal)</h2>
        <ResponsiveTable ariaLabel="Conciliação financeira por certame">
        <table className="data-table data-table-stacked">
          <caption>Arrecadação idempotente consolidada e disparo de Cartão CCI</caption>
          <thead>
            <tr>
              <th scope="col">Certame</th>
              <th scope="col">Cobranças Geradas</th>
              <th scope="col">Pagas</th>
              <th scope="col">Total Arrecadado (R$)</th>
              <th scope="col">Ação Assíncrona (Celery)</th>
            </tr>
          </thead>
          <tbody>
            {arrecadacao.map((ar) => (
              <tr key={ar.certame_codigo}>
                <td data-label="Certame">
                  <strong>{ar.certame_codigo}</strong> — {ar.certame_titulo}
                </td>
                <td data-label="Cobranças Geradas">{ar.total_cobrancas}</td>
                <td data-label="Pagas">{ar.cobrancas_pagas}</td>
                <td data-label="Total Arrecadado (R$)">
                  <strong>R$ {ar.total_arrecadado}</strong>
                </td>
                <td data-label="Ação Assíncrona (Celery)">
                  {canJudge ? (
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => enfileirarCci(ar.certame_codigo)}
                      className="btn-outline-brand"
                    >
                      Emitir Lote CCI (Celery)
                    </button>
                  ) : (
                    <span>Somente leitura</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </ResponsiveTable>
      </div>

      {/* Fila de Julgamento de Isenções */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Triagem de Solicitações de Isenção de Taxa</h2>
        {isencoes.length === 0 ? (
          <p className="form-hint">Nenhuma solicitação de isenção registrada no momento.</p>
        ) : (
          <ResponsiveTable ariaLabel="Solicitações de isenção de taxa">
          <table className="data-table data-table-stacked">
            <caption>Pedidos de isenção com CPF mascarado (LGPD)</caption>
            <thead>
              <tr>
                <th scope="col">Protocolo</th>
                <th scope="col">Candidato (CPF Mascarado)</th>
                <th scope="col">Hipótese Legal</th>
                <th scope="col">Status</th>
                <th scope="col">Decisão</th>
              </tr>
            </thead>
            <tbody>
              {isencoes.map((iso) => (
                <tr key={iso.id}>
                  <td data-label="Protocolo">
                    <code>{iso.protocolo}</code>
                  </td>
                  <td data-label="Candidato (CPF Mascarado)">
                    {iso.candidato_nome} (<code>{iso.cpf_mascarado}</code>)
                  </td>
                  <td data-label="Hipótese Legal">{iso.hipotese_legal}</td>
                  <td data-label="Status">{iso.status}</td>
                  <td data-label="Decisão">
                    {canJudge && iso.status === "PENDENTE" ? (
                      <div style={{ display: "flex", gap: "0.4rem" }}>
                        <button
                          type="button"
                          disabled={ocupado}
                          onClick={() => decidirIsencao(iso.id, true)}
                          className="btn-solid-brand"
                        >
                          Deferir
                        </button>
                        <button
                          type="button"
                          disabled={ocupado}
                          onClick={() => decidirIsencao(iso.id, false)}
                          className="btn-outline-brand"
                        >
                          Indeferir
                        </button>
                      </div>
                    ) : (
                      <span>Concluído / Leitura</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </ResponsiveTable>
        )}
      </div>

      {/* Listagem Geral de Inscrições */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Inscrições Registradas ({inscricoes.length})</h2>
        {inscricoes.length === 0 ? (
          <p className="form-hint">Nenhuma inscrição registrada até o momento.</p>
        ) : (
          <ResponsiveTable ariaLabel="Lista de inscrições registradas">
          <table className="data-table data-table-stacked">
            <caption>Inscrições com proteção de PII</caption>
            <thead>
              <tr>
                <th scope="col">Protocolo</th>
                <th scope="col">Certame / Cargo</th>
                <th scope="col">Candidato</th>
                <th scope="col">Modalidade</th>
                <th scope="col">Situação</th>
                <th scope="col">CCI</th>
              </tr>
            </thead>
            <tbody>
              {inscricoes.map((i) => (
                <tr key={i.id}>
                  <td data-label="Protocolo">
                    <code>{i.protocolo}</code>
                  </td>
                  <td data-label="Certame / Cargo">
                    {i.certame_codigo} / {i.cargo_codigo}
                  </td>
                  <td data-label="Candidato">
                    {i.candidato_nome} (<code>{i.cpf_mascarado}</code>)
                  </td>
                  <td data-label="Modalidade">{i.modalidade}</td>
                  <td data-label="Situação">
                    <span className={i.status === "CONFIRMADA" ? "badge-status" : "badge-warn"}>
                      {i.status}
                    </span>
                  </td>
                  <td data-label="CCI">{i.cci_emitido ? "Emitido" : "Pendente"}</td>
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
