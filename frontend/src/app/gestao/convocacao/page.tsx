import type { Metadata } from "next";
import type { AuditPaginatedResponse } from "@/domain/auditoria/AuditTrailTypes";
import { hasAnyStaffRole, requireStaffSession, staffBackendGet } from "@/lib/gestao-auth";
import GestaoConvocacaoAuditoriaClient from "./GestaoConvocacaoAuditoriaClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Convocação RH & Trilha de Auditoria HMAC",
  robots: { index: false, follow: false },
};

interface PanoramaConv {
  snapshots_homologados: {
    id: string;
    cargo_id: string;
    cargo_codigo: string;
    snapshot_sha256: string;
    total_classificados: number;
  }[];
  lotes: {
    id: string;
    numero_edital_convocacao: string;
    cargo_codigo: string;
    quantidade_vagas: number;
    export_rh_sha256: string;
    itens: {
      id: string;
      numero_vaga_global: number;
      origem_vaga_legal: string;
      lista_efetiva_utilizada: string;
      candidato_nome: string;
      cpf_mascarado: string;
      status: string;
      ordem_fim_de_fila: number | null;
    }[];
  }[];
}

const EMPTY_AUDIT_PAGE: AuditPaginatedResponse = {
  items: [],
  page: 1,
  page_size: 15,
  total_items: 0,
  total_pages: 1,
  has_previous: false,
  has_next: false,
  resumo: {
    total_geral: 0,
    total_filtrado: 0,
    atores_candidatos_distintos: 0,
    atores_operadores_distintos: 0,
  },
  perfil_individualizado: null,
};

export default async function GestaoConvocacaoPage() {
  const { session, token } = await requireStaffSession([
    "RH_ORGAO",
    "HOMOLOGADOR",
    "AUDITOR_CONTROLE_INTERNO",
  ]);
  const podeVerConv = hasAnyStaffRole(session.operador.roles, [
    "RH_ORGAO",
    "HOMOLOGADOR",
    "AUDITOR_CONTROLE_INTERNO",
  ]);
  const podeAuditar = hasAnyStaffRole(session.operador.roles, [
    "AUDITOR_CONTROLE_INTERNO",
    "HOMOLOGADOR",
  ]);

  const [conv, auditoriaPagina] = await Promise.all([
    podeVerConv ? staffBackendGet<PanoramaConv>("convocacao/", token) : Promise.resolve(null),
    podeAuditar
      ? staffBackendGet<AuditPaginatedResponse>("auditoria/registros?page=1&page_size=15", token)
      : Promise.resolve(null),
  ]);

  return (
    <section aria-labelledby="conv-aud-heading">
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <span className="section-eyebrow">Módulo Administrativo 06 • Posse &amp; Controle TCE/MP</span>
        <h1 id="conv-aud-heading" className="section-title">
          Fila de Convocação RH &amp; Auditoria Criptográfica
        </h1>
        <p className="section-lead">
          Alternância legal entre Ampla Concorrência e Cotas, exportação privada ao RH e
          verificação matemática da trilha <code>AuditLogEntry</code> cruzada com os perfis
          cadastrados no sistema.
        </p>
      </div>

      <GestaoConvocacaoAuditoriaClient
        snapshots={conv?.snapshots_homologados || []}
        lotes={conv?.lotes || []}
        auditoriaPagina={auditoriaPagina || EMPTY_AUDIT_PAGE}
        roles={session.operador.roles}
      />
    </section>
  );
}
