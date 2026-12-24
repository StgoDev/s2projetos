import PageLoadingState from "@/components/PageLoadingState";

export default function CandidatoLoading() {
  return (
    <PageLoadingState
      eyebrow="Área do Candidato"
      title="Verificando sessão segura e carregando seus dados..."
      description="Consultando seu cadastro, inscrições, comprovantes e editais disponíveis."
      cardsCount={2}
    />
  );
}
