/**
 * Domínio Orientado a Objetos para Máscaras e Validação de Contato e Endereço do Candidato
 * (SOLID SRP/OCP — Regra 05, LGPD Regra 01).
 */

export interface BrazilUfOption {
  readonly code: string;
  readonly label: string;
}

export const BRAZIL_UF_OPTIONS: readonly BrazilUfOption[] = [
  { code: "AC", label: "AC — Acre" },
  { code: "AL", label: "AL — Alagoas" },
  { code: "AP", label: "AP — Amapá" },
  { code: "AM", label: "AM — Amazonas" },
  { code: "BA", label: "BA — Bahia" },
  { code: "CE", label: "CE — Ceará" },
  { code: "DF", label: "DF — Distrito Federal" },
  { code: "ES", label: "ES — Espírito Santo" },
  { code: "GO", label: "GO — Goiás" },
  { code: "MA", label: "MA — Maranhão" },
  { code: "MT", label: "MT — Mato Grosso" },
  { code: "MS", label: "MS — Mato Grosso do Sul" },
  { code: "MG", label: "MG — Minas Gerais" },
  { code: "PA", label: "PA — Pará" },
  { code: "PB", label: "PB — Paraíba" },
  { code: "PR", label: "PR — Paraná" },
  { code: "PE", label: "PE — Pernambuco" },
  { code: "PI", label: "PI — Piauí" },
  { code: "RJ", label: "RJ — Rio de Janeiro" },
  { code: "RN", label: "RN — Rio Grande do Norte" },
  { code: "RS", label: "RS — Rio Grande do Sul" },
  { code: "RO", label: "RO — Rondônia" },
  { code: "RR", label: "RR — Roraima" },
  { code: "SC", label: "SC — Santa Catarina" },
  { code: "SP", label: "SP — São Paulo" },
  { code: "SE", label: "SE — Sergipe" },
  { code: "TO", label: "TO — Tocantins" },
] as const;

const VALID_UF_SET = new Set(BRAZIL_UF_OPTIONS.map((item) => item.code));

const VALID_ANATEL_DDDS = new Set([
  "11", "12", "13", "14", "15", "16", "17", "18", "19",
  "21", "22", "24", "27", "28",
  "31", "32", "33", "34", "35", "37", "38",
  "41", "42", "43", "44", "45", "46", "47", "48", "49",
  "51", "53", "54", "55",
  "61", "62", "63", "64", "65", "66", "67", "68", "69",
  "71", "73", "74", "75", "77", "79",
  "81", "82", "83", "84", "85", "86", "87", "88", "89",
  "91", "92", "93", "94", "95", "96", "97", "98", "99",
]);

export function onlyDigits(raw: string): string {
  return (raw || "").replace(/\D/g, "");
}

export class BrazilianPhoneMasker {
  /**
   * Máscara em tempo real para Celular / WhatsApp principal: `(00) 90000-0000` (11 dígitos).
   */
  public static formatMobile(raw: string): string {
    const digits = onlyDigits(raw).slice(0, 11);
    if (digits.length === 0) return "";
    if (digits.length <= 2) return `(${digits}`;
    if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
  }

