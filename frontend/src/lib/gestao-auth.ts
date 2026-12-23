import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const STAFF_SESSION_COOKIE = "s2_staff_session";

export interface StaffOperator {
  actor_id: string;
  username: string;
  email: string;
  roles: string[];
}

export interface StaffMetrics {
  total_certames: number;
  total_inscricoes: number;
  isencoes_pendentes: number;
  recursos_pendentes: number;
  snapshots_gerados: number;
  lotes_convocacao: number;
  eventos_auditoria: number;
}

export interface StaffMePayload {
  operador: StaffOperator;
  metricas: StaffMetrics;
}

export function hasAnyStaffRole(userRoles: string[], allowedRoles: string[]): boolean {
  return allowedRoles.some((r) => userRoles.includes(r));
}

export async function getStaffToken(): Promise<string> {
  const cookieStore = await cookies();
  return cookieStore.get(STAFF_SESSION_COOKIE)?.value || "";
}

export async function fetchStaffSession(): Promise<StaffMePayload | null> {
  const token = await getStaffToken();
  if (!token) {
    return null;
  }
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const resp = await fetch(`${baseUrl}/gestao/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!resp.ok) {
      return null;
    }
    return (await resp.json()) as StaffMePayload;
  } catch {
    return null;
  }
}

export async function requireStaffSession(allowedRoles?: string[]): Promise<{
  session: StaffMePayload;
  token: string;
}> {
  const token = await getStaffToken();
  const session = await fetchStaffSession();
  if (!token || !session) {
    redirect("/gestao/login");
  }
  if (allowedRoles && allowedRoles.length > 0) {
    if (!hasAnyStaffRole(session.operador.roles, allowedRoles)) {
      redirect("/gestao?acesso_restrito=1");
    }
  }
  return { session, token };
}

export async function staffBackendGet<T>(subpath: string, token: string): Promise<T | null> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const resp = await fetch(`${baseUrl}/gestao/${subpath.replace(/^\/+/, "")}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!resp.ok) {
      return null;
    }
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}
