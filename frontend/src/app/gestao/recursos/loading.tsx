import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoRecursosLoading() {
  return (
    <PageLoadingState
      eyebrow="Operação dos Certames • Recursos, Gabarito & Classificação"
      title="Carregando julgamento de recursos e snapshots de classificação..."
      description="Consultando recursos protocolados, gabaritos oficiais e listas determinísticas."
      cardsCount={2}
    />
  );
}
