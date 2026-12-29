"use client";

import { useRef, useState } from "react";
import InlineSpinner from "@/components/InlineSpinner";
import {
  AddressTextNormalizer,
  BRAZIL_UF_OPTIONS,
  BrazilianPhoneMasker,
  onlyDigits,
  PostalCodeMasker,
  type CandidateContactAddressDraft,
} from "@/domain/candidato/CandidateContactAddressPolicy";

interface CandidateContactAddressFieldsProps {
  idPrefix: string;
  value: CandidateContactAddressDraft;
  disabled?: boolean;
  onChange: (next: CandidateContactAddressDraft) => void;
}

/**
 * Bloco reutilizável OOP (SOLID SRP / DRY) para campos obrigatórios de Contato e Endereço
 * Residencial com máscaras em tempo real (`(00) 90000-0000` e `00000-000`), autopreenchimento
 * assistido por CEP e atalho `S/N`.
 */
export default function CandidateContactAddressFields({
  idPrefix,
  value,
  disabled = false,
  onChange,
}: CandidateContactAddressFieldsProps) {
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [avisoCep, setAvisoCep] = useState("");
  const ultimoCepConsultadoRef = useRef("");

  const telPrincipalDigits = onlyDigits(value.telefone_principal);
  const telPrincipalInvalido =
    telPrincipalDigits.length === 11 &&
    BrazilianPhoneMasker.validateMobileError(value.telefone_principal) !== null;

  const telSecDigits = onlyDigits(value.telefone_secundario);
  const telSecInvalido =
    telSecDigits.length >= 10 &&
    BrazilianPhoneMasker.validateSecondaryError(
      value.telefone_secundario,
      value.telefone_principal
    ) !== null;

  const cepDigits = onlyDigits(value.cep);
  const cepInvalido =
    cepDigits.length === 8 && PostalCodeMasker.validateError(value.cep) !== null;

  function patchField<K extends keyof CandidateContactAddressDraft>(
    field: K,
    fieldVal: CandidateContactAddressDraft[K]
  ) {
    onChange({
      ...value,
      [field]: fieldVal,
    });
  }

  async function consultarCepAssistido(rawCep: string) {
    const digits = onlyDigits(rawCep);
    if (digits.length !== 8 || PostalCodeMasker.validateError(digits) !== null) {
      return;
    }
    if (ultimoCepConsultadoRef.current === digits) {
      return;
    }
    ultimoCepConsultadoRef.current = digits;
    setBuscandoCep(true);
    setAvisoCep("");

    try {
      const resp = await fetch(`/api/candidato/cep/${encodeURIComponent(digits)}`, {
        cache: "no-store",
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        found?: boolean;
        logradouro?: string;
        bairro?: string;
        cidade?: string;
        uf?: string;
      };
      if (data.found) {
        onChange({
          ...value,
          cep: PostalCodeMasker.format(digits),
          logradouro: data.logradouro || value.logradouro,
          bairro: data.bairro || value.bairro,
          cidade: data.cidade || value.cidade,
          uf: data.uf || value.uf,
        });
        setAvisoCep("Endereço localizado pelo CEP. Confira e informe o número do imóvel.");
      } else {
        setAvisoCep("CEP não localizado na base automática — preencha os campos abaixo manualmente.");
      }
    } catch {
      // Mantém digitação manual 100% livre
    } finally {
      setBuscandoCep(false);
    }
  }

  return (
    <>
      {/* Bloco de Contato com Máscara Automática */}
      <div className="form-field col-6">
        <label htmlFor={`${idPrefix}-tel-principal`} className="form-label">
          Celular / WhatsApp Principal (com DDD) *
        </label>
        <input
          id={`${idPrefix}-tel-principal`}
          type="tel"
          required
          maxLength={15}
          inputMode="numeric"
          autoComplete="tel-national"
          disabled={disabled}
          aria-invalid={telPrincipalInvalido}
          aria-describedby={`${idPrefix}-tel-principal-hint`}
          className="form-input"
          style={telPrincipalInvalido ? { borderColor: "#dc2626" } : undefined}
          value={value.telefone_principal}
          onChange={(e) =>
            patchField("telefone_principal", BrazilianPhoneMasker.formatMobile(e.target.value))
          }
          placeholder="(86) 99999-0000"
        />
        <p
          id={`${idPrefix}-tel-principal-hint`}
          className="form-hint"
          style={telPrincipalInvalido ? { color: "#b91c1c", fontWeight: 600 } : undefined}
        >
          {telPrincipalInvalido
            ? BrazilianPhoneMasker.validateMobileError(value.telefone_principal)
            : "Máscara automática (00) 90000-0000 para avisos oficiais e convocação."}
        </p>
      </div>

      <div className="form-field col-6">
        <label htmlFor={`${idPrefix}-tel-secundario`} className="form-label">
          Telefone Secundário / Recado (opcional)
        </label>
        <input
          id={`${idPrefix}-tel-secundario`}
          type="tel"
          maxLength={15}
          inputMode="numeric"
          disabled={disabled}
          aria-invalid={telSecInvalido}
          aria-describedby={`${idPrefix}-tel-secundario-hint`}
          className="form-input"
          style={telSecInvalido ? { borderColor: "#dc2626" } : undefined}
          value={value.telefone_secundario}
          onChange={(e) =>
            patchField("telefone_secundario", BrazilianPhoneMasker.formatHybrid(e.target.value))
          }
          placeholder="(86) 3322-0000 ou (86) 98888-0000"
        />
        <p
          id={`${idPrefix}-tel-secundario-hint`}
          className="form-hint"
          style={telSecInvalido ? { color: "#b91c1c", fontWeight: 600 } : undefined}
        >
          {telSecInvalido
            ? BrazilianPhoneMasker.validateSecondaryError(
                value.telefone_secundario,
                value.telefone_principal
              )
            : "Aceita telefone fixo (10 dígitos) ou segundo celular (11 dígitos)."}
        </p>
      </div>

      {/* Bloco de Endereço Residencial Completo */}
      <div className="form-field col-4">
        <label htmlFor={`${idPrefix}-cep`} className="form-label">
          CEP Residencial *
        </label>
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
          <input
            id={`${idPrefix}-cep`}
            type="text"
            required
            maxLength={9}
            inputMode="numeric"
            autoComplete="postal-code"
            disabled={disabled}
            aria-invalid={cepInvalido}
            aria-describedby={`${idPrefix}-cep-hint`}
            className="form-input"
            style={cepInvalido ? { borderColor: "#dc2626" } : undefined}
            value={value.cep}
            onChange={(e) => {
              const formatted = PostalCodeMasker.format(e.target.value);
              patchField("cep", formatted);
              if (onlyDigits(formatted).length === 8) {
                void consultarCepAssistido(formatted);
              } else {
                setAvisoCep("");
              }
            }}
            placeholder="64230-000"
          />
          {buscandoCep ? <InlineSpinner size={18} /> : null}
        </div>
        <p
          id={`${idPrefix}-cep-hint`}
          className="form-hint"
          style={cepInvalido ? { color: "#b91c1c", fontWeight: 600 } : undefined}
        >
          {cepInvalido
            ? PostalCodeMasker.validateError(value.cep)
            : avisoCep || "Máscara automática 00000-000."}
        </p>
      </div>

      <div className="form-field col-8">
        <label htmlFor={`${idPrefix}-logradouro`} className="form-label">
          Logradouro (Rua, Avenida, Travessa ou Povoado) *
        </label>
        <input
          id={`${idPrefix}-logradouro`}
          type="text"
          required
          autoComplete="address-line1"
          disabled={disabled}
          className="form-input"
          value={value.logradouro}
          onChange={(e) =>
            patchField("logradouro", AddressTextNormalizer.formatRealtime(e.target.value, 160))
          }
          onBlur={() =>
            patchField("logradouro", AddressTextNormalizer.consolidate(value.logradouro, 160))
          }
          placeholder="EX.: RUA SETE DE SETEMBRO / POVOADO BARRA DO LONGA"
        />
      </div>

      <div className="form-field col-4">
        <label htmlFor={`${idPrefix}-numero`} className="form-label">
          Número *
        </label>
        <div style={{ display: "flex", gap: "0.4rem" }}>
          <input
            id={`${idPrefix}-numero`}
            type="text"
            required
            disabled={disabled}
            className="form-input"
            value={value.numero}
            onChange={(e) =>
              patchField("numero", AddressTextNormalizer.formatHouseNumberRealtime(e.target.value))
            }
            onBlur={() =>
              patchField("numero", AddressTextNormalizer.consolidateHouseNumber(value.numero))
            }
            placeholder="Ex.: 145 ou S/N"
          />
          <button
            type="button"
            className="btn-outline-brand"
            disabled={disabled}
            onClick={() => patchField("numero", "S/N")}
            title="Preencher como Sem Número (S/N)"
            style={{ whiteSpace: "nowrap", padding: "0.45rem 0.65rem", fontSize: "0.8rem" }}
          >
            S/N
          </button>
        </div>
      </div>

      <div className="form-field col-8">
        <label htmlFor={`${idPrefix}-complemento`} className="form-label">
          Complemento / Ponto de Referência (opcional)
        </label>
        <input
          id={`${idPrefix}-complemento`}
          type="text"
          autoComplete="address-line2"
          disabled={disabled}
          className="form-input"
          value={value.complemento}
          onChange={(e) =>
            patchField("complemento", AddressTextNormalizer.formatRealtime(e.target.value, 120))
          }
          onBlur={() =>
            patchField("complemento", AddressTextNormalizer.consolidate(value.complemento, 120))
          }
          placeholder="EX.: APTO 201, BLOCO B, PRÓXIMO À PRAÇA MATRIZ"
        />
      </div>

      <div className="form-field col-5">
        <label htmlFor={`${idPrefix}-bairro`} className="form-label">
          Bairro / Distrito / Localidade *
        </label>
        <input
          id={`${idPrefix}-bairro`}
          type="text"
          required
          disabled={disabled}
          className="form-input"
          value={value.bairro}
          onChange={(e) =>
            patchField("bairro", AddressTextNormalizer.formatRealtime(e.target.value, 100))
          }
          onBlur={() =>
            patchField("bairro", AddressTextNormalizer.consolidate(value.bairro, 100))
          }
          placeholder="EX.: CENTRO"
        />
      </div>

      <div className="form-field col-4">
        <label htmlFor={`${idPrefix}-cidade`} className="form-label">
          Cidade / Município *
        </label>
        <input
          id={`${idPrefix}-cidade`}
          type="text"
          required
          autoComplete="address-level2"
          disabled={disabled}
          className="form-input"
          value={value.cidade}
          onChange={(e) =>
            patchField("cidade", AddressTextNormalizer.formatRealtime(e.target.value, 120))
          }
          onBlur={() =>
            patchField("cidade", AddressTextNormalizer.consolidate(value.cidade, 120))
          }
          placeholder="EX.: BURITI DOS LOPES"
        />
      </div>

      <div className="form-field col-3">
        <label htmlFor={`${idPrefix}-uf`} className="form-label">
          UF (Estado) *
        </label>
        <select
          id={`${idPrefix}-uf`}
          required
          autoComplete="address-level1"
          disabled={disabled}
          className="form-select"
          value={value.uf}
          onChange={(e) => patchField("uf", e.target.value)}
        >
          <option value="">Selecione...</option>
          {BRAZIL_UF_OPTIONS.map((opt) => (
            <option key={opt.code} value={opt.code}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
