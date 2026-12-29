"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import SuspendedNotice from "@/components/SuspendedNotice";
import {
  CandidateContactAddressValidator,
  type CandidateContactAddressDraft,
} from "@/domain/candidato/CandidateContactAddressPolicy";
import { SystemNotice, TransientUrlParamsCleaner } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";
import CandidateContactAddressFields from "./CandidateContactAddressFields";

interface DadosCadastraisContatoEnderecoCardProps {
  initialData: CandidateContactAddressDraft;
  cadastroCompleto: boolean;
  forcarAvisoInicial?: boolean;
  destinoInscricaoSlug?: string;
}

export default function DadosCadastraisContatoEnderecoCard({
  initialData,
  cadastroCompleto,
  forcarAvisoInicial = false,
  destinoInscricaoSlug = "",
}: DadosCadastraisContatoEnderecoCardProps) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const [editando, setEditando] = useState(!cadastroCompleto || forcarAvisoInicial);
  const [draft, setDraft] = useState<CandidateContactAddressDraft>(initialData);
  const [notice, setNotice] = useState<SystemNotice | null>(() => {
    if (!cadastroCompleto) {
      return SystemNotice.warning(
        destinoInscricaoSlug
          ? "Para prosseguir ao formulário de inscrição do edital selecionado, preencha primeiro seu Telefone de Contato e Endereço Residencial abaixo."
          : "Seu cadastro foi criado antes da exigência de Endereço Residencial e Telefone de Contato. Como essas informações são obrigatórias para boletos registrados, locais de prova e convocações oficiais, preencha-as abaixo.",
        {
          title: "Atualização Cadastral Obrigatória: Endereço e Contato",
          guidance:
            "1) Informe seu Celular / WhatsApp com DDD e seu CEP residencial (com máscara automática). 2) Confira Logradouro, Número (ou S/N), Bairro, Cidade e UF. 3) Clique em 'Salvar Endereço e Contato'.",
          secondaryAction: {
            label: "Preencher Endereço e Contato Agora",
            primaryStyle: true,
            onClick: () => focarCampo("perfil-tel-principal"),
          },
          dismissLabel: "Entendi, vou preencher agora",
        }
      );
    }
    return null;
  });

  useEffect(() => {
    setDraft(initialData);
    if (!cadastroCompleto) {
      setEditando(true);
    }
  }, [initialData, cadastroCompleto]);

  function focarCampo(elementId: string) {
    const el = document.getElementById(elementId) as HTMLElement | null;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => {
      el.focus({ preventScroll: true });
    }, 240);
  }

  async function handleSalvar(e: FormEvent) {
    e.preventDefault();

    const check = CandidateContactAddressValidator.validate(draft, "perfil");
    if (!check.valid) {
      setNotice(
        SystemNotice.error(check.message, {
          title: "Confira seus dados de Endereço e Contato",
          targetFieldLabel: check.fieldLabel,
          secondaryAction: {
            label: "↑ Ir Direto para o Campo com Erro",
            primaryStyle: true,
            onClick: () => focarCampo(check.targetElementId),
          },
        })
      );
      return;
    }

    setDraft(check.normalized);
    const redirectAfterSave = destinoInscricaoSlug
      ? `/candidato/inscrever/${encodeURIComponent(destinoInscricaoSlug)}`
      : undefined;

    await runAction(
      "salvar-contato-endereco",
      redirectAfterSave
        ? "Salvando seu endereço e abrindo a ficha de inscrição do edital"
        : "Criptografando e salvando seu endereço residencial e contato (LGPD)",
      async () => {
        try {
          const resp = await fetch("/api/candidato/perfil/contato-endereco", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(check.normalized),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setNotice(
              SystemNotice.error(
                data?.detail || "Não foi possível salvar seus dados de endereço e contato.",
                {
                  title: "Falha ao atualizar Endereço e Contato",
                }
              )
            );
            return false;
          }

          TransientUrlParamsCleaner.removeParams(["completar_cadastro", "destino_inscricao"]);

          if (!redirectAfterSave) {
            setEditando(false);
            setNotice(
              SystemNotice.success(
                "Seus dados de Endereço Residencial e Telefone de Contato foram validados e protegidos com criptografia LGPD.",
                {
                  title: "Endereço e Contato atualizados com sucesso",
                }
              )
            );
          }
          return true;
        } catch {
          setNotice(
            SystemNotice.error("Falha de conexão com o servidor. Tente novamente.", {
              title: "Erro de comunicação",
            })
          );
          return false;
        }
      },
      redirectAfterSave ? { redirectTo: redirectAfterSave } : { refreshOnSuccess: true }
    );
  }

  return (
    <section
      id="secao-contato-endereco"
      className="card"
      aria-labelledby="contato-endereco-heading"
      style={
        !cadastroCompleto
          ? {
              border: "2px solid #d97706",
              backgroundColor: "#fffbeb",
            }
          : undefined
      }
    >
      <SuspendedNotice
        notice={notice}
        onDismiss={() => {
          TransientUrlParamsCleaner.removeParams(["completar_cadastro"]);
          setNotice(null);
        }}
      />

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
        }}
      >
        <div>
          <span className="section-eyebrow">
            {cadastroCompleto
              ? "Dados Cadastrais Essenciais • Criptografia LGPD"
              : "Preenchimento Obrigatório Pendente • Dados Essenciais"}
          </span>
          <h2 id="contato-endereco-heading" style={{ margin: "0.15rem 0 0", fontSize: "1.25rem" }}>
            {cadastroCompleto
              ? "✓ Endereço Residencial e Telefones de Contato"
              : "⚠ Complete seu Endereço Residencial e Telefone de Contato (Obrigatório)"}
          </h2>
        </div>

        {cadastroCompleto ? (
          <button
            type="button"
            className="btn-outline-brand"
            disabled={isBusy}
            onClick={() => setEditando((prev) => !prev)}
          >
            {editando ? "Cancelar Edição" : "Atualizar Endereço e Contato"}
          </button>
        ) : (
          <span className="badge-warn">Obrigatório para Inscrições e Convocações</span>
        )}
      </div>

      {!editando && cadastroCompleto ? (
        <div
          style={{
            marginTop: "0.85rem",
            padding: "0.85rem 1rem",
            backgroundColor: "var(--bg)",
            border: "1px solid var(--border-subtle)",
            borderRadius: "var(--radius-md)",
            display: "grid",
            gap: "0.35rem",
            fontSize: "0.9rem",
          }}
        >
          <div>
            <strong>Celular / WhatsApp Principal:</strong>{" "}
            <code>{draft.telefone_principal}</code>
            {draft.telefone_secundario ? (
              <>
                {" "}
                • <strong>Telefone Secundário:</strong> <code>{draft.telefone_secundario}</code>
              </>
            ) : null}
          </div>
          <div>
            <strong>Endereço Residencial:</strong> {draft.logradouro}, Nº {draft.numero}
            {draft.complemento ? ` (${draft.complemento})` : ""} — {draft.bairro} —{" "}
            {draft.cidade}/{draft.uf} • <strong>CEP:</strong> <code>{draft.cep}</code>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSalvar} noValidate style={{ marginTop: "1rem" }}>
          <p className="form-hint" style={{ marginTop: 0, marginBottom: "1rem" }}>
            Estes dados são obrigatórios para registro de boletos bancários, distribuição de
            locais de prova e convocações oficiais, permanecendo criptografados em conformidade
            com a LGPD (jamais exibidos em listas públicas).
          </p>

          <ProcessingNoticeBar state={opState} />

          <div className="form-grid-12">
            <CandidateContactAddressFields
              idPrefix="perfil"
              value={draft}
              disabled={isBusy}
              onChange={setDraft}
            />
          </div>

          <div className="form-actions-bar">
            <AsyncActionButton
              type="submit"
              className="btn-solid-brand"
              anyBusy={isBusy}
              loading={isActionBusy("salvar-contato-endereco")}
              loadingLabel={
                destinoInscricaoSlug
                  ? "Salvando e abrindo inscrição..."
                  : "Salvando endereço e contato..."
              }
            >
              {destinoInscricaoSlug
                ? "Salvar Endereço/Contato e Prosseguir para Inscrição"
                : "Salvar Endereço e Contato"}
            </AsyncActionButton>
          </div>
        </form>
      )}
    </section>
  );
}
