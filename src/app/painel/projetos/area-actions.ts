"use server";

/**
 * Ações do painel ligadas à Área do Cliente e à Área da Equipe: aprovações por versão, comentários internos do
 * projeto e o que cada projeto libera para fora. Mesma regra de `./actions.ts`: quem tem a permissão só "nos
 * projetos em que está" passa pelo guarda, e cada ação confere o escopo com o projeto LIDO DO BANCO.
 */
import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { projects } from "@/db/schema";
import { actionError, actionOk, type ActionState } from "@/lib/action-state";
import { logAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth";
import { CLIENT_SHARE_KEYS } from "@/lib/domain";
import { safeUrl } from "@/lib/format";
import { parseVideoTime, reviewCommentSchema, reviewItemSchema, reviewVersionSchema } from "@/lib/reviews";
import { requireScopedPermission, scopeAllows } from "@/server/access";
import { f, parseForm } from "@/server/action";
import { addReviewComment, addReviewVersion, createReviewItem, deleteReviewItem, getReviewContext } from "@/server/reviews";
import { addProjectComment } from "@/server/team";

const DENIED = "Você não tem permissão para alterar este projeto.";
const GONE = "Este material não existe mais.";

async function projectExists(id: number): Promise<boolean> {
  const [row] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, id));
  return Boolean(row);
}

// ------------------------------------------------------------------ aprovações
const itemSchema = reviewItemSchema.extend({ projectId: f.id("Projeto inválido.") });

/** Envia um material novo para o cliente aprovar (versão 1). */
export async function createReviewItemAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, scope } = await requireScopedPermission("projetos", "editar");
  const parsed = parseForm(itemSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { projectId, ...input } = parsed.data;
  if (!scopeAllows(scope, projectId) || !(await projectExists(projectId))) return actionError(DENIED);
  const id = await createReviewItem(projectId, input, user);
  await logAudit({ user, action: "create", entity: "review", entityId: id, summary: `Enviou para aprovação: ${input.title}` });
  refresh();
  return actionOk("Material enviado para aprovação do cliente.");
}

const versionSchema = reviewVersionSchema.extend({ itemId: f.id("Material inválido.") });

/** Troca o material: a versão anterior fica no histórico e a nova abre outra aprovação. */
export async function addReviewVersionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, scope } = await requireScopedPermission("projetos", "editar");
  const parsed = parseForm(versionSchema, formData);
  if (!parsed.ok) return parsed.state;
  const context = await getReviewContext({ itemId: parsed.data.itemId });
  if (!context) return actionError(GONE);
  if (!scopeAllows(scope, context.projectId)) return actionError(DENIED);
  const number = await addReviewVersion(context.itemId, { url: parsed.data.url, note: parsed.data.note }, user);
  await logAudit({ user, action: "update", entity: "review", entityId: context.itemId, summary: `Nova versão (${number}) de "${context.title}"` });
  refresh();
  return actionOk(`Versão ${number} liberada para o cliente.`);
}

const commentSchema = reviewCommentSchema.extend({ versionId: f.id("Material inválido."), internal: z.enum(["on"]).optional() });

/** Resposta ao cliente ou nota interna (marcada: o cliente não vê) numa versão aberta. */
export async function panelReviewCommentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, scope } = await requireScopedPermission("projetos", "editar");
  const parsed = parseForm(commentSchema, formData);
  if (!parsed.ok) return parsed.state;
  const videoSeconds = parseVideoTime(parsed.data.videoTime);
  if (videoSeconds === undefined) return actionError("Confira o tempo do vídeo.", { fieldErrors: { videoTime: "Use minutos e segundos, como 1:23." } });
  const context = await getReviewContext({ versionId: parsed.data.versionId });
  if (!context?.version) return actionError(GONE);
  if (!scopeAllows(scope, context.projectId)) return actionError(DENIED);
  const internal = parsed.data.internal === "on";
  const result = await addReviewComment(context.version, { body: parsed.data.body, videoSeconds, internal }, user, "nos");
  if (!result.ok) return actionError("Esta versão já foi encerrada. Para continuar a conversa, libere uma nova versão.");
  refresh();
  return actionOk(internal ? "Nota interna registrada." : "Resposta enviada ao cliente.");
}

export async function deleteReviewItemAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, scope } = await requireScopedPermission("projetos", "excluir");
  const parsed = parseForm(z.object({ itemId: f.id("Material inválido.") }), formData);
  if (!parsed.ok) return parsed.state;
  const context = await getReviewContext({ itemId: parsed.data.itemId });
  if (!context) return actionError(GONE);
  if (!scopeAllows(scope, context.projectId)) return actionError(DENIED);
  await deleteReviewItem(context.itemId);
  await logAudit({ user, action: "delete", entity: "review", entityId: context.itemId, summary: `Excluiu o material em aprovação "${context.title}" (com o histórico)` });
  refresh();
  return actionOk("Material excluído.");
}

// ------------------------------------------------------------------ comentários internos
const projectCommentSchema = z.object({ projectId: f.id("Projeto inválido."), body: f.text(2000, "Escreva o comentário.") });

export async function panelProjectCommentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, scope } = await requireScopedPermission("projetos", "editar");
  const parsed = parseForm(projectCommentSchema, formData);
  if (!parsed.ok) return parsed.state;
  if (!scopeAllows(scope, parsed.data.projectId) || !(await projectExists(parsed.data.projectId))) return actionError(DENIED);
  await addProjectComment(parsed.data.projectId, parsed.data.body, user);
  refresh();
  return actionOk("Comentário publicado.");
}

// ------------------------------------------------------------------ o que o projeto libera
const optionalLink = z
  .string()
  .trim()
  .max(500, "Máximo de 500 caracteres.")
  .refine((value) => value === "" || safeUrl(value) !== "", "Informe um link válido, começando com https://.")
  .transform((value) => (value ? safeUrl(value) : ""));

const areasSchema = z.object({
  id: f.id("Projeto inválido."),
  uploadUrl: optionalLink,
  teamBrief: z.string().trim().max(5000, "Máximo de 5000 caracteres."),
  share: z.array(z.enum(CLIENT_SHARE_KEYS)).default([]),
});

/** Pasta de envio e orientações da equipe + o que o cliente enxerga deste projeto. Só quem edita o módulo inteiro. */
export async function updateProjectAreasAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("projetos", "editar");
  const share = formData.getAll("share").filter((value): value is string => typeof value === "string");
  const parsed = areasSchema.safeParse({ id: formData.get("id"), uploadUrl: formData.get("uploadUrl") ?? "", teamBrief: formData.get("teamBrief") ?? "", share });
  if (!parsed.success) return actionError(parsed.error.issues[0]?.message ?? "Confira os campos.");
  const { id, uploadUrl, teamBrief } = parsed.data;
  const clientShare = Object.fromEntries(CLIENT_SHARE_KEYS.map((key) => [key, parsed.data.share.includes(key)])) as Record<(typeof CLIENT_SHARE_KEYS)[number], boolean>;
  const updated = await db.update(projects).set({ uploadUrl, teamBrief, clientShare, updatedAt: new Date() }).where(eq(projects.id, id)).returning({ id: projects.id });
  if (updated.length === 0) return actionError("Este projeto não existe mais.");
  const on = CLIENT_SHARE_KEYS.filter((key) => clientShare[key]);
  await logAudit({ user, action: "update", entity: "project", entityId: id, summary: `Área do cliente: ${on.length ? `liberou ${on.join(", ")}` : "nada liberado"}; pasta de envio ${uploadUrl ? "definida" : "vazia"}` });
  refresh();
  return actionOk("Salvo.");
}
