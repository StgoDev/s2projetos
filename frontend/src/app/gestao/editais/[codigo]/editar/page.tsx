import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaffSession, staffBackendGet } from "@/lib/gestao-auth";
import EditarEditalClient from "./EditarEditalClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Editar Edital & Versionamento",
  robots: { index: false, follow: false },
};

interface DetalheEdicaoPayload {
  orgaos: {
    id: string;
    nome: string;
    sigla: string;
    cnpj: string;
    uf: string;
    esfera: string;
  }[];
  certame: {
    id: string;
    codigo: string;
    slug: string;
    titulo: string;
    orgao_id: string;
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
    elaborado_por_id: string;
    ultimo_editor_id: string;
    homologado_por_id: string;
    updated_at: string;
    total_revisoes: number;
    cargos: {
      codigo: string;
      nome: string;
      escolaridade: string;
      carga_horaria: string;
      remuneracao_inicial: string;
      taxa_inscricao: string;
      vagas_ac: number;
      vagas_pcd: number;
      vagas_ppp: number;
      vagas_imediatas: number;
      cadastro_reserva: number;
      possui_cadastro_reserva: boolean;
      inscritos_ativos: number;
    }[];
    cronograma: {
      codigo_etapa: string;
      titulo: string;
      inicio_em: string;
      fim_em: string;
      aberta_agora: boolean;
    }[];
  };
}

export default async function EditarEditalPage({
  params,
}: {
  params: Promise<{ codigo: string }>;
}) {
  const { codigo } = await params;
  const { session, token } = await requireStaffSession(["GESTOR_EDITAL"]);
  const payload = await staffBackendGet<DetalheEdicaoPayload>(
    `editais/certames/${encodeURIComponent(codigo)}`,
    token
  );

  if (!payload) {
    notFound();
  }

  const { certame, orgaos } = payload;
  const ehRascunho = certame.status === "RASCUNHO";

  return (
    <section aria-labelledby="editar-edital-heading">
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
        <div style={{ maxWidth: "700px" }}>
          <span className="section-eyebrow">
            {ehRascunho
              ? `Modo Edição de Rascunho (v${certame.versao_vigente})`
              : `Modo Edital Publicado • Nova Versão Consolidada (v${certame.versao_vigente} → v${certame.versao_vigente + 1})`}
          </span>
          <h1 id="editar-edital-heading" className="section-title">
            Editar Certame: {certame.codigo}
          </h1>
          <p className="section-lead">
            Toda alteração é comparada campo a campo com o estado atual e gravada de forma imutável
            no <strong>Histórico de Edições</strong> (quem editou, antes, depois e data/hora).
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          <Link
            href={`/gestao/editais/${encodeURIComponent(certame.codigo)}/historico`}
            className="btn-outline-brand"
          >
            Ver Histórico ({certame.total_revisoes || 1})
          </Link>
          <Link href="/gestao/editais" className="btn-outline-brand">
            ← Voltar à Lista
          </Link>
        </div>
      </div>

      <EditarEditalClient
        certame={certame}
        orgaos={orgaos}
        actorId={session.operador.actor_id}
      />
    </section>
  );
}
