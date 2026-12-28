"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ClearableInput from "@/components/ClearableInput";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import SuspendedNotice from "@/components/SuspendedNotice";
import { CandidateEnrollmentGuideBus } from "@/domain/ui/CandidateEnrollmentGuideBus";
import {
  SystemNotice,
  TransientUrlParamsCleaner,
} from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

export interface ProtocoloPublicoResumo {
  protocolo: string;
  certame_codigo: string;
  cargo_codigo: string;
  candidato_nome: string;
  cpf_mascarado: string;
  modalidade_solicitada: string;
  status: string;
  cci_sha256: string;
}

interface ConsultaProtocoloCardProps {
  initialProtocolo?: string;
  initialResultado?: ProtocoloPublicoResumo | null;
  hasEnrollmentIntent?: boolean;
}

export default function ConsultaProtocoloCard({
  initialProtocolo = "",
  initialResultado = null,
  hasEnrollmentIntent = false,
}: ConsultaProtocoloCardProps) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const [protocoloInput, setProtocoloInput] = useState(() =>
    hasEnrollmentIntent && !initialResultado ? "" : initialProtocolo
  );
  const [resultado, setResultado] = useState<ProtocoloPublicoResumo | null>(initialResultado);

  const [notice, setNotice] = useState<SystemNotice | null>(() => {
    const cleanInit = initialProtocolo.trim();
    if (!cleanInit) return null;
    if (hasEnrollmentIntent) {
      return null;
    }
    if (initialResultado) {
      return SystemNotice.success(
        `Protocolo ${initialResultado.protocolo} • Candidato: ${initialResultado.candidato_nome} (${initialResultado.cpf_mascarado}) • Cargo: ${initialResultado.cargo_codigo} • Situação: ${initialResultado.status}.`,
        { title: "Protocolo de inscrição localizado" }
      );
    }
    return SystemNotice.error(
      `Nenhum registro foi encontrado para o protocolo "${cleanInit}".`,
      {
        title: "Protocolo não localizado",
        guidance:
          "Confira se digitou o código completo com letras, números e hifens exatamente como consta no seu comprovante.",
        targetFieldLabel: "Número do Protocolo de Inscrição",
      }
    );
  });

  // Higieniza imediatamente qualquer `?protocolo=...` inválido ou sobreposto por `?inscrever=...`
  useEffect(() => {
    if (initialProtocolo.trim() && (!initialResultado || hasEnrollmentIntent)) {
      TransientUrlParamsCleaner.removeParams(["protocolo"]);
    }
  }, [initialProtocolo, initialResultado, hasEnrollmentIntent]);

  // Limpeza cruzada ao iniciar fluxo de inscrição ("Cadastrar / Entrar para se Inscrever")
  useEffect(() => {
    return CandidateEnrollmentGuideBus.subscribe(() => {
      TransientUrlParamsCleaner.removeParams(["protocolo"]);
      setNotice(null);
      setResultado((prev) => {
        if (!prev) {
          setProtocoloInput("");
        }
        return prev;
      });
    });
  }, []);

  function limparConsultaCompleta() {
    setProtocoloInput("");
    setResultado(null);
    setNotice(null);
    TransientUrlParamsCleaner.removeParams(["protocolo"]);
  }

  function handleInputChange(nextRaw: string) {
    const upper = nextRaw.toUpperCase();
    setProtocoloInput(upper);
    if (!upper.trim()) {
      setResultado(null);
      setNotice(null);
      TransientUrlParamsCleaner.removeParams(["protocolo"]);
    }
  }

  function handleDismissNotice() {
    TransientUrlParamsCleaner.removeParams(["protocolo"]);
    setNotice(null);
  }

  async function handleConsultar(e: FormEvent) {
    e.preventDefault();
    setNotice(null);

    const codigoNormalizado = protocoloInput.trim().toUpperCase();
    setProtocoloInput(codigoNormalizado);

    if (!codigoNormalizado) {
      setResultado(null);
      TransientUrlParamsCleaner.removeParams(["protocolo"]);
      setNotice(
        SystemNotice.error(
          "Informe o número do protocolo de inscrição antes de verificar a situação.",
          {
            title: "Protocolo não informado",
            guidance:
              "Digite ou cole o código completo do protocolo gerado no ato da sua inscrição (ex.: INSC-PMBL-002-2026-...).",
            targetFieldLabel: "Número do Protocolo de Inscrição",
          }
        )
      );
      return;
    }

    await runAction(
      "consultar-protocolo",
      `Consultando situação do protocolo ${codigoNormalizado}`,
      async () => {
        try {
          const resp = await fetch(
            `/api/candidato/protocolo/${encodeURIComponent(codigoNormalizado)}`,
            { cache: "no-store" }
          );
          const data = await resp.json();

          if (!resp.ok) {
            TransientUrlParamsCleaner.removeParams(["protocolo"]);
            setResultado(null);
            setNotice(
              SystemNotice.error(
                data?.detail ||
                  `Nenhum registro foi encontrado para o protocolo "${codigoNormalizado}".`,
                {
                  title: "Protocolo não localizado",
                  guidance:
                    "Confira se digitou o código completo com letras, números e hifens exatamente como consta no seu comprovante, ou clique em 'Limpar Campo' para iniciar nova consulta.",
                  targetFieldLabel: "Número do Protocolo de Inscrição",
                  secondaryAction: {
                    label: "Limpar Campo de Protocolo",
                    onClick: limparConsultaCompleta,
                  },
                }
              )
            );
            return false;
          }

          const localizado = data as ProtocoloPublicoResumo;
          setResultado(localizado);
          TransientUrlParamsCleaner.setAndClean({
            set: { protocolo: codigoNormalizado },
          });
          setNotice(
            SystemNotice.success(
              `Protocolo ${localizado.protocolo} • Candidato: ${localizado.candidato_nome} (${localizado.cpf_mascarado}) • Cargo: ${localizado.cargo_codigo} • Situação: ${localizado.status}.`,
              {
                title: "Protocolo de inscrição localizado",
              }
            )
          );
          return true;
        } catch {
          TransientUrlParamsCleaner.removeParams(["protocolo"]);
          setResultado(null);
          setNotice(
            SystemNotice.error(
              "Não foi possível conectar ao servidor para consultar o protocolo.",
              {
                title: "Falha de comunicação na consulta",
              }
            )
          );
          return false;
        }
      }
    );
  }

  const temConteudoParaLimpar = protocoloInput.length > 0 || resultado !== null;

  return (
    <section className="section-block" aria-labelledby="consulta-protocolo-heading">
      <ProcessingNoticeBar state={opState} />
      <SuspendedNotice notice={notice} onDismiss={handleDismissNotice} />

      <div className="card">
        <h2 id="consulta-protocolo-heading" style={{ marginTop: 0 }}>
          Consulta Rápida de Comprovante por Protocolo
        </h2>
        <form onSubmit={handleConsultar} noValidate>
          <div className="form-field">
            <label htmlFor="campo-protocolo" className="form-label">
              Número do Protocolo de Inscrição
            </label>
            <ClearableInput
              id="campo-protocolo"
              name="protocolo"
              type="text"
              value={protocoloInput}
              disabled={isBusy}
              onValueChange={handleInputChange}
              onClear={limparConsultaCompleta}
              clearLabel="Limpar número do protocolo"
              autoComplete="off"
              wrapperStyle={{ maxWidth: "440px" }}
              placeholder="Ex.: INSC-PMBL-002-2026-A1B2C3D4E5"
            />
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem", alignItems: "center" }}>
            <AsyncActionButton
              type="submit"
              className="btn-outline-brand"
              loading={isActionBusy("consultar-protocolo")}
              anyBusy={isBusy}
              loadingLabel="Consultando protocolo..."
              style={{ cursor: "pointer" }}
            >
              Verificar Situação do Protocolo
            </AsyncActionButton>

            {temConteudoParaLimpar ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={limparConsultaCompleta}
                className="btn-danger-outline"
                style={{ cursor: isBusy ? "not-allowed" : "pointer", minHeight: "42px" }}
              >
                ✕ Limpar Campo
              </button>
            ) : null}
          </div>
        </form>

        {resultado ? (
          <div
            style={{ marginTop: "1rem" }}
            role="region"
            aria-label="Resumo do protocolo consultado"
          >
            <div className="editable-item-card" style={{ marginBottom: 0 }}>
              <strong>Protocolo Localizado:</strong> <code>{resultado.protocolo}</code> •{" "}
              <strong>Candidato:</strong> {resultado.candidato_nome} (
              <code>{resultado.cpf_mascarado}</code>) • <strong>Cargo:</strong>{" "}
              {resultado.cargo_codigo} • <strong>Situação:</strong>{" "}
              <span className="badge-status">{resultado.status}</span>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
