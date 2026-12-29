import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoConvocacaoLoading() {
  return (
    <PageLoadingState
      eyebrow="Operação dos Certames • Convocação RH & Auditoria"
      title="Carregando fila legal de convocação e trilha HMAC-SHA256..."
      description="Consultando ordem de alternância AC/cotas e registros imutáveis de auditoria."
      cardsCount={3}
    />
  );
}
