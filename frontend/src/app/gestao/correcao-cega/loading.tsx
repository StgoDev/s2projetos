import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoCorrecaoCegaLoading() {
  return (
    <PageLoadingState
      eyebrow="Operação dos Certames • Segregação de Funções (SoD)"
      title="Carregando painel de correção às cegas..."
      description="Recuperando provas desidentificadas por código criptográfico sem exposição de PII."
      cardsCount={2}
    />
  );
}
