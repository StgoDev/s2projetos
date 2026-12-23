import type { Metadata } from "next";
import { requireStaffSession, staffBackendGet } from "@/lib/gestao-auth";
import CorrecaoCegaClient from "./CorrecaoCegaClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Correção às Cegas — Gestão Interna",
  robots: {
    index: false,
    follow: false,
  },
};

interface PanoramaCego {
  cargos: {
    id: string;
    certame_codigo: string;
    codigo: string;
    nome: string;
  }[];
  itens: {
    cargo_id: string;
    cargo_codigo: string;
    codigo_anonimo: string;
    aberto: boolean;
    nota_lancada: boolean;
    nota_discursiva: string;
    nota_titulos: string;
  }[];
}

export default async function PainelCorrecaoCegaPage() {
  const { session, token } = await requireStaffSession([
    "AVALIADOR",
    "HOMOLOGADOR",
    "GESTOR_EDITAL",
  ]);
  const dados = await staffBackendGet<PanoramaCego>("avaliacao/correcao-cega", token);

  return (
    <section aria-labelledby="titulo-banca-cega">
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <span className="section-eyebrow">Módulo Administrativo 03 • Impessoalidade</span>
        <h1 id="titulo-banca-cega" className="section-title">
          Correção às Cegas (Segregação de Funções)
        </h1>
        <p className="section-lead">
          Em cumprimento ao Art. 37 da CF/88, este painel opera exclusivamente sobre{" "}
          <code>codigo_anonimo</code> até a assinatura formal de{" "}
          <code>BLIND_ENVELOPE_OPENED</code>.
        </p>
      </div>

      <CorrecaoCegaClient
        cargos={dados?.cargos || []}
        itens={dados?.itens || []}
        roles={session.operador.roles}
      />
    </section>
  );
}
