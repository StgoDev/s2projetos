import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ResponsiveTable from "@/components/ResponsiveTable";
import { requireStaffSession, staffBackendGet } from "@/lib/gestao-auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Histórico Auditável de Edições do Edital",
  robots: { index: false, follow: false },
};

interface DiffCampoItem {
  escopo: string;
  campo: string;
  rotulo: string;
  antes: string;
  depois: string;
}

interface RevisaoItem {
  numero_revisao: number;
  tipo_evento: string;
  tipo_evento_label: string;
  actor_id: string;
  actor_role: string;
  occurred_at: string;
  motivo: string;
  status_no_momento: string;
  versao_antes: number;
  versao_depois: number;
  before_pdf_sha256: string;
  after_pdf_sha256: string;
  diff_campos: DiffCampoItem[];
  audit_entry_hash: string;
}

interface HistoricoPayload {
  codigo: string;
  slug: string;
  titulo: string;
  numero_edital: string;
  orgao_sigla: string;
  orgao_nome: string;
  status: string;
  versao_vigente: number;
  elaborado_por_id: string;
  ultimo_editor_id: string;
  homologado_por_id: string;
  revisoes: RevisaoItem[];
}

function formatBrFullTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default async function HistoricoEdicoesCertamePage({
  params,
}: {
  params: Promise<{ codigo: string }>;
}) {
  const { codigo } = await params;
  const { session, token } = await requireStaffSession([
    "GESTOR_EDITAL",
    "HOMOLOGADOR",
    "AUDITOR_CONTROLE_INTERNO",
  ]);
  const historico = await staffBackendGet<HistoricoPayload>(
    `editais/certames/${encodeURIComponent(codigo)}/historico`,
    token
  );

  if (!historico) {
    notFound();
  }

  const ehGestor = session.operador.roles.includes("GESTOR_EDITAL");
  const editavel = !["ENCERRADO", "ANULADO"].includes(historico.status);

  return (
    <section aria-labelledby="historico-edital-heading">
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
            Trilha Imutável Append-Only • Comparativo Antes e Depois
          </span>
          <h1 id="historico-edital-heading" className="section-title">
            Histórico de Edições: {historico.codigo}
          </h1>
          <p className="section-lead">
            {historico.orgao_sigla} ({historico.orgao_nome}) — Edital nº {historico.numero_edital} •{" "}
            Versão vigente <strong>v{historico.versao_vigente}</strong> ({historico.status}).
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          {ehGestor && editavel ? (
            <Link
              href={`/gestao/editais/${encodeURIComponent(historico.codigo)}/editar`}
              className="btn-solid-brand"
            >
              Editar este Edital
            </Link>
          ) : null}
          <Link href="/gestao/editais" className="btn-outline-brand">
            ← Voltar à Lista de Editais
          </Link>
        </div>
      </div>

      {/* Resumo de Responsáveis e Custódia */}
      <div className="card">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: "1rem",
          }}
        >
          <div>
            <div className="form-hint">Elaborador Inicial</div>
            <strong>
              <code>{historico.elaborado_por_id}</code>
            </strong>
          </div>
          <div>
            <div className="form-hint">Último Editor</div>
            <strong>
              <code>{historico.ultimo_editor_id || "(Sem edições posteriores)"}</code>
            </strong>
          </div>
          <div>
            <div className="form-hint">Homologador</div>
            <strong>
              <code>{historico.homologado_por_id || "(Aguardando homologação)"}</code>
            </strong>
          </div>
          <div>
            <div className="form-hint">Total de Eventos Registrados</div>
            <strong>{historico.revisoes.length} revisão(ões) imutável(is)</strong>
          </div>
        </div>
      </div>

      {/* Linha do Tempo de Revisões */}
      {historico.revisoes.length === 0 ? (
        <div className="card">
          <p style={{ margin: 0 }}>Nenhum evento de edição registrado para este certame.</p>
        </div>
      ) : (
        historico.revisoes.map((rev) => (
          <article
            key={rev.numero_revisao}
            className="card"
            aria-labelledby={`rev-heading-${rev.numero_revisao}`}
            style={{ borderLeft: "4px solid var(--primary)" }}
          >
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: "0.75rem",
                marginBottom: "0.75rem",
              }}
            >
              <div>
                <h2
                  id={`rev-heading-${rev.numero_revisao}`}
                  style={{ margin: 0, fontSize: "1.18rem" }}
                >
                  Revisão #{rev.numero_revisao} — {rev.tipo_evento_label}
                </h2>
                <div style={{ marginTop: "0.3rem", fontSize: "0.93rem" }}>
                  <strong>Quem executou:</strong> <code>{rev.actor_id}</code> (Papel:{" "}
                  <code>{rev.actor_role}</code>) • <strong>Data e Hora:</strong>{" "}
                  <strong>{formatBrFullTimestamp(rev.occurred_at)}</strong> (Horário de Brasília)
                </div>
              </div>

              <div style={{ textAlign: "right" }}>
                <span
                  className={
                    rev.status_no_momento === "RASCUNHO" ? "badge-warn" : "badge-status"
                  }
                >
                  {rev.status_no_momento}
                </span>
                <div className="form-hint" style={{ marginTop: "0.25rem" }}>
                  {rev.versao_antes !== rev.versao_depois ? (
                    <strong>
                      Versão v{rev.versao_antes} → v{rev.versao_depois}
                    </strong>
                  ) : (
                    <span>Versão v{rev.versao_depois}</span>
                  )}
                </div>
              </div>
            </div>

            {rev.motivo ? (
              <p
                style={{
                  margin: "0 0 0.85rem",
                  padding: "0.6rem 0.85rem",
                  background: "var(--bg-alt, #f8fafc)",
                  borderRadius: "6px",
                  fontSize: "0.92rem",
                }}
              >
                <strong>Motivo / Justificativa Registrada:</strong> {rev.motivo}
              </p>
            ) : null}

            {rev.diff_campos.length > 0 ? (
              <ResponsiveTable
                ariaLabel={`Comparativo de alterações da revisão ${rev.numero_revisao}`}
              >
              <table className="data-table data-table-stacked">
                <caption>
                  Comparativo exato das {rev.diff_campos.length} alteração(ões) da Revisão #
                  {rev.numero_revisao}
                </caption>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: "34%" }}>
                      Campo / Item Alterado
                    </th>
                    <th scope="col" style={{ width: "33%" }}>
                      Como Era Antes
                    </th>
                    <th scope="col" style={{ width: "33%" }}>
                      Como Ficou Depois
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rev.diff_campos.map((d, idx) => (
                    <tr key={`${rev.numero_revisao}-${idx}`}>
                      <td data-label="Campo / Item Alterado">
                        <strong>{d.rotulo}</strong>
                        <div className="form-hint">
                          <code>{d.escopo}</code>
                        </div>
                      </td>
                      <td
                        data-label="Como Era Antes"
                        style={{
                          background: "#fef2f2",
                          color: "#991b1b",
                          wordBreak: "break-word",
                        }}
                      >
                        {d.antes}
                      </td>
                      <td
                        data-label="Como Ficou Depois"
                        style={{
                          background: "#f0fdf4",
                          color: "#166534",
                          fontWeight: 600,
                          wordBreak: "break-word",
                        }}
                      >
                        {d.depois}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </ResponsiveTable>
            ) : null}

            {rev.audit_entry_hash ? (
              <div className="form-hint" style={{ marginTop: "0.75rem" }}>
                Assinatura Criptográfica na Trilha de Auditoria (<code>HMAC-SHA256</code>):{" "}
                <code>{rev.audit_entry_hash}</code>
              </div>
            ) : null}
          </article>
        ))
      )}
    </section>
  );
}
