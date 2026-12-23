"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FormEvent } from "react";

interface StaffLoginFormProps {
  isDev: boolean;
}

export default function StaffLoginForm({ isDev }: StaffLoginFormProps) {
  const router = useRouter();
  const [identificador, setIdentificador] = useState("");
  const [senha, setSenha] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErro("");
    setCarregando(true);
    try {
      const resp = await fetch("/api/gestao/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identificador, senha }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErro(data?.detail || "Falha na autenticação administrativa.");
        return;
      }
      router.push("/gestao");
      router.refresh();
    } catch {
      setErro("Erro de comunicação com o servidor de autenticação.");
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: "640px", margin: "0 auto" }}>
      <h1 id="staff-login-heading" style={{ marginTop: 0 }}>
        Gestão Interna
      </h1>
      <p className="form-hint" style={{ marginBottom: "1.25rem" }}>
        Sessão administrativa protegida por cookie <code>HttpOnly (SameSite=Strict)</code>,
        segregação estrita de funções (SoD) e trilha de auditoria imutável.
      </p>

      {erro ? (
        <div className="alert-error" role="alert">
          {erro}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} aria-labelledby="staff-login-heading">
        <div className="form-grid-12">
          <div className="form-field col-12">
            <label htmlFor="staff-identificador" className="form-label">
              Usuário Corporativo ou E-mail *
            </label>
            <input
              id="staff-identificador"
              type="text"
              required
              autoComplete="username"
              className="form-input"
              value={identificador}
              onChange={(e) => setIdentificador(e.target.value)}
              placeholder="Ex.: gestor.edital ou homologador"
            />
          </div>

          <div className="form-field col-12">
            <label htmlFor="staff-senha" className="form-label">
              Senha Administrativa *
            </label>
            <input
              id="staff-senha"
              type="password"
              required
              autoComplete="current-password"
              className="form-input"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              placeholder="Digite sua credencial"
            />
          </div>
        </div>

        <div className="form-actions-bar">
          <button type="submit" className="btn-solid-brand" disabled={carregando}>
            {carregando ? "Validando RBAC..." : "Entrar na Gestão Interna"}
          </button>
        </div>
      </form>

      {isDev ? (
        <div
          style={{
            marginTop: "1.35rem",
            padding: "0.9rem 1rem",
            background: "var(--bg-alt)",
            borderRadius: "8px",
            fontSize: "0.85rem",
          }}
        >
          <strong>Operadores locais de desenvolvimento (senha padrão: <code>S2Admin@2026</code>):</strong>
          <div style={{ marginTop: "0.35rem" }}>
            <code>gestor.edital</code> • <code>homologador</code> • <code>avaliador.cego</code> •{" "}
            <code>comissao.cotas</code> • <code>perito.pcd</code> • <code>financeiro</code> •{" "}
            <code>rh.orgao</code> • <code>auditor</code>
          </div>
        </div>
      ) : null}
    </div>
  );
}
