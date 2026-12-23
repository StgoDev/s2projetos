import type { Metadata } from "next";
import { hasAnyStaffRole, requireStaffSession, staffBackendGet } from "@/lib/gestao-auth";
import GestaoInscricoesClient from "./GestaoInscricoesClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Gestão de Inscrições, Isenções e Financeiro",
  robots: { index: false, follow: false },
};

interface PanoramaInscFinanceiro {
  inscricoes: {
    id: string;
    protocolo: string;
    certame_codigo: string;
    cargo_codigo: string;
    candidato_nome: string;
    cpf_mascarado: string;
    modalidade: string;
    status: string;
    cci_emitido: boolean;
  }[];
  isencoes: {
    id: string;
    protocolo: string;
    candidato_nome: string;
    cpf_mascarado: string;
    hipotese_legal: string;
    status: string;
  }[];
  arrecadacao: {
    certame_codigo: string;
    certame_titulo: string;
    total_cobrancas: number;
    cobrancas_pagas: number;
    total_arrecadado: string;
  }[];
}

export default async function GestaoInscricoesPage() {
  const { session, token } = await requireStaffSession([
    "GESTOR_EDITAL",
    "FINANCEIRO",
    "HOMOLOGADOR",
    "AUDITOR_CONTROLE_INTERNO",
  ]);
  const dados = await staffBackendGet<PanoramaInscFinanceiro>("inscricoes/", token);
  const canJudge = hasAnyStaffRole(session.operador.roles, ["GESTOR_EDITAL", "HOMOLOGADOR"]);

  return (
    <section aria-labelledby="gestao-insc-heading">
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <span className="section-eyebrow">Módulo Administrativo 02 • Operação &amp; Receita</span>
        <h1 id="gestao-insc-heading" className="section-title">
          Inscrições, Isenções e Conciliação Financeira
        </h1>
        <p className="section-lead">
          Triagem auditada com CPF mascarado por padrão, disparo assíncrono de CCI e painel
          contábil por certame.
        </p>
      </div>

      <GestaoInscricoesClient
        inscricoes={dados?.inscricoes || []}
        isencoes={dados?.isencoes || []}
        arrecadacao={dados?.arrecadacao || []}
        canJudge={canJudge}
      />
    </section>
  );
}
