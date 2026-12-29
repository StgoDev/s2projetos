import type { Metadata } from "next";
import type {
  InscricoesPaginatedResponse,
  IsencoesPaginatedResponse,
} from "@/domain/inscricoes/InscricoesManagementTypes";
import { hasAnyStaffRole, requireStaffSession, staffBackendGet } from "@/lib/gestao-auth";
import GestaoInscricoesClient from "./GestaoInscricoesClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Gestão de Inscrições, Isenções e Financeiro",
  robots: { index: false, follow: false },
};

interface PanoramaInscFinanceiro {
  inscricoes_pagina: InscricoesPaginatedResponse;
  comprovantes_pendentes: {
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
  }[];
  isencoes_pagina: IsencoesPaginatedResponse;
  arrecadacao: {
    certame_codigo: string;
    certame_titulo: string;
    total_cobrancas: number;
    cobrancas_pagas: number;
    total_arrecadado: string;
  }[];
}

const EMPTY_INSCRICOES_PAGE: InscricoesPaginatedResponse = {
  items: [],
  page: 1,
  page_size: 25,
  total_items: 0,
  total_pages: 1,
  has_previous: false,
  has_next: false,
  resumo: {
    total_ativas: 0,
    total_filtrado: 0,
    confirmadas: 0,
    aguardando_pagamento: 0,
    isencao_em_analise: 0,
  },
  certames_disponiveis: [],
};

const EMPTY_ISENCOES_PAGE: IsencoesPaginatedResponse = {
  items: [],
  page: 1,
  page_size: 25,
  total_items: 0,
  total_pages: 1,
  has_previous: false,
  has_next: false,
  status_filtro_aplicado: "PENDENTE",
  contadores: {
    pendentes: 0,
    deferidas: 0,
    indeferidas: 0,
    todas: 0,
  },
};

export default async function GestaoInscricoesPage() {
  const { session, token } = await requireStaffSession([
    "GESTOR_EDITAL",
    "FINANCEIRO",
    "HOMOLOGADOR",
    "AUDITOR_CONTROLE_INTERNO",
  ]);
  const dados = await staffBackendGet<PanoramaInscFinanceiro>("inscricoes/", token);
  const canJudge = hasAnyStaffRole(session.operador.roles, ["GESTOR_EDITAL", "HOMOLOGADOR"]);
  const canReconcileFinance = hasAnyStaffRole(session.operador.roles, [
    "FINANCEIRO",
    "GESTOR_EDITAL",
    "HOMOLOGADOR",
  ]);

  return (
    <section aria-labelledby="gestao-insc-heading">
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <span className="section-eyebrow">Módulo Administrativo 02 • Operação &amp; Receita</span>
        <h1 id="gestao-insc-heading" className="section-title">
          Inscrições, Isenções, Comprovantes e Conciliação Financeira
        </h1>
        <p className="section-lead">
          Gestão paginada de alta demanda com ordem cronológica e horário oficial BRT, triagem
          individual e em lote de isenções, conferência de comprovantes e disparo de CCI.
        </p>
      </div>

      <GestaoInscricoesClient
        inscricoesPagina={dados?.inscricoes_pagina || EMPTY_INSCRICOES_PAGE}
        comprovantesPendentes={dados?.comprovantes_pendentes || []}
        isencoesPagina={dados?.isencoes_pagina || EMPTY_ISENCOES_PAGE}
        arrecadacao={dados?.arrecadacao || []}
        canJudge={canJudge}
        canReconcileFinance={canReconcileFinance}
      />
    </section>
  );
}
