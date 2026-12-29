/**
 * Contratos de domínio e calculadores puros da Trilha de Auditoria Imutável (HMAC-SHA256).
 * Segue Regra 05 (SOLID — SRP, ISP e Clean Code).
 */

export type AuditProfileKind =
  | "CANDIDATO"
  | "OPERADOR_STAFF"
  | "SISTEMA_AUTOMATIZADO"
  | "NAO_VINCULADO";

export interface AuditUserProfile {
  actor_id: string;
  profile_kind: AuditProfileKind | string;
  profile_kind_label: string;
  is_registered_user: boolean;
  registered_user_id: string;
  display_name: string;
  secondary_identifier: string;
  email: string;
  cpf_mascarado: string;
  active_account: boolean;
  cadastro_verificado: boolean | null;
  verificado_em_brt: string;
  verificacao_candidato_id?: string;
  possui_foto_verificacao?: boolean;
  foto_verificacao_sha256?: string;
  possui_documento_verificacao?: boolean;
  doc_identidade_tipo?: string;
  doc_identidade_tipo_label?: string;
  doc_identidade_content_type?: string;
  doc_identidade_sha256?: string;
  registered_roles: string[];
  registered_roles_labels: string[];
  registered_at_brt: string;
  last_login_brt: string;
  anonymized_lgpd: boolean;
  total_audit_events: number;
}

export interface AuditTargetContext {
  entity_type: string;
  entity_label: string;
  entity_id: string;
  summary: string;
  linked_candidato_actor_id: string;
  linked_candidato_id?: string;
  linked_candidato_nome: string;
  linked_candidato_cpf_mascarado: string;
  linked_candidato_verificado?: boolean | null;
  linked_candidato_verificado_em_brt?: string;
  linked_candidato_possui_foto?: boolean;
  linked_candidato_foto_sha256?: string;
  linked_candidato_possui_documento?: boolean;
  linked_candidato_doc_tipo_label?: string;
  linked_candidato_doc_sha256?: string;
  linked_protocolo: string;
  linked_certame_codigo: string;
}

export interface AuditEntryItem {
  id: number;
  occurred_at: string;
  occurred_at_brt: string;
  data_brt: string;
  hora_brt: string;
  data_hora_brt: string;
  actor_id: string;
  actor_role: string;
  actor_role_label: string;
  action: string;
  action_label: string;
  entity_type: string;
  entity_id: string;
  correlation_id: string;
  before_hash: string;
  after_hash: string;
  prev_hash: string;
  entry_hash: string;
  diff_payload: Record<string, unknown>;
  actor_profile: AuditUserProfile;
  target_context: AuditTargetContext;
}

export interface AuditPaginatedSummary {
  total_geral: number;
  total_filtrado: number;
  atores_candidatos_distintos: number;
  atores_operadores_distintos: number;
}

export interface AuditPaginatedResponse {
  items: AuditEntryItem[];
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
  has_previous: boolean;
  has_next: boolean;
  resumo: AuditPaginatedSummary;
  perfil_individualizado: AuditUserProfile | null;
}

export interface AuditQueryCriteria {
  page: number;
  pageSize: number;
  q: string;
  perfilTipo: string;
  actorId: string;
  dataInicio: string;
  dataFim: string;
}

export const DEFAULT_AUDIT_QUERY_CRITERIA: AuditQueryCriteria = {
  page: 1,
  pageSize: 15,
  q: "",
  perfilTipo: "",
  actorId: "",
  dataInicio: "",
  dataFim: "",
};

export function hasActiveAuditFilters(criteria: AuditQueryCriteria): boolean {
  return Boolean(
    criteria.q.trim() ||
      criteria.perfilTipo ||
      criteria.actorId.trim() ||
      criteria.dataInicio ||
      criteria.dataFim
  );
}

export function buildAuditRegistrosQueryString(criteria: AuditQueryCriteria): string {
  const params = new URLSearchParams();
  params.set("page", String(Math.max(1, criteria.page)));
  params.set("page_size", String(criteria.pageSize));
  if (criteria.q.trim()) params.set("q", criteria.q.trim());
  if (criteria.perfilTipo) params.set("perfil_tipo", criteria.perfilTipo);
  if (criteria.actorId.trim()) params.set("actor_id", criteria.actorId.trim());
  if (criteria.dataInicio) params.set("data_inicio", criteria.dataInicio);
  if (criteria.dataFim) params.set("data_fim", criteria.dataFim);
  return params.toString();
}

export class AuditPaginationRangeCalculator {
  static describeItemWindow(
    page: number,
    pageSize: number,
    totalItems: number
  ): { startItem: number; endItem: number } {
    if (totalItems <= 0) {
      return { startItem: 0, endItem: 0 };
    }
    const startItem = (Math.max(1, page) - 1) * pageSize + 1;
    const endItem = Math.min(totalItems, startItem + pageSize - 1);
    return { startItem, endItem };
  }

  /**
   * Calcula os itens visíveis da barra de paginação com reticências (`"ellipsis"`)
   * para conjuntos grandes de registros sem sobrecarregar a tela.
   */
  static buildVisiblePageTokens(
    currentPage: number,
    totalPages: number
  ): Array<number | "ellipsis-left" | "ellipsis-right"> {
    if (totalPages <= 7) {
      return Array.from({ length: Math.max(1, totalPages) }, (_, idx) => idx + 1);
    }

    const tokens: Array<number | "ellipsis-left" | "ellipsis-right"> = [1];
    const windowStart = Math.max(2, currentPage - 1);
    const windowEnd = Math.min(totalPages - 1, currentPage + 1);

    if (windowStart > 2) {
      tokens.push("ellipsis-left");
    }
    for (let p = windowStart; p <= windowEnd; p += 1) {
      tokens.push(p);
    }
    if (windowEnd < totalPages - 1) {
      tokens.push("ellipsis-right");
    }
    tokens.push(totalPages);
    return tokens;
  }
}

/**
 * Formatador OOP (SOLID SRP) para traduzir marcadores técnicos internos da cadeia HMAC-SHA256
 * em mensagens claras e usuais em língua portuguesa para operadores e auditores.
 */
export class AuditHashDisplayFormatter {
  private static isOriginSeed(rawHash: string | null | undefined): boolean {
    const normalized = (rawHash || "").trim().toUpperCase();
    return !normalized || normalized === "GENESIS";
  }

  static formatPreviousHashShort(prevHash: string): string {
    if (AuditHashDisplayFormatter.isOriginSeed(prevHash)) {
      return "Início da trilha (#1)";
    }
    return `${prevHash.slice(0, 8)}…`;
  }

  static formatPreviousHashFull(prevHash: string): string {
    if (AuditHashDisplayFormatter.isOriginSeed(prevHash)) {
      return "Primeiro registro da trilha (sem registro anterior)";
    }
    return prevHash;
  }

  static formatChainVerificationMessage(
    verifiedEntries: number,
    headHash: string
  ): string {
    if (verifiedEntries <= 0 || AuditHashDisplayFormatter.isOriginSeed(headHash)) {
      return "Integridade confirmada: a trilha de auditoria está íntegra e ainda não possui registros gravados (nenhuma alteração indevida identificada).";
    }
    const labelQuantidade =
      verifiedEntries === 1 ? "1 registro conferido" : `todos os ${verifiedEntries} registros conferidos`;
    return `Integridade confirmada com sucesso: ${labelQuantidade} do primeiro ao último registro da auditoria (assinatura atual ${headHash.slice(0, 16)}…), sem nenhuma alteração ou adulteração.`;
  }
}
