"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import SuspendedNotice from "@/components/SuspendedNotice";
import { SystemNotice } from "@/domain/ui/SystemNotice";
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
}

export default function ConsultaProtocoloCard({
  initialProtocolo = "",
  initialResultado = null,
}: ConsultaProtocoloCardProps) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const [protocoloInput, setProtocoloInput] = useState(initialProtocolo);
  const [resultado, setResultado] = useState<ProtocoloPublicoResumo | null>(initialResultado);

  const [notice, setNotice] = useState<SystemNotice | null>(() => {
    const cleanInit = initialProtocolo.trim();
    if (!cleanInit) return null;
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

  async function handleConsultar(e: FormEvent) {
    e.preventDefault();
    setNotice(null);

    const codigoNormalizado = protocoloInput.trim().toUpperCase();
    setProtocoloInput(codigoNormalizado);

    if (!codigoNormalizado) {
      setResultado(null);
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

          // Atualiza a query na barra de endereços sem recarregar a página e sem mover a rolagem
          if (typeof window !== "undefined") {
            const url = new URL(window.location.href);
            url.searchParams.set("protocolo", codigoNormalizado);
            window.history.replaceState(window.history.state, "", url.toString());
          }

          if (!resp.ok) {
            setResultado(null);
            setNotice(
              SystemNotice.error(
                data?.detail ||
                  `Nenhum registro foi encontrado para o protocolo "${codigoNormalizado}".`,
                {
                  title: "Protocolo não localizado",
                  guidance:
                    "Confira se digitou o código completo com letras, números e hifens exatamente como consta no seu comprovante.",
                  targetFieldLabel: "Número do Protocolo de Inscrição",
                }
              )
            );
            return false;
          }

          const localizado = data as ProtocoloPublicoResumo;
          setResultado(localizado);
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

  return (
    <section className="section-block" aria-labelledby="consulta-protocolo-heading">
      <ProcessingNoticeBar state={opState} />
      <SuspendedNotice notice={notice} onDismiss={() => setNotice(null)} />

      <div className="card">
        <h2 id="consulta-protocolo-heading" style={{ marginTop: 0 }}>
          Consulta Rápida de Comprovante por Protocolo
        </h2>
        <form onSubmit={handleConsultar} noValidate>
          <div className="form-field">
            <label htmlFor="campo-protocolo" className="form-label">
              Número do Protocolo de Inscrição
            </label>
            <input
              id="campo-protocolo"
              name="protocolo"
              type="text"
              value={protocoloInput}
              onChange={(e) => setProtocoloInput(e.target.value.toUpperCase())}
              autoComplete="off"
              className="form-input"
              style={{ maxWidth: "440px" }}
              placeholder="Ex.: INSC-PMBL-002-2026-A1B2C3D4E5"
            />
          </div>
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
        </form>

        {resultado ? (
          <div style={{ marginTop: "1rem" }} role="status" aria-live="polite">
            <div className="alert-success" style={{ marginBottom: 0 }}>
              <strong>Protocolo Localizado:</strong> {resultado.protocolo} •{" "}
              <strong>Candidato:</strong> {resultado.candidato_nome} ({resultado.cpf_mascarado}) •{" "}
              <strong>Cargo:</strong> {resultado.cargo_codigo} • <strong>Situação:</strong>{" "}
              {resultado.status}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
