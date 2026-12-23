import type { Metadata } from "next";
import Link from "next/link";
import { requireStaffSession, staffBackendGet } from "@/lib/gestao-auth";
import GestaoEditaisClient from "./GestaoEditaisClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Editais Cadastrados & Homologação",
  robots: { index: false, follow: false },
};

interface PanoramaEditais {
  certames: {
    id: string;
    codigo: string;
    slug: string;
    titulo: string;
    orgao_sigla: string;
    orgao_nome: string;
    numero_edital: string;
    modalidade_certame: string;
    status: string;
    versao_vigente: number;
    validade_meses: number;
    metodos_pagamento_aceitos: string[];
    exige_titulos_na_inscricao: boolean;
    contato_oficial_email: string;
    edital_pdf_sha256: string;
    tem_pdf_anexado: boolean;
    inscricao_aberta_agora: boolean;
    elaborado_por_id: string;
    ultimo_editor_id: string;
    homologado_por_id: string;
    cargos: {
      codigo: string;
      nome: string;
      vagas_imediatas: number;
    }[];
    total_retificacoes: number;
    total_revisoes: number;
  }[];
}

export default async function GestaoEditaisListPage({
  searchParams,
}: {
  searchParams: Promise<{ criado?: string; editado?: string }>;
}) {
  const params = await searchParams;
  const { session, token } = await requireStaffSession([
    "GESTOR_EDITAL",
    "HOMOLOGADOR",
    "AUDITOR_CONTROLE_INTERNO",
  ]);
  const panorama = await staffBackendGet<PanoramaEditais>("editais/", token);
  const ehGestor = session.operador.roles.includes("GESTOR_EDITAL");

  return (
    <section aria-labelledby="gestao-editais-heading">
      <div
        className="section-header"
        style={{
          marginBottom: "1.25rem",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: "1rem",
        }}
      >
        <div style={{ maxWidth: "680px" }}>
          <span className="section-eyebrow">Gestão de Editais • Controle &amp; Dupla Custódia</span>
          <h1 id="gestao-editais-heading" className="section-title">
            Editais Cadastrados &amp; Fila de Homologação
          </h1>
          <p className="section-lead">
            Controle central de todos os certames administrados pelo sistema, edição versionada,
            histórico auditável Antes/Depois e homologação em 4 olhos.
          </p>
        </div>

        {ehGestor ? (
          <Link href="/gestao/editais/novo" className="btn-solid-brand">
            + Cadastrar Novo Edital (PDF)
          </Link>
        ) : null}
      </div>

      <GestaoEditaisClient
        certames={panorama?.certames || []}
        roles={session.operador.roles}
        actorId={session.operador.actor_id}
        codigoRecemCriado={params.criado || ""}
        codigoRecemEditado={params.editado || ""}
      />
    </section>
  );
}
