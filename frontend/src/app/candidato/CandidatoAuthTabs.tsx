"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import SuspendedNotice from "@/components/SuspendedNotice";
import {
  CandidateContactAddressValidator,
  type CandidateContactAddressDraft,
} from "@/domain/candidato/CandidateContactAddressPolicy";
import { CandidateEnrollmentGuideBus } from "@/domain/ui/CandidateEnrollmentGuideBus";
import { SystemNotice } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";
import CandidateContactAddressFields from "./CandidateContactAddressFields";

interface CandidatoAuthTabsProps {
  inscreverSlug?: string;
  inscreverEditalLabel?: string;
}

export default function CandidatoAuthTabs({
  inscreverSlug,
  inscreverEditalLabel,
}: CandidatoAuthTabsProps) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const [slugSelecionado, setSlugSelecionado] = useState(inscreverSlug || "");
  const [rotuloEditalSelecionado, setRotuloEditalSelecionado] = useState(
    inscreverEditalLabel || inscreverSlug || ""
  );
  const [aba, setAba] = useState<"login" | "cadastro">(inscreverSlug ? "cadastro" : "login");
  const [erro, setErro] = useState("");
  const [erroCampoId, setErroCampoId] = useState("");
  const [erroCampoLabel, setErroCampoLabel] = useState("");

  function pularParaCampoCadastro(elementId: string) {
    const el = document.getElementById(elementId) as HTMLElement | null;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => {
      el.focus({ preventScroll: true });
    }, 240);
  }

  const focarAbaECampo = useCallback((abaDestino: "login" | "cadastro") => {
    setErro("");
    setAba(abaDestino);
    window.requestAnimationFrame(() => {
      const targetId = abaDestino === "cadastro" ? "cad-nome" : "login-identificador";
      const inputEl = document.getElementById(targetId) as HTMLElement | null;
      if (inputEl) {
        inputEl.scrollIntoView({ behavior: "smooth", block: "center" });
        window.setTimeout(() => {
          inputEl.focus({ preventScroll: true });
        }, 260);
      }
    });
  }, []);

  const criarAvisoAjudaInscricao = useCallback(
    (rotuloEdital: string): SystemNotice =>
      SystemNotice.help(
        "Para preencher a ficha de inscrição deste edital, primeiro entre na sua conta ou conclua seu cadastro único de candidato.",
        {
          title: "Quase lá — Identifique-se para prosseguir à Inscrição",
          targetFieldLabel: rotuloEdital || "Edital selecionado",
          guidance:
            "1) Primeiro acesso? Clique em 'Criar Meu Cadastro Agora'. 2) Já possui conta? Clique em 'Já Tenho Cadastro (Entrar)'. Assim que entrar, o formulário de inscrição deste edital abrirá automaticamente.",
          secondaryAction: {
            label: "Criar Meu Cadastro Agora",
            primaryStyle: true,
            onClick: () => focarAbaECampo("cadastro"),
          },
          tertiaryAction: {
            label: "Já Tenho Cadastro (Entrar)",
            onClick: () => focarAbaECampo("login"),
          },
          dismissLabel: "Entendi, fechar ajuda",
        }
      ),
    [focarAbaECampo]
  );

  const [ajudaNotice, setAjudaNotice] = useState<SystemNotice | null>(() =>
    inscreverSlug
      ? SystemNotice.help(
          "Para preencher a ficha de inscrição deste edital, primeiro entre na sua conta ou conclua seu cadastro único de candidato.",
          {
            title: "Quase lá — Identifique-se para prosseguir à Inscrição",
            targetFieldLabel: inscreverEditalLabel || inscreverSlug,
            guidance:
              "1) Primeiro acesso? Clique em 'Criar Meu Cadastro Agora'. 2) Já possui conta? Clique em 'Já Tenho Cadastro (Entrar)'. Assim que entrar, o formulário de inscrição deste edital abrirá automaticamente.",
            dismissLabel: "Entendi, fechar ajuda",
          }
        )
      : null
  );

  // Anexa os callbacks interativos de salto guiado na montagem inicial de `?inscrever=...`
  useEffect(() => {
    if (inscreverSlug) {
      setSlugSelecionado(inscreverSlug);
      const label = inscreverEditalLabel || inscreverSlug;
      setRotuloEditalSelecionado(label);
      setAjudaNotice(criarAvisoAjudaInscricao(label));
    }
  }, [inscreverSlug, inscreverEditalLabel, criarAvisoAjudaInscricao]);

  // Escuta cliques em "Cadastrar / Entrar para se Inscrever" nos cards abaixo (mesmo na mesma URL)
  useEffect(() => {
    return CandidateEnrollmentGuideBus.subscribe(({ slug, editalLabel }) => {
      setSlugSelecionado(slug);
      setRotuloEditalSelecionado(editalLabel);
      setErro("");
      setAjudaNotice(criarAvisoAjudaInscricao(editalLabel));
    });
  }, [criarAvisoAjudaInscricao]);

  function abrirAjudaGeralInscricao() {
    setAjudaNotice(
      SystemNotice.help(
        slugSelecionado
          ? `Seu acesso já está vinculado ao certame "${rotuloEditalSelecionado}". Após entrar ou criar o cadastro, a ficha de inscrição abrirá direto.`
          : "Na Área do Candidato você realiza um único cadastro e pode se inscrever em qualquer edital aberto, emitir boleto, pedir isenção e anexar documentos.",
        {
          title: "Como realizar sua inscrição passo a passo",
          targetFieldLabel: slugSelecionado ? rotuloEditalSelecionado : undefined,
          guidance:
            "Passo 1: Crie seu cadastro único com CPF, Data de Nascimento e E-mail (ou entre se já tiver conta). Passo 2: Escolha o cargo e a modalidade (Ampla Concorrência ou Cotas). Passo 3: Gere seu protocolo e acompanhe pagamento, isenção e envio de comprovantes no painel.",
          secondaryAction: {
            label: "Ir para Criar Cadastro",
            primaryStyle: true,
            onClick: () => focarAbaECampo("cadastro"),
          },
          tertiaryAction: {
            label: "Ir para Login",
            onClick: () => focarAbaECampo("login"),
          },
        }
      )
    );
  }

  // Login state
  const [identificador, setIdentificador] = useState("");
  const [senhaLogin, setSenhaLogin] = useState("");

  // Cadastro state
  const [nomeCompleto, setNomeCompleto] = useState("");
  const [nomeSocial, setNomeSocial] = useState("");

  function formatarCaixaAltaTempoReal(valor: string): string {
    return valor.toLocaleUpperCase("pt-BR").replace(/[^A-ZÀ-ÖØ-Ý' -]/g, "");
  }

  function consolidarNomeCaixaAlta(valor: string): string {
    return formatarCaixaAltaTempoReal(valor).replace(/\s+/g, " ").trim();
  }

  function formatarMascaraCpf(valor: string): string {
    const digitos = valor.replace(/\D/g, "").slice(0, 11);
    if (digitos.length <= 3) return digitos;
    if (digitos.length <= 6) return `${digitos.slice(0, 3)}.${digitos.slice(3)}`;
    if (digitos.length <= 9) {
      return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6)}`;
    }
    return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-${digitos.slice(9, 11)}`;
  }

  function validarCpfDigitos(valor: string): boolean {
    const digitos = valor.replace(/\D/g, "");
    if (digitos.length !== 11 || /^(\d)\1{10}$/.test(digitos)) {
      return false;
    }
    for (const idx of [9, 10]) {
      let soma = 0;
      for (let num = 0; num < idx; num += 1) {
        soma += Number(digitos[num]) * (idx + 1 - num);
      }
      const dv = ((soma * 10) % 11) % 10;
      if (dv !== Number(digitos[idx])) {
        return false;
      }
    }
    return true;
  }

  const [cpf, setCpf] = useState("");
  const cpfDigitosCount = cpf.replace(/\D/g, "").length;
  const cpfInvalidoTempoReal = cpfDigitosCount === 11 && !validarCpfDigitos(cpf);

  function formatarCpfOuEmailLogin(novoValor: string, valorAnterior: string): string {
    const contemCaractereEmail = /[a-zA-Z@_]/.test(novoValor);
    if (!contemCaractereEmail) {
      return formatarMascaraCpf(novoValor);
    }
    if (valorAnterior && !/[a-zA-Z@_]/.test(valorAnterior)) {
      return novoValor.replace(/[.-]/g, "").trim();
    }
    return novoValor.trim();
  }

  const loginModoCpf = identificador.length > 0 && !/[a-zA-Z@_]/.test(identificador);
  const loginCpfDigitosCount = loginModoCpf ? identificador.replace(/\D/g, "").length : 0;
  const loginCpfInvalido = loginModoCpf && loginCpfDigitosCount === 11 && !validarCpfDigitos(identificador);

  const [dataNascimento, setDataNascimento] = useState("");
  const [email, setEmail] = useState("");
  const [contatoEndereco, setContatoEndereco] = useState<CandidateContactAddressDraft>({
    telefone_principal: "",
    telefone_secundario: "",
    cep: "",
    logradouro: "",
    numero: "",
    complemento: "",
    bairro: "",
    cidade: "",
    uf: "PI",
  });
  const [senhaCadastro, setSenhaCadastro] = useState("");
  const [confirmarSenha, setConfirmarSenha] = useState("");

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setErro("");

    if (loginModoCpf && !validarCpfDigitos(identificador)) {
      setErro("O CPF informado é inválido. Confira os 11 dígitos ou entre com seu e-mail.");
      return;
    }

    const destino = slugSelecionado
      ? `/candidato/inscrever/${encodeURIComponent(slugSelecionado)}`
      : undefined;

    await runAction(
      "candidato-login",
      "Autenticando seu acesso e carregando a Área do Candidato",
      async () => {
        try {
          const resp = await fetch("/api/candidato/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              identificador,
              senha: senhaLogin,
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha na autenticação. Verifique seu CPF/e-mail e senha.");
            return false;
          }
          return true;
        } catch {
          setErro("Não foi possível conectar ao servidor. Tente novamente.");
          return false;
        }
      },
      destino ? { redirectTo: destino } : { refreshOnSuccess: true }
    );
  }

  async function handleCadastro(e: FormEvent) {
    e.preventDefault();
    setErro("");
    setErroCampoId("");
    setErroCampoLabel("");

    const nomeCivilPadronizado = consolidarNomeCaixaAlta(nomeCompleto);
    const nomeSocialPadronizado = consolidarNomeCaixaAlta(nomeSocial);
    setNomeCompleto(nomeCivilPadronizado);
    setNomeSocial(nomeSocialPadronizado);

    if (nomeCivilPadronizado.length < 5 || !nomeCivilPadronizado.includes(" ")) {
      setErroCampoId("cad-nome");
      setErroCampoLabel("Nome Civil Completo");
      setErro("Informe seu Nome Civil Completo (nome e sobrenome) utilizando apenas letras.");
      return;
    }

    if (!validarCpfDigitos(cpf)) {
      setErroCampoId("cad-cpf");
      setErroCampoLabel("CPF");
      setErro("O CPF informado é inválido. Confira os 11 dígitos digitados.");
      return;
    }

    if (!dataNascimento) {
      setErroCampoId("cad-nascimento");
      setErroCampoLabel("Data de Nascimento");
      setErro("Informe sua Data de Nascimento.");
      return;
    }

    if (!email.trim() || !email.includes("@")) {
      setErroCampoId("cad-email");
      setErroCampoLabel("E-mail Principal");
      setErro("Informe um endereço de E-mail Principal válido.");
      return;
    }

    const validacaoContatoEndereco = CandidateContactAddressValidator.validate(
      contatoEndereco,
      "cad"
    );
    if (!validacaoContatoEndereco.valid) {
      setErroCampoId(validacaoContatoEndereco.targetElementId);
      setErroCampoLabel(validacaoContatoEndereco.fieldLabel);
      setErro(validacaoContatoEndereco.message);
      return;
    }
    setContatoEndereco(validacaoContatoEndereco.normalized);

    if (senhaCadastro.length < 8) {
      setErroCampoId("cad-senha");
      setErroCampoLabel("Senha");
      setErro("A senha de acesso deve conter no mínimo 8 caracteres.");
      return;
    }

    if (senhaCadastro !== confirmarSenha) {
      setErroCampoId("cad-confirma-senha");
      setErroCampoLabel("Confirmar Senha");
      setErro("A confirmação de senha não coincide com a senha digitada.");
      return;
    }

    const destino = slugSelecionado
      ? `/candidato/inscrever/${encodeURIComponent(slugSelecionado)}`
      : undefined;

    await runAction(
      "candidato-cadastro",
      "Criando seu cadastro seguro e abrindo a Área do Candidato",
      async () => {
        try {
          const resp = await fetch("/api/candidato/cadastro", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              nome_completo: nomeCivilPadronizado,
              nome_social: nomeSocialPadronizado,
              cpf,
              email,
              data_nascimento: dataNascimento,
              ...validacaoContatoEndereco.normalized,
              senha: senhaCadastro,
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Não foi possível concluir seu cadastro.");
            return false;
          }
          return true;
        } catch {
          setErro("Não foi possível conectar ao servidor. Tente novamente.");
          return false;
        }
      },
      destino ? { redirectTo: destino } : { refreshOnSuccess: true }
    );
  }

  return (
    <div className="card">
      <div
        className="tab-bar"
        role="tablist"
        aria-label="Acesso ou cadastro do candidato"
        style={{ justifyContent: "space-between", alignItems: "center" }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          <button
            type="button"
            role="tab"
            id="tab-login"
            aria-selected={aba === "login"}
            aria-controls="painel-login"
            className={`tab-btn ${aba === "login" ? "tab-btn-active" : ""}`}
            onClick={() => {
              setErro("");
              setAba("login");
            }}
          >
            Já tenho cadastro (Entrar)
          </button>
          <button
            type="button"
            role="tab"
            id="tab-cadastro"
            aria-selected={aba === "cadastro"}
            aria-controls="painel-cadastro"
            className={`tab-btn ${aba === "cadastro" ? "tab-btn-active" : ""}`}
            onClick={() => {
              setErro("");
              setAba("cadastro");
            }}
          >
            Criar meu Cadastro de Candidato
          </button>
        </div>

        <button
          type="button"
          className="btn-help-inline"
          onClick={abrirAjudaGeralInscricao}
        >
          <span className="btn-help-badge" aria-hidden="true">
            ?
          </span>
          <span>Como me inscrever?</span>
        </button>
      </div>

      {slugSelecionado ? (
        <div
          style={{
            marginBottom: "1rem",
            padding: "0.55rem 0.85rem",
            borderRadius: "8px",
            background: "#f0f9ff",
            border: "1px solid #bae6fd",
            fontSize: "0.88rem",
            color: "#0c4a6e",
          }}
        >
          <strong>Inscrição vinculada:</strong> <code>{rotuloEditalSelecionado}</code> — após entrar
          ou concluir o cadastro abaixo, sua ficha de inscrição abrirá automaticamente.
        </div>
      ) : null}

      <ProcessingNoticeBar state={opState} />

      <SuspendedNotice
        notice={
          erro
            ? SystemNotice.error(erro, {
                title:
                  aba === "login"
                    ? "Não foi possível entrar na Área do Candidato"
                    : "Verifique os dados obrigatórios do seu cadastro",
                targetFieldLabel: erroCampoLabel || undefined,
                secondaryAction:
                  aba === "cadastro" &&
                  /(cpf|e-mail|email).*(já cadastrad|ja cadastrad|já existe)/i.test(erro)
                    ? {
                        label: "Ir para Aba Já Tenho Cadastro (Entrar)",
                        onClick: () => {
                          if (!identificador && cpf) {
                            setIdentificador(cpf);
                          }
                          setAba("login");
                        },
                      }
                    : erroCampoId
                      ? {
                          label: "↑ Ir Direto para o Campo com Erro",
                          primaryStyle: true,
                          onClick: () => pularParaCampoCadastro(erroCampoId),
                        }
                      : undefined,
              })
            : ajudaNotice
        }
        onDismiss={() => {
          if (erro) {
            setErro("");
            setErroCampoId("");
            setErroCampoLabel("");
          } else {
            setAjudaNotice(null);
          }
        }}
      />

      {aba === "login" ? (
        <form
          id="painel-login"
          role="tabpanel"
          aria-labelledby="tab-login"
          onSubmit={handleLogin}
        >
          <div className="form-grid-12">
            <div className="form-field col-6">
              <label htmlFor="login-identificador" className="form-label">
                CPF ou E-mail Cadastrado
              </label>
              <input
                id="login-identificador"
                type="text"
                required
                autoComplete="username"
                aria-invalid={loginCpfInvalido}
                aria-describedby="login-identificador-hint"
                className="form-input"
                style={loginCpfInvalido ? { borderColor: "#dc2626" } : undefined}
                value={identificador}
                onChange={(e) =>
                  setIdentificador(formatarCpfOuEmailLogin(e.target.value, identificador))
                }
                placeholder="000.000.000-00 ou seu@email.com"
              />
              <p
                id="login-identificador-hint"
                className="form-hint"
                style={loginCpfInvalido ? { color: "#b91c1c", fontWeight: 600 } : undefined}
              >
                {loginCpfInvalido
                  ? "CPF inválido — confira os números digitados."
                  : "Ao digitar números, a máscara de CPF (000.000.000-00) é aplicada automaticamente."}
              </p>
            </div>

            <div className="form-field col-6">
              <label htmlFor="login-senha" className="form-label">
                Senha de Acesso
              </label>
              <input
                id="login-senha"
                type="password"
                required
                autoComplete="current-password"
                className="form-input"
                value={senhaLogin}
                onChange={(e) => setSenhaLogin(e.target.value)}
                placeholder="Digite sua senha"
              />
            </div>
          </div>

          <div className="form-actions-bar">
            <AsyncActionButton
              type="submit"
              className="btn-solid-brand"
              loading={isActionBusy("candidato-login")}
              anyBusy={isBusy}
              loadingLabel="Autenticando e abrindo seu painel..."
            >
              Entrar na Área do Candidato
            </AsyncActionButton>
          </div>
        </form>
      ) : (
        <form
          id="painel-cadastro"
          role="tabpanel"
          aria-labelledby="tab-cadastro"
          onSubmit={handleCadastro}
        >
          <p className="form-hint" style={{ marginTop: 0, marginBottom: "1.25rem" }}>
            Seus dados são protegidos com criptografia em nível de aplicação conforme a LGPD (Lei
            nº 13.709/2018) e sessão segura <code>HttpOnly</code>.
          </p>

          <div className="form-grid-12">
            {/* Linha 1: Nome Civil Completo em largura total (CAIXA ALTA padronizada) */}
            <div className="form-field col-12">
              <label htmlFor="cad-nome" className="form-label">
                Nome Civil Completo *
              </label>
              <input
                id="cad-nome"
                type="text"
                required
                autoComplete="name"
                aria-describedby="cad-nome-hint"
                className="form-input"
                value={nomeCompleto}
                onChange={(e) => setNomeCompleto(formatarCaixaAltaTempoReal(e.target.value))}
                onBlur={() => setNomeCompleto(consolidarNomeCaixaAlta(nomeCompleto))}
                placeholder="Digite seu nome completo conforme documento oficial de identificação"
              />
              <p id="cad-nome-hint" className="form-hint">
                Padronizado automaticamente em LETRAS MAIÚSCULAS (sem números ou abreviações).
              </p>
            </div>

            {/* Linha 2: Nome Social em largura total (CAIXA ALTA padronizada) */}
            <div className="form-field col-12">
              <label htmlFor="cad-nome-social" className="form-label">
                Nome Social (opcional — Decreto nº 8.727/2016)
              </label>
              <input
                id="cad-nome-social"
                type="text"
                aria-describedby="cad-nome-social-hint"
                className="form-input"
                value={nomeSocial}
                onChange={(e) => setNomeSocial(formatarCaixaAltaTempoReal(e.target.value))}
                onBlur={() => setNomeSocial(consolidarNomeCaixaAlta(nomeSocial))}
                placeholder="Preencha apenas se desejar tratamento pelo nome social nas publicações"
              />
              <p id="cad-nome-social-hint" className="form-hint">
                Quando preenchido, também é padronizado automaticamente em CAIXA ALTA.
              </p>
            </div>

            {/* Linha 3: CPF + Data de Nascimento lado a lado (50% / 50%) perfeitamente alinhados */}
            <div className="form-field col-6">
              <label htmlFor="cad-cpf" className="form-label">
                CPF *
              </label>
              <input
                id="cad-cpf"
                type="text"
                required
                maxLength={14}
                inputMode="numeric"
                aria-invalid={cpfInvalidoTempoReal}
                aria-describedby="cad-cpf-hint"
                className="form-input"
                style={cpfInvalidoTempoReal ? { borderColor: "#dc2626" } : undefined}
                value={cpf}
                onChange={(e) => setCpf(formatarMascaraCpf(e.target.value))}
                placeholder="000.000.000-00"
              />
              <p
                id="cad-cpf-hint"
                className="form-hint"
                style={
                  cpfInvalidoTempoReal ? { color: "#b91c1c", fontWeight: 600 } : undefined
                }
              >
                {cpfInvalidoTempoReal
                  ? "CPF inválido — confira os números digitados."
                  : "Pontuação aplicada automaticamente. Em listas públicas será exibido como ***.123.456-**."}
              </p>
            </div>

            <div className="form-field col-6">
              <label htmlFor="cad-nascimento" className="form-label">
                Data de Nascimento *
              </label>
              <input
                id="cad-nascimento"
                type="date"
                required
                aria-describedby="cad-nasc-hint"
                className="form-input"
                value={dataNascimento}
                onChange={(e) => setDataNascimento(e.target.value)}
              />
              <p id="cad-nasc-hint" className="form-hint">
                Utilizada nos critérios legais de idade (Estatuto da Pessoa Idosa).
              </p>
            </div>

            {/* Linha 4: E-mail Principal em largura total para visualização integral */}
            <div className="form-field col-12">
              <label htmlFor="cad-email" className="form-label">
                E-mail Principal *
              </label>
              <input
                id="cad-email"
                type="email"
                required
                autoComplete="email"
                className="form-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu.nome@exemplo.com.br"
              />
            </div>

            {/* Bloco Obrigatório: Contato com Máscara e Endereço Residencial Completo */}
            <div className="col-12" style={{ marginTop: "0.35rem" }}>
              <strong style={{ fontSize: "0.95rem", color: "var(--navy-900)" }}>
                Contato e Endereço Residencial (Obrigatórios)
              </strong>
              <p className="form-hint" style={{ margin: "0.15rem 0 0" }}>
                Informações essenciais para registro de boleto bancário, alocação de prova e
                convocação oficial (criptografadas sob a LGPD).
              </p>
            </div>

            <CandidateContactAddressFields
              idPrefix="cad"
              value={contatoEndereco}
              disabled={isBusy}
              onChange={setContatoEndereco}
            />

            {/* Linha Final: Senha + Confirmação lado a lado (50% / 50%) alinhadas */}
            <div className="form-field col-6">
              <label htmlFor="cad-senha" className="form-label">
                Criar Senha (mínimo 8 caracteres) *
              </label>
              <input
                id="cad-senha"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                className="form-input"
                value={senhaCadastro}
                onChange={(e) => setSenhaCadastro(e.target.value)}
                placeholder="Mínimo de 8 caracteres"
              />
            </div>

            <div className="form-field col-6">
              <label htmlFor="cad-confirma-senha" className="form-label">
                Confirmar Senha *
              </label>
              <input
                id="cad-confirma-senha"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                className="form-input"
                value={confirmarSenha}
                onChange={(e) => setConfirmarSenha(e.target.value)}
                placeholder="Repita a senha criada"
              />
            </div>
          </div>

          <div className="form-actions-bar">
            <AsyncActionButton
              type="submit"
              className="btn-solid-brand"
              loading={isActionBusy("candidato-cadastro")}
              anyBusy={isBusy}
              loadingLabel="Criando cadastro e abrindo painel..."
            >
              Concluir Cadastro e Acessar Painel
            </AsyncActionButton>
          </div>
        </form>
      )}
    </div>
  );
}
