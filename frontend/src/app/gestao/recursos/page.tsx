import type { Metadata } from "next";
import { requireStaffSession, staffBackendGet } from "@/lib/gestao-auth";
import GestaoRecursosSnapshotsClient from "./GestaoRecursosSnapshotsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Recursos, Gabarito Oficial e Snapshots",
  robots: { index: false, follow: false },
};

interface PanoramaCegoCargos {
  cargos: { id: string; certame_codigo: string; codigo: string; nome: string }[];
}

interface RecursoRow {
  id: string;
  codigo_anonimo_recurso: string;
  fase: string;
  questao_referencia: string;
  fundamentacao: string;
  status: string;
  parecer_tecnico: string;
}

interface SnapshotRow {
  id: string;
  cargo_codigo: string;
  tipo: string;
  edital_versao: number;
  gabarito_versao: number;
  snapshot_sha256: string;
  total_classificados: number;
  created_at: string;
}

export default async function GestaoRecursosPage() {
  const { session, token } = await requireStaffSession([
    "AVALIADOR",
    "GESTOR_EDITAL",
    "HOMOLOGADOR",
    "AUDITOR_CONTROLE_INTERNO",
  ]);

  const [malote, recursos, snapshots] = await Promise.all([
    staffBackendGet<PanoramaCegoCargos>("avaliacao/correcao-cega", token),
    staffBackendGet<RecursoRow[]>("recursos/", token),
    staffBackendGet<SnapshotRow[]>("avaliacao/snapshots", token),
  ]);

  return (
    <section aria-labelledby="recursos-snap-heading">
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <span className="section-eyebrow">Módulo Administrativo 05 • Mérito &amp; Precisão</span>
        <h1 id="recursos-snap-heading" className="section-title">
          Relatoria de Recursos, Gabarito e Snapshots de Classificação
        </h1>
        <p className="section-lead">
          Cálculo em <code>Decimal</code>, prioridade primária do Estatuto da Pessoa Idosa,
          concorrência concomitante e snapshots imutáveis com <code>SHA-256</code>.
        </p>
      </div>

      <GestaoRecursosSnapshotsClient
        cargos={malote?.cargos || []}
        recursos={recursos || []}
        snapshots={snapshots || []}
        roles={session.operador.roles}
      />
    </section>
  );
}
