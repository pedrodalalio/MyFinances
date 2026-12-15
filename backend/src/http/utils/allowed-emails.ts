import { env } from "@/env";

// O app é de uso privado: só os e-mails de ALLOWED_EMAILS podem se cadastrar
// e entrar. Fora de produção, sem a lista, fica liberado (dev e testes).
export function isEmailAllowed(email: string): boolean {
  const list = env.ALLOWED_EMAILS;
  if (list.length === 0) return env.NODE_ENV !== "production";
  return list.includes(email.trim().toLowerCase());
}
