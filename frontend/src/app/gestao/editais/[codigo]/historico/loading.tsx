import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoHistoricoEditalLoading() {
  return (
    <PageLoadingState
      eyebrow="Gestão de Editais • Auditoria de Versões"
      title="Carregando histórico comparativo de edições do edital..."
      description="Consultando snapshots normativos e cadeia criptográfica HMAC-SHA256."
      cardsCount={2}
    />
  );
}
