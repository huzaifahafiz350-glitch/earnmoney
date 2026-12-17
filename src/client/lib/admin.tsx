import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, type ReactNode } from "react";
import { api } from "./api";

type Admin = { id: string; email: string; full_name: string; role_id: string; permissions: string[] };
const Ctx = createContext<{ admin: Admin | null | undefined; can: (p: string) => boolean; refresh: () => void }>(null as any);
export const useAdmin = () => useContext(Ctx);

export function AdminProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-me"], queryFn: () => api<{ admin: Admin }>("/admin/auth/me").then((r) => r.admin).catch(() => null) });
  const admin = q.data;
  const can = (p: string) => !!admin && (admin.permissions.includes("*") || admin.permissions.includes(p));
  return <Ctx.Provider value={{ admin, can, refresh: () => qc.invalidateQueries({ queryKey: ["admin-me"] }) }}>{children}</Ctx.Provider>;
}
