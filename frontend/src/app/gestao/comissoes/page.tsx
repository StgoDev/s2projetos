import type { Metadata } from "next";
import { requireStaffSession, staffBackendGet } from "@/lib/gestao-auth";
import ComissoesSplitViewClient from "./ComissoesSplitViewClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Bancas de Heteroidentificação e Perícia PcD",
  robots: { index: false, follow: false },
};

interface CandidatoComissao {
  inscricao_id: string;
  protocolo: string;
  cargo_codigo: string;
  candidato_nome: string;
  cpf_mascarado: string;
  modalidade_solicitada: string;
  pcd_deferido: boolean;
  cota_racial_deferida: boolean;
  documentos: {
    id: string;
    categoria: string;
    arquivo_sha256: string;
    tamanho_bytes: number;
  }[];
}

export default async function GestaoComissoesPage() {
  const { session, token } = await requireStaffSession([
    "COMISSAO_COTAS",
    "PERICIA_PCD",
    "AUDITOR_CONTROLE_INTERNO",
  ]);
  const fila = await staffBackendGet<CandidatoComissao[]>("avaliacao/comissoes", token);

  return (
    <section aria-labelledby="comissoes-heading">
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <span className="section-eyebrow">Módulo Administrativo 04 • Art. 11 LGPD</span>
        <h1 id="comissoes-heading" className="section-title">
          Split-View — Heteroidentificação e Perícia Biopsicossocial (PcD)
        </h1>
        <p className="section-lead">
          Cada leitura de laudo ou mídia gera evento <code>DOCUMENT_ACCESSED</code> na trilha
          imutável e URL pré-assinada com expiração máxima de 120 segundos.
        </p>
      </div>

      <ComissoesSplitViewClient fila={fila || []} roles={session.operador.roles} />
    </section>
  );
}
