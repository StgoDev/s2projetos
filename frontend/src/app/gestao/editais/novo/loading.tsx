import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoNovoEditalLoading() {
  return (
    <PageLoadingState
      eyebrow="Gestão de Editais • Cadastro Assistido por PDF"
      title="Preparando assistente de cadastro de novo edital..."
      description="Carregando órgãos contratantes e estrutura normativa para importação de PDF."
      cardsCount={2}
    />
  );
}
