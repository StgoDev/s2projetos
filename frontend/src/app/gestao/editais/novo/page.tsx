import type { Metadata } from "next";
import Link from "next/link";
import { requireStaffSession, staffBackendGet } from "@/lib/gestao-auth";
import NovoEditalWizardClient from "./NovoEditalWizardClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Cadastrar Novo Edital (PDF)",
  robots: { index: false, follow: false },
};

interface PanoramaOrgaos {
  orgaos: {
    id: string;
    nome: string;
    sigla: string;
    cnpj: string;
    uf: string;
    esfera: string;
  }[];
}

export default async function NovoEditalPdfPage() {
  const { session, token } = await requireStaffSession(["GESTOR_EDITAL"]);
  const panorama = await staffBackendGet<PanoramaOrgaos>("editais/", token);

  return (
    <section aria-labelledby="novo-edital-page-heading">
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
          <span className="section-eyebrow">Gestão de Editais • Fluxo PDF-First</span>
          <h1 id="novo-edital-page-heading" className="section-title">
            Cadastrar Novo Edital a partir do PDF
          </h1>
          <p className="section-lead">
            Importe o PDF oficial enviado pelo órgão contratante para extrair automaticamente órgão,
            cargos, cotas, forma de pagamento, cronograma físico e hash <code>SHA-256</code>.
          </p>
        </div>

        <Link href="/gestao/editais" className="btn-outline-brand">
          ← Ver Editais Cadastrados
        </Link>
      </div>

      <NovoEditalWizardClient
        orgaos={panorama?.orgaos || []}
        actorId={session.operador.actor_id}
      />
    </section>
  );
}
