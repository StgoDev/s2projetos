"use client";

import Link from "next/link";
import { useState } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import EditalVisibilityConfirmModal, {
  type EditalVisibilityTarget,
} from "@/components/EditalVisibilityConfirmModal";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import SuspendedNotice from "@/components/SuspendedNotice";
import { SystemNotice } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface EditalSsrPreviewBarProps {
  codigo: string;
  slug: string;
  titulo: string;
  orgaoSigla: string;
  numeroEdital: string;
  status: string;
  visivelExternamente: boolean;
  ocultadoMotivo: string;
  actorId: string;
  permiteAlternarVisibilidade: boolean;
  permiteHomologar: boolean;
}

/**
 * Barra exclusiva da Gestão Interna exibida no topo do `SSR Público` (`/editais/[slug]?preview=1`).
 * Permite ao operador conferir exatamente como o edital aparece para o cidadão antes de liberar
 * e acionar `✓ Liberar Edital` (ou `Tornar indisponível` por contingência) ali mesmo.
 */
export default function EditalSsrPreviewBar({
  codigo,
  slug,
  titulo,
  orgaoSigla,
  numeroEdital,
  status,
  visivelExternamente,
  ocultadoMotivo,
  actorId,
  permiteAlternarVisibilidade,
  permiteHomologar,
}: EditalSsrPreviewBarProps) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const [modalAlvo, setModalAlvo] = useState<EditalVisibilityTarget | null>(null);
  const [notice, setNotice] = useState<SystemNotice | null>(null);

  const ehRascunho = status === "RASCUNHO";
  const estaNoArParaPublico = !ehRascunho && visivelExternamente;

  function abrirAjudaPreview() {
    setNotice(
      SystemNotice.help(
        "Você está visualizando a renderização real da página pública deste edital (SSR Público).",
        {
          title: "Como funciona a Pré-Visualização e Liberação do Edital",
          guidance:
            "1) Enquanto o selo indicar 'INDISPONÍVEL AO PÚBLICO EXTERNO', apenas operadores autenticados na Gestão Interna enxergam esta prévia — visitantes externos recebem erro 404. 2) Confira abaixo o título, PDF, cargos, taxas e cronograma exatamente como o candidato verá. 3) Estando tudo correto, clique em '✓ Liberar Edital' para disponibilizá-lo imediatamente (ou em 'Tornar indisponível' caso precise suspender a exibição externa por contingência).",
        }
      )
    );
  }

  async function executarAlteracaoVisibilidade(params: {
    target: EditalVisibilityTarget;
    motivo: string;
  }) {
    setModalAlvo(null);
    setNotice(null);

    const { target, motivo } = params;
    const actionKey = target.visivelAlvo ? "preview-liberar" : "preview-ocultar";
    const label = target.visivelAlvo
      ? `Disponibilizando edital ${target.codigo} para visualização externa no portal...`
      : `Tornando edital ${target.codigo} indisponível para visualização externa...`;

    await runAction(
      actionKey,
      label,
      async () => {
        try {
          const resp = await fetch(
            `/api/gestao/editais/${encodeURIComponent(target.codigo)}/visibilidade`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                visivel_externamente: target.visivelAlvo,
                motivo,
                homologar_se_rascunho: Boolean(target.homologarSeRascunho),
              }),
            }
          );
          const data = await resp.json();
          if (!resp.ok) {
            setNotice(
              SystemNotice.error(
                data?.detail || "Não foi possível alterar a visibilidade externa do edital.",
                { title: "Operação bloqueada nas regras de publicação" }
              )
            );
            return false;
          }

          setNotice(
            SystemNotice.success(
              target.visivelAlvo
                ? `O edital ${target.codigo} agora está LIBERADO e disponível para todos os candidatos e cidadãos no portal público!`
                : `O edital ${target.codigo} foi tornado INDISPONÍVEL para consulta externa imediatamente. Visitantes externos não possuem acesso até nova liberação.`,
              {
                title: target.visivelAlvo
                  ? "Edital liberado no portal público"
                  : "Edital indisponível ao público externo",
              }
            )
          );
          return true;
        } catch {
          setNotice(
            SystemNotice.error(
              "Falha de comunicação ao atualizar a visibilidade externa do edital."
            )
          );
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  return (
    <section
      aria-label="Barra administrativa de pré-visualização SSR e controle de liberação"
      className="card"
      style={{
        border: "1px solid var(--border)",
        borderLeft: estaNoArParaPublico ? "5px solid #14532d" : "5px solid #7f1d1d",
        background: estaNoArParaPublico ? "#f0fdf4" : "#fef2f2",
        marginBottom: "1.25rem",
      }}
    >
      <ProcessingNoticeBar state={opState} />
      <SuspendedNotice notice={notice} onDismiss={() => setNotice(null)} />
      <EditalVisibilityConfirmModal
        target={modalAlvo}
        onCancel={() => setModalAlvo(null)}
        onConfirm={executarAlteracaoVisibilidade}
      />

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.85rem",
        }}
      >
        <div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
            <span
              style={{
                display: "inline-block",
                padding: "0.24rem 0.72rem",
                borderRadius: "999px",
                fontSize: "0.78rem",
                fontWeight: 800,
                background: estaNoArParaPublico ? "#14532d" : "#7f1d1d",
                color: "#ffffff",
              }}
            >
              {estaNoArParaPublico
                ? "● DISPONÍVEL NO PORTAL PÚBLICO"
                : "⊘ INDISPONÍVEL AO PÚBLICO EXTERNO (PRÉ-VISUALIZAÇÃO SSR)"}
            </span>
            <span className="form-hint" style={{ margin: 0, fontWeight: 700 }}>
              Status normativo: <code>{status}</code> • Operador: <code>{actorId}</code>
            </span>
          </div>

          <p style={{ margin: "0.45rem 0 0", fontSize: "0.92rem", color: "var(--navy-950)" }}>
            {estaNoArParaPublico ? (
              <>
                Esta é exatamente a visão pública ativa para cidadãos e candidatos. Em caso de
                contingência, você pode tornar o edital indisponível para acesso externo
                imediatamente.
              </>
            ) : ehRascunho ? (
              <>
                <strong>Conferência antes de liberar:</strong> confira abaixo como o edital ficará
                para o usuário.{" "}
                {permiteHomologar
                  ? "Como HOMOLOGADOR, você já pode homologar e liberar o edital diretamente."
                  : "Por estar em RASCUNHO, aguarda homologação pelo perfil HOMOLOGADOR antes da liberação pública."}
              </>
            ) : (
              <>
                <strong>Edital indisponível para visualização externa:</strong> visitantes e
                candidatos não enxergam esta página no momento
                {ocultadoMotivo ? ` (Motivo: "${ocultadoMotivo}")` : ""}. Confira o conteúdo abaixo
                e clique em <strong>Liberar Edital</strong> quando desejar disponibilizá-lo no
                portal.
              </>
            )}
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.55rem" }}>
          <button type="button" className="btn-help-inline" onClick={abrirAjudaPreview}>
            <span className="btn-help-badge" aria-hidden="true">
              ?
            </span>
            <span>Ajuda da Prévia</span>
          </button>

          {!estaNoArParaPublico && permiteAlternarVisibilidade && (!ehRascunho || permiteHomologar) ? (
            <AsyncActionButton
              type="button"
              anyBusy={isBusy}
              loading={isActionBusy("preview-liberar")}
              loadingLabel="Liberando edital..."
              className="btn-solid-brand"
              style={{ background: "#14532d", borderColor: "#14532d", cursor: "pointer" }}
              onClick={() =>
                setModalAlvo({
                  codigo,
                  slug,
                  titulo,
                  orgaoSigla,
                  numeroEdital,
                  statusAtual: status,
                  visivelAlvo: true,
                  homologarSeRascunho: ehRascunho && permiteHomologar,
                })
              }
            >
              {ehRascunho && permiteHomologar
                ? "✓ Homologar e Liberar Edital"
                : "✓ Liberar Edital"}
            </AsyncActionButton>
          ) : null}

          {estaNoArParaPublico && permiteAlternarVisibilidade ? (
            <AsyncActionButton
              type="button"
              anyBusy={isBusy}
              loading={isActionBusy("preview-ocultar")}
              loadingLabel="Tornando indisponível..."
              className="btn-danger-outline"
              style={{ background: "#ffffff", cursor: "pointer" }}
              onClick={() =>
                setModalAlvo({
                  codigo,
                  slug,
                  titulo,
                  orgaoSigla,
                  numeroEdital,
                  statusAtual: status,
                  visivelAlvo: false,
                })
              }
            >
              Tornar indisponível
            </AsyncActionButton>
          ) : null}

          <Link href="/gestao/editais" className="btn-outline-brand">
            ← Voltar à Gestão de Editais
          </Link>
        </div>
      </div>
    </section>
  );
}
