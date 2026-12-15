/**
 * A action de login de ponta a ponta no banco de teste (cookies e navegação simulados): cada perfil é mandado
 * ao ambiente dele; perfil cujo ambiente ainda não tem telas (freelancer, cliente) recebe uma resposta clara e
 * NENHUMA sessão — nunca cai no painel. Única exceção: quem ainda está com a senha provisória entra só para
 * trocá-la (tela neutra) e a sessão acaba em seguida.
 */
import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (cookie: string | { name: string }) => void jar.delete(typeof cookie === "string" ? cookie : cookie.name),
  }),
  headers: async () => new Headers({ "user-agent": "vitest" }),
}));
vi.mock("next/server", () => ({ connection: async () => {}, after: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));

import { db } from "@/db";
import { rateLimits, sessions, users } from "@/db/schema";
import { initialActionState } from "@/lib/action-state";
import { USER_ROLES, type UserRole } from "@/lib/domain";
import { changePasswordAction, loginAction } from "./actions";
import { requireEnvironment, requirePanelUser, requirePermission, requireSessionUser } from "./index";
import { hashPassword } from "./password";
import { SESSION_COOKIE } from "./session";

const PASSWORD = "senha-de-teste-2026";
const ids = {} as Record<UserRole, number>;
const emails = {} as Record<UserRole, string>;
const extra: number[] = [];
let passwordHash = "";

async function addUser(role: UserRole, over: Partial<typeof users.$inferInsert> = {}) {
  const [row] = await db
    .insert(users)
    .values({ name: `[Teste] login ${role}`, email: `teste-login-${role}-${Date.now()}-${extra.length}@nos.test`, passwordHash, role, ...over })
    .returning();
  extra.push(row.id);
  return row;
}

async function login(email: string, password = PASSWORD, next = "") {
  const form = new FormData();
  form.set("email", email);
  form.set("password", password);
  form.set("next", next);
  try {
    const state = await loginAction(initialActionState, form);
    return { redirect: null as string | null, message: state.message ?? "" };
  } catch (error) {
    const message = (error as Error).message;
    if (!message.startsWith("REDIRECT:")) throw error;
    return { redirect: message.slice("REDIRECT:".length), message: "" };
  }
}
const sessionsOf = (userId: number) => db.select().from(sessions).where(eq(sessions.userId, userId));

beforeAll(async () => {
  await db.delete(rateLimits).where(like(rateLimits.key, "login:%"));
  passwordHash = await hashPassword(PASSWORD);
  for (const role of USER_ROLES) {
    const row = await addUser(role);
    ids[role] = row.id;
    emails[role] = row.email;
  }
});
beforeEach(() => jar.clear());
afterAll(async () => {
  await db.delete(users).where(inArray(users.id, extra));
  await db.delete(rateLimits).where(like(rateLimits.key, "login:%"));
});

describe("login: destino por perfil", () => {
  it("admin, sócio e técnico entram e vão para o painel", async () => {
    for (const role of ["admin", "socio", "tecnico"] as const) {
      jar.clear();
      expect(await login(emails[role]), role).toEqual({ redirect: "/painel", message: "" });
      expect(await sessionsOf(ids[role])).toHaveLength(1);
      expect(jar.has(SESSION_COOKIE)).toBe(true);
    }
  });

  it("gestor entra no painel restrito; o funcionário começa pela Área da Equipe (e também tem o painel restrito)", async () => {
    jar.clear();
    expect(await login(emails.gestor)).toEqual({ redirect: "/painel", message: "" });
    expect(await sessionsOf(ids.gestor)).toHaveLength(1);
    jar.clear();
    // o `next` do painel é ignorado para quem cai em outro ambiente
    expect(await login(emails.funcionario, PASSWORD, "/painel/projetos")).toEqual({ redirect: "/equipe", message: "" });
    expect(await sessionsOf(ids.funcionario)).toHaveLength(1);
    expect(jar.has(SESSION_COOKIE)).toBe(true);
    expect((await requirePanelUser()).id).toBe(ids.funcionario);
  });

  it("freelancer e cliente: entram cada um no SEU ambiente — nunca no painel, mesmo pedindo uma página dele", async () => {
    const home = { freelancer: "/equipe", cliente: "/cliente" } as const;
    for (const role of ["freelancer", "cliente"] as const) {
      jar.clear();
      expect(await login(emails[role], PASSWORD, "/painel/financeiro"), role).toEqual({ redirect: home[role], message: "" });
      expect(await sessionsOf(ids[role]), role).toHaveLength(1);
      expect(jar.has(SESSION_COOKIE)).toBe(true);
      // a sessão vale só no ambiente dela: o painel devolve a pessoa para lá
      await expect(requirePanelUser()).rejects.toThrow(`REDIRECT:${home[role]}`);
      await expect(requirePermission("financeiro", "ver")).rejects.toThrow(`REDIRECT:${home[role]}`);
      expect((await requireEnvironment(role === "cliente" ? "cliente" : "equipe")).id).toBe(ids[role]);
      await expect(requireEnvironment(role === "cliente" ? "equipe" : "cliente")).rejects.toThrow(`REDIRECT:${home[role]}`);
    }
  });

  it("freelancer e cliente com senha PROVISÓRIA: primeiro trocam a senha na tela neutra; só depois entram no ambiente deles", async () => {
    const home = { freelancer: "/equipe", cliente: "/cliente" } as const;
    for (const role of ["freelancer", "cliente"] as const) {
      jar.clear();
      const pending = await addUser(role, { mustChangePassword: true });
      // o `next` pedido é ignorado: o único destino é a troca de senha fora do painel
      expect(await login(pending.email, PASSWORD, "/painel/financeiro"), role).toEqual({ redirect: "/conta/senha?obrigatoria=1", message: "" });
      expect(await sessionsOf(pending.id), role).toHaveLength(1);
      // enquanto não trocar, a sessão não abre NADA: o painel devolve ao ambiente dela, e o ambiente manda trocar a senha
      await expect(requirePanelUser({ allowPasswordChange: true })).rejects.toThrow(`REDIRECT:${home[role]}`);
      await expect(requirePermission("leads", "ver")).rejects.toThrow(`REDIRECT:${home[role]}`);
      await expect(requireEnvironment(role === "cliente" ? "cliente" : "equipe")).rejects.toThrow("REDIRECT:/conta/senha?obrigatoria=1");
      expect((await requireSessionUser({ allowPasswordChange: true })).id).toBe(pending.id);

      // trocou a senha: segue para o ambiente dela, com a mesma sessão
      const form = new FormData();
      form.set("currentPassword", PASSWORD);
      form.set("password", "outra-senha-forte-2026");
      form.set("confirm", "outra-senha-forte-2026");
      await expect(changePasswordAction(initialActionState, form)).rejects.toThrow(`REDIRECT:${home[role]}`);
      expect(await sessionsOf(pending.id), role).toHaveLength(1);
      const [row] = await db.select({ must: users.mustChangePassword }).from(users).where(eq(users.id, pending.id));
      expect(row.must).toBe(false);
      expect((await requireEnvironment(role === "cliente" ? "cliente" : "equipe")).id).toBe(pending.id);
    }
  });

  it("a mensagem do ambiente só aparece com a senha CERTA (não revela quais e-mails são de clientes)", async () => {
    for (const role of ["freelancer", "cliente", "admin"] as const) {
      expect(await login(emails[role], "senha-errada-123")).toEqual({ redirect: null, message: "E-mail ou senha incorretos." });
    }
    expect(await login("ninguem@nos.test")).toEqual({ redirect: null, message: "E-mail ou senha incorretos." });
    const off = await addUser("cliente", { active: false });
    expect(await login(off.email)).toEqual({ redirect: null, message: "E-mail ou senha incorretos." });
  });

  it("técnico com um módulo negado fica restrito: entra no painel (e os guardas barram o módulo negado)", async () => {
    const limited = await addUser("tecnico", { permissions: { grant: [], deny: ["financeiro:ver"] } });
    expect(await login(limited.email)).toEqual({ redirect: "/painel", message: "" });
    expect(await sessionsOf(limited.id)).toHaveLength(1);
    await expect(requirePermission("financeiro", "ver")).rejects.toThrow("REDIRECT:/login?aviso=sem-acesso");
    expect((await requirePermission("leads", "ver")).id).toBe(limited.id);
  });

  it("`next` só vale dentro do painel; troca de senha obrigatória vem antes", async () => {
    expect((await login(emails.admin, PASSWORD, "/painel/clientes?status=ativo")).redirect).toBe("/painel/clientes?status=ativo");
    for (const next of ["/cliente", "/equipe/projetos/3", "https://malicioso.example", "//malicioso.example"]) {
      jar.clear();
      expect((await login(emails.admin, PASSWORD, next)).redirect, next).toBe("/painel");
    }
    const pending = await addUser("admin", { mustChangePassword: true });
    jar.clear();
    expect((await login(pending.email, PASSWORD, "/painel/clientes")).redirect).toBe("/painel/conta/senha?obrigatoria=1");
    // gestor e funcionário também trocam a senha DENTRO do painel (eles entram nele)
    for (const role of ["gestor", "funcionario"] as const) {
      jar.clear();
      const restricted = await addUser(role, { mustChangePassword: true });
      expect((await login(restricted.email)).redirect, role).toBe("/painel/conta/senha?obrigatoria=1");
    }
  });
});
