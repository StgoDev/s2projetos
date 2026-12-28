"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import SuspendedNotice from "@/components/SuspendedNotice";
import { SystemNotice } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface CargoOption {
  codigo: string;
  nome: string;
  escolaridade: string;
  carga_horaria?: string;
  remuneracao_inicial: string;
  taxa_inscricao: string;
  vagas_imediatas: number;
  cadastro_reserva: number;
}

interface EditalParaInscricao {
  codigo: string;
  slug: string;
  titulo: string;
  orgao_nome: string;
  orgao_sigla: string;
  numero_edital: string;
  metodos_pagamento_aceitos?: string[];
  exige_titulos_na_inscricao?: boolean;
  inscricoes_ate: string;
  cargos: CargoOption[];
}

interface FormularioInscricaoClientProps {
  edital: EditalParaInscricao;
  candidatoNome: string;
  cpfMascarado: string;
}

export default function FormularioInscricaoClient({
  edital,
  candidatoNome,
  cpfMascarado,
}: FormularioInscricaoClientProps) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const metodosAceitos =
    edital.metodos_pagamento_aceitos && edital.metodos_pagamento_aceitos.length > 0
      ? edital.metodos_pagamento_aceitos
      : ["BOLETO"];

  const [cargoCodigo, setCargoCodigo] = useState(edital.cargos[0]?.codigo || "");
  const [modalidade, setModalidade] = useState("AC");
  const [metodoPagamento, setMetodoPagamento] = useState(metodosAceitos[0] || "BOLETO");
  const [arquivoTitulos, setArquivoTitulos] = useState<File | null>(null);
  const [solicitarIsencao, setSolicitarIsencao] = useState(false);
  const [hipoteseIsencao, setHipoteseIsencao] = useState("CADUNICO_BAIXA_RENDA");
  const [solicitarAtendimento, setSolicitarAtendimento] = useState(false);
  const [tipoAtendimento, setTipoAtendimento] = useState("PROVA_AMPLIADA");
  const [descricaoAtendimento, setDescricaoAtendimento] = useState("");
  const [aceiteEdital, setAceiteEdital] = useState(false);
  const [etapaDetalhe, setEtapaDetalhe] = useState("");
  const [erro, setErro] = useState("");

  const cargoSelecionado = edital.cargos.find((c) => c.codigo === cargoCodigo);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErro("");
    setEtapaDetalhe(
      arquivoTitulos
        ? "Etapa 1 de 2 — Registrando sua inscrição e gerando protocolo oficial..."
        : "Registrando sua inscrição e gerando protocolo oficial..."
    );

    await runAction(
      "confirmar-inscricao",
      arquivoTitulos
        ? "Processando inscrição e enviando anexo PDF de títulos"
        : "Gerando seu protocolo oficial de inscrição",
      async () => {
        try {
          const resp = await fetch("/api/candidato/inscrever", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              certame_slug: edital.slug,
              cargo_codigo: cargoCodigo,
              modalidade_solicitada: modalidade,
              metodo_pagamento_escolhido: metodoPagamento,
              solicitar_isencao: solicitarIsencao,
              hipotese_isencao: solicitarIsencao ? hipoteseIsencao : "",
              solicitar_atendimento_especial: solicitarAtendimento,
              tipo_atendimento_especial: solicitarAtendimento ? tipoAtendimento : "",
              descricao_atendimento_especial: solicitarAtendimento ? descricaoAtendimento : "",
              declaracao_veracidade: aceiteEdital,
            }),
          });

          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Não foi possível registrar sua inscrição.");
            setEtapaDetalhe("");
            return { ok: false };
          }

          if (arquivoTitulos && data?.id) {
            setEtapaDetalhe(
              "Etapa 2 de 2 — Enviando seu PDF de títulos ao cofre seguro..."
            );
            const upForm = new FormData();
            upForm.append("categoria", "TITULOS");
            upForm.append("arquivo", arquivoTitulos);
            await fetch(`/api/candidato/documentos/${encodeURIComponent(data.id)}`, {
              method: "POST",
              body: upForm,
            });
          }

          setEtapaDetalhe("Inscrição confirmada! Abrindo seu comprovante no painel...");
          return {
            ok: true,
            redirectTo: `/candidato?novo_protocolo=${encodeURIComponent(data.protocolo)}`,
          };
        } catch {
          setErro("Erro de conexão ao enviar formulário de inscrição.");
          setEtapaDetalhe("");
          return { ok: false };
        }
      }
    );
  }

  return (
    <form className="card" onSubmit={handleSubmit} aria-labelledby="form-inscricao-titulo">
      <h2 id="form-inscricao-titulo" style={{ marginTop: 0 }}>
        Formulário Oficial de Inscrição — {edital.orgao_sigla} (Edital nº {edital.numero_edital})
      </h2>
      <p>
        <strong>Candidato identificado:</strong> {candidatoNome} • <strong>CPF:</strong>{" "}
        <code>{cpfMascarado}</code>
      </p>

      <SuspendedNotice
        notice={
          erro
            ? SystemNotice.error(erro, {
                title: "Não foi possível concluir sua inscrição",
                secondaryAction: /(já possui inscrição|já inscrito)/i.test(erro)
                  ? {
                      label: "Ver Minhas Inscrições",
                      href: "/candidato#minhas-inscricoes",
                    }
                  : undefined,
              })
            : null
        }
        onDismiss={() => setErro("")}
      />

      <div className="form-grid-12" style={{ marginBottom: "1.25rem" }}>
        <div className="form-field col-12">
          <label htmlFor="insc-cargo" className="form-label">
            Cargo Pretendido *
          </label>
          <select
            id="insc-cargo"
            required
            className="form-select"
            value={cargoCodigo}
            onChange={(e) => setCargoCodigo(e.target.value)}
          >
            {edital.cargos.map((c) => (
              <option key={c.codigo} value={c.codigo}>
                {c.codigo} — {c.nome} ({c.carga_horaria || "20h"} • Taxa: R$ {c.taxa_inscricao})
              </option>
            ))}
          </select>
          {cargoSelecionado ? (
            <p className="form-hint">
              Requisito: {cargoSelecionado.escolaridade} • Vagas imediatas:{" "}
              {cargoSelecionado.vagas_imediatas} (+ CR) • Vencimento inicial: R${" "}
              {cargoSelecionado.remuneracao_inicial}
            </p>
          ) : null}
        </div>

        <div className="form-field col-6">
          <label htmlFor="insc-modalidade" className="form-label">
            Modalidade de Concorrência / Reserva Legal *
          </label>
          <select
            id="insc-modalidade"
            required
            aria-describedby="insc-modalidade-hint"
            className="form-select"
            value={modalidade}
            onChange={(e) => setModalidade(e.target.value)}
          >
            <option value="AC">Ampla Concorrência (AC)</option>
            <option value="PCD">Pessoa com Deficiência (PcD — Decreto nº 3.298/99)</option>
            <option value="PPP">Autodeclarados Negros — Pretos e Pardos (IBGE)</option>
          </select>
          <p id="insc-modalidade-hint" className="form-hint">
            Candidatos cotistas concorrem concomitantemente às vagas da Ampla Concorrência.
          </p>
        </div>

        <div className="form-field col-6">
          <label htmlFor="insc-pagamento" className="form-label">
            Forma de Pagamento Permitida pelo Edital *
          </label>
          <select
            id="insc-pagamento"
            className="form-select"
            disabled={solicitarIsencao}
            value={metodoPagamento}
            onChange={(e) => setMetodoPagamento(e.target.value)}
          >
            {metodosAceitos.map((m) => (
              <option key={m} value={m}>
                {m === "BOLETO"
                  ? "Boleto Bancário Registrado"
                  : m === "PIX"
                    ? "PIX Cobrança"
                    : "GRU / PagTesouro"}
              </option>
            ))}
          </select>
          {!metodosAceitos.includes("PIX") ? (
            <p className="form-hint">
              Conforme regras deste Edital, pagamentos via PIX ou cartão de crédito não são aceitos.
            </p>
          ) : null}
        </div>

        {edital.exige_titulos_na_inscricao ? (
          <div className="form-field col-12">
            <label htmlFor="insc-pdf-titulos" className="form-label">
              Anexo Único em PDF — Documentos Pessoais e Prova de Títulos (opcional agora ou pelo
              painel)
            </label>
            <input
              id="insc-pdf-titulos"
              type="file"
              accept="application/pdf,.pdf"
              className="form-input"
              onChange={(e) => setArquivoTitulos(e.target.files?.[0] || null)}
            />
            <p className="form-hint">
              Armazenado com chave UUID opaca e verificação de assinatura binária no bucket privado{" "}
              <code>s2-docs-private</code>.
            </p>
          </div>
        ) : null}
      </div>

      <div className="checkbox-row">
        <input
          id="insc-isencao"
          type="checkbox"
          checked={solicitarIsencao}
          onChange={(e) => setSolicitarIsencao(e.target.checked)}
        />
        <label htmlFor="insc-isencao">
          <strong>Solicitar Isenção da Taxa de Inscrição</strong> (sujeito a análise documental nos
          prazos do cronograma oficial)
        </label>
      </div>

      {solicitarIsencao ? (
        <div className="form-field">
          <label htmlFor="insc-hipotese-isencao" className="form-label">
            Hipótese Legal de Isenção *
          </label>
          <select
            id="insc-hipotese-isencao"
            className="form-select"
            value={hipoteseIsencao}
            onChange={(e) => setHipoteseIsencao(e.target.value)}
          >
            <option value="CADUNICO_BAIXA_RENDA">
              Inscrito no CadÚnico para Programas Sociais (Decreto nº 6.135/2007 + NIS)
            </option>
            <option value="DESEMPREGADO_CTPS_CNIS">
              Cidadão Desempregado (CTPS com baixa / CNIS INSS)
            </option>
            <option value="HIPOSSUFICIENCIA_RENDA_PER_CAPITA_100">
              Hipossuficiência Financeira (Renda familiar per capita conforme Edital)
            </option>
          </select>
        </div>
      ) : null}

      <div className="checkbox-row">
        <input
          id="insc-atendimento"
          type="checkbox"
          checked={solicitarAtendimento}
          onChange={(e) => setSolicitarAtendimento(e.target.checked)}
        />
        <label htmlFor="insc-atendimento">
          <strong>Solicitar Atendimento Especializado / Adaptação de Prova</strong> (dados clínicos
          criptografados em conformidade com o Art. 11 da LGPD)
        </label>
      </div>

      {solicitarAtendimento ? (
        <div className="form-grid-12" style={{ marginBottom: "1rem" }}>
          <div className="form-field col-6">
            <label htmlFor="insc-tipo-atendimento" className="form-label">
              Recurso de Acessibilidade Necessário *
            </label>
            <select
              id="insc-tipo-atendimento"
              className="form-select"
              value={tipoAtendimento}
              onChange={(e) => setTipoAtendimento(e.target.value)}
            >
              <option value="PROVA_AMPLIADA">Prova Ampliada (Fonte 18/24)</option>
              <option value="INTERPRETE_LIBRAS">Intérprete de Libras</option>
              <option value="LEDOR_TRANSCRITOR">Auxílio Ledor e/ou Transcritor</option>
              <option value="SALA_ACESSIVEL_MOBILIDADE">
                Sala de Fácil Acesso / Mobiliário Adaptado
              </option>
              <option value="TEMPO_ADICIONAL_PCD">
                Tempo Adicional (mediante parecer de especialista PcD)
              </option>
              <option value="SALA_AMAMENTACAO">Sala para Amamentação (Lactante)</option>
            </select>
          </div>

          <div className="form-field col-6">
            <label htmlFor="insc-desc-atendimento" className="form-label">
              Observações Complementares (opcional)
            </label>
            <input
              id="insc-desc-atendimento"
              type="text"
              className="form-input"
              value={descricaoAtendimento}
              onChange={(e) => setDescricaoAtendimento(e.target.value)}
              placeholder="Detalhe a adaptação necessária para o dia de prova"
            />
          </div>
        </div>
      ) : null}

      <div className="checkbox-row" style={{ marginTop: "1.25rem" }}>
        <input
          id="insc-declaracao"
          type="checkbox"
          required
          checked={aceiteEdital}
          onChange={(e) => setAceiteEdital(e.target.checked)}
        />
        <label htmlFor="insc-declaracao">
          Declaro que li integralmente o{" "}
          <Link href={`/editais/${edital.slug}`} target="_blank">
            Edital nº {edital.numero_edital} ({edital.titulo})
          </Link>{" "}
          e aceito todas as suas normas, prazos e condições sob as penas da lei. *
        </label>
      </div>

      <ProcessingNoticeBar state={opState} />
      {isBusy && etapaDetalhe ? (
        <p className="form-hint" style={{ marginTop: "-0.5rem", marginBottom: "1rem", fontWeight: 700, color: "#075985" }}>
          {etapaDetalhe}
        </p>
      ) : null}

      <div className="edital-actions">
        <AsyncActionButton
          type="submit"
          className="btn-solid-brand"
          loading={isActionBusy("confirmar-inscricao")}
          anyBusy={isBusy}
          loadingLabel={etapaDetalhe || "Gerando protocolo oficial..."}
        >
          Confirmar e Gerar Protocolo de Inscrição
        </AsyncActionButton>
        <Link href="/candidato" className="btn-outline-brand">
          Cancelar e Voltar ao Painel
        </Link>
      </div>
    </form>
  );
}
