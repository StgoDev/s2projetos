import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  AddressTextNormalizer,
  onlyDigits,
  PostalCodeMasker,
} from "@/domain/candidato/CandidateContactAddressPolicy";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ cep: string }> }
) {
  const { cep } = await context.params;
  const digits = onlyDigits(cep);

  if (PostalCodeMasker.validateError(digits) !== null) {
    return NextResponse.json(
      { found: false },
      { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);

  try {
    const resp = await fetch(`https://viacep.com.br/ws/${digits}/json/`, {
      signal: controller.signal,
      cache: "no-store",
    });

    if (!resp.ok) {
      return NextResponse.json(
        { found: false },
        { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    const data = (await resp.json()) as {
      erro?: boolean;
      logradouro?: string;
      bairro?: string;
      localidade?: string;
      uf?: string;
    };

    if (data.erro) {
      return NextResponse.json(
        { found: false },
        { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    return NextResponse.json(
      {
        found: true,
        logradouro: AddressTextNormalizer.consolidate(data.logradouro || "", 160),
        bairro: AddressTextNormalizer.consolidate(data.bairro || "", 100),
        cidade: AddressTextNormalizer.consolidate(data.localidade || "", 120),
        uf: (data.uf || "").trim().toUpperCase(),
      },
      { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  } catch {
    // Em ambientes isolados ou instabilidade externa, nunca bloqueia o preenchimento manual
    return NextResponse.json(
      { found: false },
      { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  } finally {
    clearTimeout(timeout);
  }
}