  /**
   * Máscara adaptativa para Telefone Secundário / Recado:
   * `(00) 0000-0000` (fixo 10 dígitos) ou `(00) 90000-0000` (celular 11 dígitos).
   */
  public static formatHybrid(raw: string): string {
    const digits = onlyDigits(raw).slice(0, 11);
    if (digits.length === 0) return "";
    if (digits.length <= 2) return `(${digits}`;
    if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    if (digits.length <= 10) {
      return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6, 10)}`;
    }
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
  }

  public static validateMobileError(raw: string): string | null {
    const digits = onlyDigits(raw);
    if (!digits) {
      return "Informe seu Celular / WhatsApp principal com DDD no formato (00) 90000-0000.";
    }
    if (digits.length !== 11) {
      return "O Celular / WhatsApp principal deve conter 11 dígitos (DDD + número iniciado por 9).";
    }
    const ddd = digits.slice(0, 2);
    const local = digits.slice(2);
    if (!VALID_ANATEL_DDDS.has(ddd)) {
      return `O DDD (${ddd}) informado no Celular principal não é um DDD brasileiro válido.`;
    }
    if (local[0] !== "9") {
      return "O Celular / WhatsApp principal deve iniciar com o dígito 9 logo após o DDD.";
    }
    if (/^(\d)\1{7}$/.test(local.slice(1))) {
      return "Informe um número real de Celular / WhatsApp (sequência repetida inválida).";
    }
    return null;
  }

  public static validateSecondaryError(raw: string, primaryRaw: string): string | null {
    const digits = onlyDigits(raw);
    if (!digits) return null;

    if (digits.length !== 10 && digits.length !== 11) {
      return "O Telefone Secundário / Recado deve conter 10 dígitos (fixo) ou 11 dígitos (celular).";
    }
    const ddd = digits.slice(0, 2);
    const local = digits.slice(2);
    if (!VALID_ANATEL_DDDS.has(ddd)) {
      return `O DDD (${ddd}) informado no Telefone Secundário não é um DDD brasileiro válido.`;
    }
    if (digits.length === 11 && local[0] !== "9") {
      return "Se o Telefone Secundário tiver 11 dígitos (celular), deve iniciar com 9 após o DDD.";
    }
    if (digits.length === 10 && !["2", "3", "4", "5"].includes(local[0])) {
      return "Telefone fixo de 10 dígitos deve iniciar com 2, 3, 4 ou 5 após o DDD.";
    }
    if (/^(\d)\1+$/.test(local)) {
      return "O Telefone Secundário informado contém sequência repetida inválida.";
    }
    const primaryDigits = onlyDigits(primaryRaw);
    if (primaryDigits && digits === primaryDigits) {
      return "O Telefone Secundário deve ser diferente do Celular / WhatsApp principal.";
    }
    return null;
  }
}

export class PostalCodeMasker {
  /**
   * Máscara em tempo real de CEP: `00000-000` (8 dígitos).
   */
  public static format(raw: string): string {
    const digits = onlyDigits(raw).slice(0, 8);
    if (digits.length <= 5) return digits;
    return `${digits.slice(0, 5)}-${digits.slice(5, 8)}`;
  }

  public static validateError(raw: string): string | null {
    const digits = onlyDigits(raw);
    if (!digits) {
      return "Informe o CEP do seu endereço residencial no formato 00000-000.";
    }
    if (digits.length !== 8 || /^(\d)\1{7}$/.test(digits)) {
      return "Informe um CEP válido com 8 dígitos numéricos (ex.: 64230-000).";
    }
    return null;
  }
}

export class AddressTextNormalizer {
  public static formatRealtime(raw: string, maxLength = 160): string {
    return (raw || "")
      .toLocaleUpperCase("pt-BR")
      .replace(/[^A-ZÀ-ÖØ-Ý0-9'.,ºª/() -]/g, "")
      .slice(0, maxLength);
  }

  public static consolidate(raw: string, maxLength = 160): string {
    return AddressTextNormalizer.formatRealtime(raw, maxLength)
      .replace(/\s+/g, " ")
      .trim();
  }

  public static formatHouseNumberRealtime(raw: string): string {
    return (raw || "")
      .toLocaleUpperCase("pt-BR")
      .replace(/[^A-Z0-9 ./-]/g, "")
      .slice(0, 20);
  }

  public static consolidateHouseNumber(raw: string): string {
    const norm = AddressTextNormalizer.formatHouseNumberRealtime(raw)
      .replace(/\s+/g, " ")
      .trim();
    if (["SN", "S N", "SEM NUMERO"].includes(norm)) {
      return "S/N";
    }
    return norm;
  }
}

export interface CandidateContactAddressDraft {
  telefone_principal: string;
  telefone_secundario: string;
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
}

export interface CandidateContactAddressValidationFailure {
  readonly valid: false;
  readonly message: string;
  readonly fieldLabel: string;
  readonly targetElementId: string;
}

export interface CandidateContactAddressValidationSuccess {
  readonly valid: true;
  readonly normalized: CandidateContactAddressDraft;
}

export type CandidateContactAddressValidationResult =
  | CandidateContactAddressValidationFailure
  | CandidateContactAddressValidationSuccess;

export class CandidateContactAddressValidator {
  public static validate(
    draft: CandidateContactAddressDraft,
    idPrefix: string
  ): CandidateContactAddressValidationResult {
    const telPrincipalErr = BrazilianPhoneMasker.validateMobileError(draft.telefone_principal);
    if (telPrincipalErr) {
      return {
        valid: false,
        message: telPrincipalErr,
        fieldLabel: "Celular / WhatsApp Principal",
        targetElementId: `${idPrefix}-tel-principal`,
      };
    }

    const telSecErr = BrazilianPhoneMasker.validateSecondaryError(
      draft.telefone_secundario,
      draft.telefone_principal
    );
    if (telSecErr) {
      return {
        valid: false,
        message: telSecErr,
        fieldLabel: "Telefone Secundário / Recado",
        targetElementId: `${idPrefix}-tel-secundario`,
      };
    }

    const cepErr = PostalCodeMasker.validateError(draft.cep);
    if (cepErr) {
      return {
        valid: false,
        message: cepErr,
        fieldLabel: "CEP Residencial",
        targetElementId: `${idPrefix}-cep`,
      };
    }

    const logradouro = AddressTextNormalizer.consolidate(draft.logradouro, 160);
    if (logradouro.length < 3) {
      return {
        valid: false,
        message:
          "Informe o Logradouro completo do seu endereço residencial (Rua, Avenida, Travessa ou Povoado — mínimo de 3 caracteres).",
        fieldLabel: "Logradouro",
        targetElementId: `${idPrefix}-logradouro`,
      };
    }

    const numero = AddressTextNormalizer.consolidateHouseNumber(draft.numero);
    if (!numero || !/^(S\/N|[A-Z0-9][A-Z0-9 ./-]{0,19})$/.test(numero)) {
      return {
        valid: false,
        message:
          "Informe o Número da residência (ou clique em 'S/N' caso o endereço não possua numeração).",
        fieldLabel: "Número do Endereço",
        targetElementId: `${idPrefix}-numero`,
      };
    }

    const complemento = AddressTextNormalizer.consolidate(draft.complemento, 120);

    const bairro = AddressTextNormalizer.consolidate(draft.bairro, 100);
    if (bairro.length < 2) {
      return {
        valid: false,
        message: "Informe o Bairro, Distrito ou Localidade do seu endereço residencial.",
        fieldLabel: "Bairro / Distrito",
        targetElementId: `${idPrefix}-bairro`,
      };
    }

    const cidade = AddressTextNormalizer.consolidate(draft.cidade, 120);
    if (cidade.length < 2) {
      return {
        valid: false,
        message: "Informe a Cidade / Município onde você reside.",
        fieldLabel: "Cidade / Município",
        targetElementId: `${idPrefix}-cidade`,
      };
    }

    const uf = (draft.uf || "").trim().toUpperCase();
    if (!VALID_UF_SET.has(uf)) {
      return {
        valid: false,
        message: "Selecione o Estado (UF) do seu endereço residencial.",
        fieldLabel: "UF (Estado)",
        targetElementId: `${idPrefix}-uf`,
      };
    }

    return {
      valid: true,
      normalized: {
        telefone_principal: BrazilianPhoneMasker.formatMobile(draft.telefone_principal),
        telefone_secundario: BrazilianPhoneMasker.formatHybrid(draft.telefone_secundario),
        cep: PostalCodeMasker.format(draft.cep),
        logradouro,
        numero,
        complemento,
        bairro,
        cidade,
        uf,
      },
    };
  }
}
