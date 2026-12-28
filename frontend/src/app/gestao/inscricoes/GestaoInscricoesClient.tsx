"use client";

import { useState } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import ResponsiveTable from "@/components/ResponsiveTable";
import SuspendedNotice from "@/components/SuspendedNotice";
import { SystemNotice } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface InscricaoRow {
  id: string;
  protocolo: string;
  certame_codigo: string;
  cargo_codigo: string;
  candidato_nome: string;
  cpf_mascarado: string;
  modalidade: string;
  status: string;
  comprovante_pendente?: boolean;
  cci_emitido: boolean;
}

interface ComprovantePendenteRow {
  inscricao_id: string;
  documento_id: string;
  protocolo: string;
  certame_codigo: string;
  cargo_codigo: string;
  candidato_nome: string;
  cpf_mascarado: string;
  nosso_numero: string;
  metodo_pagamento: string;
  valor_nominal: string;
  content_type: string;
  tamanho_bytes: number;
  arquivo_sha256: string;
  enviado_em: string;
}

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
  comprovantesPendentes: ComprovantePendenteRow[];
  isencoes: IsencaoRow[];
  arrecadacao: ArrecadacaoRow[];
  canJudge: boolean;
  canReconcileFinance: boolean;
}

export default function GestaoInscricoesClient({
  inscricoes,
  comprovantesPendentes,
  isencoes,
  arrecadacao,
  canJudge,
  canReconcileFinance,
}: Props) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");
  const [ajudaNotice, setAjudaNotice] = useState<SystemNotice | null>(null);

  function abrirAjudaConciliacao() {
    setAjudaNotice(
      SystemNotice.help(
        "Nesta fila aparecem os comprovantes enviados pelos candidatos que estão com inscrição aguardando baixa financeira.",
        {
          title: "Como conferir e baixar comprovantes de pagamento",
          guidance:
            "1) Clique em 'Ver Comprovante' para abrir o PDF/imagem enviado pelo candidato em nova aba. 2) Confira se o pagamento foi efetivado (e não apenas agendado), o valor da taxa e o Nosso Número. 3) Clique em 'Confirmar Pagamento' para homologar a inscrição ou em 'Recusar' informando o motivo para que o candidato envie novo comprovante.",
        }
      )
    );
  }
  const [recusaAlvo, setRecusaAlvo] = useState<ComprovantePendenteRow | null>(null);
  const [motivoRecusa, setMotivoRecusa] = useState(
    "Comprovante ilegível ou correspondente a mero agendamento não efetivado."
  );

  async function aprovarPagamentoComprovante(comp: ComprovantePendenteRow) {
    setErro("");
    setMsg("");
    await runAction(
      `aprovar-pag-${comp.inscricao_id}`,
      `Confirmando baixa financeira de R$ ${comp.valor_nominal} para o protocolo ${comp.protocolo}`,
      async () => {
        try {
          const resp = await fetch(
            `/api/gestao/proxy/inscricoes/${encodeURIComponent(comp.inscricao_id)}/decidir-pagamento`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                aprovar: true,
                observacao: "Pagamento conferido e homologado pela equipe financeira.",
              }),
            }
          );
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Não foi possível confirmar a baixa do pagamento.");
            return false;
          }
          setMsg(
            `Pagamento de R$ ${comp.valor_nominal} homologado! Inscrição ${comp.protocolo} atualizada para CONFIRMADA.`
          );
          return true;
        } catch {
          setErro("Erro de conexão ao registrar baixa financeira.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function confirmarRecusaComprovante() {
    if (!recusaAlvo) return;
    const alvo = recusaAlvo;
    const obs = motivoRecusa.trim();
    if (obs.length < 8) {
      setErro("Informe um motivo com pelo menos 8 caracteres para orientar o candidato.");
      return;
    }

    setErro("");
    setMsg("");
    setRecusaAlvo(null);

    await runAction(
      `recusar-pag-${alvo.inscricao_id}`,
      `Arquivando comprovante recusado e notificando no protocolo ${alvo.protocolo}`,
      async () => {
        try {
          const resp = await fetch(
            `/api/gestao/proxy/inscricoes/${encodeURIComponent(alvo.inscricao_id)}/decidir-pagamento`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                aprovar: false,
                observacao: obs,
              }),
            }
          );
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Não foi possível registrar a recusa do comprovante.");
            return false;
          }
          setMsg(
            `Comprovante do protocolo ${alvo.protocolo} arquivado com motivo registrado. A inscrição permanece AGUARDANDO_PAGAMENTO para reenvio.`
          );
          return true;
        } catch {
          setErro("Erro de conexão ao recusar comprovante.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function decidirIsencao(id: string, deferido: boolean) {
    setErro("");
    setMsg("");
    await runAction(
      `isencao-${id}-${deferido ? "sim" : "nao"}`,
      deferido
        ? "Registrando deferimento da solicitação de isenção"
        : "Registrando indeferimento da solicitação de isenção",
      async () => {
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
            return false;
          }
          setMsg(`Solicitação de isenção atualizada para ${data.status}.`);
          return true;
        } catch {
          setErro("Erro de conexão ao registrar decisão.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function enfileirarCci(certameCodigo: string) {
    setErro("");
    setMsg("");
    await runAction(
      `cci-${certameCodigo}`,
      `Enfileirando geração de cartões CCI do certame ${certameCodigo}`,
      async () => {
        try {
          const resp = await fetch(`/api/gestao/proxy/inscricoes/emitir-cci/${certameCodigo}`, {
            method: "POST",
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha ao enfileirar emissão de CCI.");
            return false;
          }
          setMsg(`Fila assíncrona acionada: ${data.enfileirados} cartões CCI enfileirados.`);
          return true;
        } catch {
          setErro("Erro de conexão ao enfileirar lote de CCI.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  return (
    <div>
      {/* Modal Acessível de Confirmação Explícita para Arquivar/Recusar Comprovante (Regra 05) */}
      {recusaAlvo ? (
        <div
          className="confirm-modal-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="recusa-comp-title"
          aria-describedby="recusa-comp-desc"
        >
          <div className="confirm-modal-box">
            <h2 id="recusa-comp-title" style={{ marginTop: 0, color: "#991b1b" }}>
              Confirmar Recusa e Arquivamento deste Comprovante?
            </h2>
            <p id="recusa-comp-desc" style={{ margin: "0.4rem 0 0" }}>
              O comprovante abaixo será arquivado na trilha de auditoria e o candidato poderá enviar
              um novo arquivo válido na Área do Candidato:
            </p>
            <div className="confirm-modal-target">
              <div>
                <strong>Protocolo:</strong> <code>{recusaAlvo.protocolo}</code> ({recusaAlvo.certame_codigo} /{" "}
                {recusaAlvo.cargo_codigo})
              </div>
              <div>
                <strong>Candidato:</strong> {recusaAlvo.candidato_nome} (<code>{recusaAlvo.cpf_mascarado}</code>)
              </div>
              <div>
                <strong>Valor Nominal:</strong> R$ {recusaAlvo.valor_nominal} •{" "}
                <strong>SHA-256:</strong> <code>{recusaAlvo.arquivo_sha256.slice(0, 18)}...</code>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="motivo-recusa-input" className="form-label">
                Motivo da Recusa (exibido ao candidato para orientação) *
              </label>
              <input
                id="motivo-recusa-input"
                type="text"
                className="form-input"
                value={motivoRecusa}
                onChange={(e) => setMotivoRecusa(e.target.value)}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.65rem" }}>
              <button
                type="button"
                className="btn-outline-brand"
                autoFocus
                onClick={() => setRecusaAlvo(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn-danger-solid"
                onClick={confirmarRecusaComprovante}
              >
                Confirmar Recusa do Comprovante
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ProcessingNoticeBar state={opState} />

      <SuspendedNotice
        notice={
          SystemNotice.fromErrorOrSuccess({
            error: erro,
            success: msg,
            errorOptions: {
              title: "Não foi possível concluir a operação financeira/inscrição",
            },
            successOptions: {
              title: "Ato de inscrição / financeiro registrado",
            },
          }) || ajudaNotice
        }
        onDismiss={() => {
          setErro("");
          setMsg("");
          setAjudaNotice(null);
        }}
      />

      {/* Fila Prioritária: Conferência de Comprovantes de Pagamento Enviados pelos Candidatos */}
      <div className="card" style={{ borderLeft: "4px solid var(--primary)" }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.65rem",
            marginBottom: "0.35rem",
          }}
        >
          <h2 style={{ margin: 0 }}>
            Conferência de Comprovantes de Pagamento Enviados ({comprovantesPendentes.length})
          </h2>
          <button
            type="button"
            className="btn-help-inline"
            onClick={abrirAjudaConciliacao}
          >
            <span className="btn-help-badge" aria-hidden="true">
              ?
            </span>
            <span>Ajuda da conferência</span>
          </button>
        </div>
        <p className="form-hint" style={{ marginTop: 0, marginBottom: "0.85rem" }}>
          Abra o comprovante enviado pelo candidato para conferir autenticidade, valor e Nosso
          Número antes de homologar a baixa financeira.
        </p>

        {comprovantesPendentes.length === 0 ? (
          <p className="form-hint" style={{ margin: 0 }}>
            Nenhum comprovante de pagamento aguardando conferência manual neste momento.
          </p>
        ) : (
          <ResponsiveTable ariaLabel="Fila de conferência de comprovantes de pagamento">
            <table className="data-table data-table-stacked">
              <caption>Comprovantes enviados pelos candidatos no cofre privado s2-docs-private</caption>
              <thead>
                <tr>
                  <th scope="col">Protocolo / Cargo</th>
                  <th scope="col">Candidato</th>
                  <th scope="col">Cobrança &amp; Valor</th>
                  <th scope="col">Arquivo Enviado</th>
                  <th scope="col">Conferência &amp; Baixa</th>
                </tr>
              </thead>
              <tbody>
                {comprovantesPendentes.map((comp) => {
                  const formato =
                    comp.content_type === "application/pdf"
                      ? "PDF"
                      : comp.content_type === "image/png"
                        ? "PNG"
                        : "JPEG";
                  return (
                    <tr key={comp.documento_id}>
                      <td data-label="Protocolo / Cargo">
                        <code>{comp.protocolo}</code>
                        <div className="form-hint">
                          {comp.certame_codigo} / <strong>{comp.cargo_codigo}</strong>
                        </div>
                      </td>
                      <td data-label="Candidato">
                        <strong>{comp.candidato_nome}</strong>
                        <div className="form-hint">
                          CPF: <code>{comp.cpf_mascarado}</code>
                        </div>
                      </td>
                      <td data-label="Cobrança & Valor">
                        <strong>R$ {comp.valor_nominal}</strong> ({comp.metodo_pagamento})
                        <div className="form-hint">
                          Nosso Nº: <code>{comp.nosso_numero}</code>
                        </div>
                      </td>
                      <td data-label="Arquivo Enviado">
                        <a
                          href={`/api/gestao/inscricoes/documentos/${encodeURIComponent(
                            comp.documento_id
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-outline-brand"
                        >
                          Ver Comprovante ({formato}) ↗
                        </a>
                        <div className="form-hint" style={{ marginTop: "0.25rem" }}>
                          {Math.max(1, Math.round(comp.tamanho_bytes / 1024))} KB •{" "}
                          <code>{comp.arquivo_sha256.slice(0, 12)}...</code>
                        </div>
                      </td>
                      <td data-label="Conferência & Baixa">
                        {canReconcileFinance ? (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                            <AsyncActionButton
                              type="button"
                              anyBusy={isBusy}
                              loading={isActionBusy(`aprovar-pag-${comp.inscricao_id}`)}
                              loadingLabel="Confirmando baixa..."
                              onClick={() => aprovarPagamentoComprovante(comp)}
                              className="btn-solid-brand"
                            >
                              Confirmar Pagamento
                            </AsyncActionButton>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setRecusaAlvo(comp)}
                              className="btn-danger-outline"
                            >
                              Recusar
                            </button>
                          </div>
                        ) : (
                          <span>Somente leitura</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ResponsiveTable>
        )}
      </div>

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
                      <AsyncActionButton
                        type="button"
                        anyBusy={isBusy}
                        loading={isActionBusy(`cci-${ar.certame_codigo}`)}
                        loadingLabel="Enfileirando lote..."
                        onClick={() => enfileirarCci(ar.certame_codigo)}
                        className="btn-outline-brand"
                      >
                        Emitir Lote CCI (Celery)
                      </AsyncActionButton>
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
                          <AsyncActionButton
                            type="button"
                            anyBusy={isBusy}
                            loading={isActionBusy(`isencao-${iso.id}-sim`)}
                            loadingLabel="Deferindo..."
                            onClick={() => decidirIsencao(iso.id, true)}
                            className="btn-solid-brand"
                          >
                            Deferir
                          </AsyncActionButton>
                          <AsyncActionButton
                            type="button"
                            anyBusy={isBusy}
                            loading={isActionBusy(`isencao-${iso.id}-nao`)}
                            loadingLabel="Indeferindo..."
                            onClick={() => decidirIsencao(iso.id, false)}
                            className="btn-outline-brand"
                          >
                            Indeferir
                          </AsyncActionButton>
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
                        {i.comprovante_pendente
                          ? "COMPROVANTE EM ANÁLISE"
                          : i.status}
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
