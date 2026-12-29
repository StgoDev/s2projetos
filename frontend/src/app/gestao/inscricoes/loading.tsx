import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoInscricoesLoading() {
  return (
    <PageLoadingState
      eyebrow="Operação dos Certames • Inscrições, Isenções & Financeiro"
      title="Carregando inscrições paginadas e fila de isenção..."
      description="Consultando registros de candidatos, comprovantes e conciliação financeira."
      cardsCount={3}
    />
  );
}
