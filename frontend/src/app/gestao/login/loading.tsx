import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoLoginLoading() {
  return (
    <PageLoadingState
      eyebrow="Gestão Interna • Autenticação Corporativa"
      title="Carregando acesso restrito da equipe..."
      description="Preparando ambiente seguro de identificação administrativa."
      cardsCount={1}
    />
  );
}
