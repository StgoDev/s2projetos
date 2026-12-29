/**
 * Contratos de domínio, filtros e modelos de parecer legal para Gestão de Inscrições
 * e Triagem de Isenções em Alta Demanda (Regra 05 — SOLID SRP/ISP/OCP).
 */

export interface CertameOption {
  codigo: string;
  titulo: string;
}

export interface InscricaoAdminItem {
  id: string;
  numero_ordem: number;
  protocolo: string;
  created_at: string;
  data_brt: string;
  hora_brt: string;
  data_hora_brt: string;
  certame_codigo: string;
  certame_titulo: string;
  cargo_codigo: string;
  cargo_nome: string;
  candidato_nome: string;
  cpf_mascarado: string;
  candidato_email: string;
  modalidade: string;
  status: string;
  comprovante_pendente: boolean;
  possui_pagamento_confirmado: boolean;
  permite_excluir: boolean;
  motivo_bloqueio_exclusao: string;
  cci_emitido: boolean;
}

export interface InscricaoSummary {
  total_ativas: number;
  total_filtrado: number;
  confirmadas: number;
  aguardando_pagamento: number;
  isencao_em_analise: number;
}

export interface InscricoesPaginatedResponse {
  items: InscricaoAdminItem[];
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
  has_previous: boolean;
  has_next: boolean;
  resumo: InscricaoSummary;
  certames_disponiveis: CertameOption[];
}

export interface InscricaoQueryCriteria {
  page: number;
  pageSize: number;
  q: string;
  certameCodigo: string;
  status: string;
  modalidade: string;
  dataInicio: string;
  dataFim: string;
  ordenacao: "recentes" | "ordem_asc";
}

export const DEFAULT_INSCRICAO_CRITERIA: InscricaoQueryCriteria = {
  page: 1,
  pageSize: 25,
  q: "",
  certameCodigo: "",
  status: "",
  modalidade: "",
  dataInicio: "",
  dataFim: "",
  ordenacao: "recentes",
};

export function hasActiveInscricaoFilters(c: InscricaoQueryCriteria): boolean {
  return Boolean(
    c.q.trim() ||
      c.certameCodigo ||
      c.status ||
      c.modalidade ||
      c.dataInicio ||
      c.dataFim
  );
}

export function buildInscricoesQueryString(c: InscricaoQueryCriteria): string {
  const p = new URLSearchParams();
  p.set("page", String(Math.max(1, c.page)));
  p.set("page_size", String(c.pageSize));
  p.set("ordenacao", c.ordenacao);
  if (c.q.trim()) p.set("q", c.q.trim());
  if (c.certameCodigo) p.set("certame_codigo", c.certameCodigo);
  if (c.status) p.set("status", c.status);
  if (c.modalidade) p.set("modalidade", c.modalidade);
  if (c.dataInicio) p.set("data_inicio", c.dataInicio);
  if (c.dataFim) p.set("data_fim", c.dataFim);
  return p.toString();
}

export interface IsencaoTriageItem {
  id: string;
  numero_ordem: number;
  inscricao_id: string;
  protocolo: string;
  certame_codigo: string;
  cargo_codigo: string;
  candidato_nome: string;
  cpf_mascarado: string;
  hipotese_legal: string;
  status: string;
  solicitado_data_brt: string;
  solicitado_hora_brt: string;
  solicitado_data_hora_brt: string;
  comprovante_doc_id: string;
  comprovante_formato: string;
  parecer: string;
  analisado_por_id: string;
  analisado_em_brt: string;
}

export interface IsencaoCounters {
  pendentes: number;
  deferidas: number;
  indeferidas: number;
  todas: number;
}

export interface IsencoesPaginatedResponse {
  items: IsencaoTriageItem[];
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
  has_previous: boolean;
  has_next: boolean;
  status_filtro_aplicado: string;
  contadores: IsencaoCounters;
}

export interface IsencaoQueryCriteria {
  page: number;
  pageSize: number;
  status: string;
  q: string;
  certameCodigo: string;
  ordenacao: "fila_fifo" | "recentes";
}

export function buildIsencoesQueryString(c: IsencaoQueryCriteria): string {
  const p = new URLSearchParams();
  p.set("page", String(Math.max(1, c.page)));
  p.set("page_size", String(c.pageSize));
  p.set("status", c.status || "TODAS");
  p.set("ordenacao", c.ordenacao);
  if (c.q.trim()) p.set("q", c.q.trim());
  if (c.certameCodigo) p.set("certame_codigo", c.certameCodigo);
  return p.toString();
}

export const PARECER_DEFERIMENTO_PADRAO =
  "Documentação comprobatória validada conforme requisitos legais e normativos do edital.";

export const MODELOS_PARECER_INDEFERIMENTO: ReadonlyArray<{
  readonly rotulo: string;
  readonly texto: string;
}> = [
  {
    rotulo: "Ausência de comprovante anexado",
    texto:
      "Indeferido por ausência de envio de documentação comprobatória válida no prazo regulamentar do edital.",
  },
  {
    rotulo: "CadÚnico / NIS divergente ou desatualizado",
    texto:
      "Indeferido por inconsistência, desatualização cadastral acima do limite legal ou não localização do NIS/CadÚnico informado.",
  },
  {
    rotulo: "Documento ilegível ou incompleto",
    texto:
      "Indeferido por apresentação de documento ilegível, incompleto ou sem identificação nominal do candidato.",
  },
  {
    rotulo: "Hipótese legal não comprovada",
    texto:
      "Indeferido por não enquadramento nos critérios objetivos da hipótese legal de isenção prevista no edital.",
  },
];

export const MOTIVOS_EXCLUSAO_INSCRICAO_SUGERIDOS: ReadonlyArray<string> = [
  "Inscrição duplicada ou preenchida em cargo equivocado, arquivada a pedido formal do candidato.",
  "Registro de teste / validação operacional interna removido pela coordenação do certame.",
  "Cancelamento administrativo por inconsistência documental antes da liquidação da taxa.",
];
