import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoEditarEditalLoading() {
  return (
    <PageLoadingState
      eyebrow="Gestão de Editais • Edição Versionada"
      title="Carregando dados do edital, cargos e cronograma..."
      description="Sincronizando versão vigente, travas de cargos com inscritos e documento PDF oficial."
      cardsCount={2}
    />
  );
}
