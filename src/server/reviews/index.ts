/**
 * Aprovação por versão — leitura e gravação. Regras puras em `src/lib/reviews.ts`.
 * NENHUMA função daqui confere permissão: quem chama já passou pelo guarda (painel: `requireProjectPermission`;
 * Área do Cliente/Equipe: `requireProjectAccess`) com o `projectId` LIDO DO BANCO por `getReviewContext`.
 */
import "server-only";
import { and, asc, eq, inArray, max } from "drizzle-orm";
import { db } from "@/db";
import { projects, reviewComments, reviewItems, reviewVersions, users, type ReviewComment, type ReviewVersion } from "@/db/schema";
import type { ReviewKind } from "@/lib/domain";
import { isAdminRole } from "@/lib/permissions";
import { canComment, canDecide, currentVersion, type ReviewThread } from "@/lib/reviews";
import { createNotifications } from "@/server/notifications";

type Actor = { id: number; name: string };

/** Materiais (com versões e comentários) de um conjunto de projetos, do mais recente para o mais antigo. */
export async function listReviewThreads(projectIds: readonly number[]): Promise<ReviewThread[]> {
  if (projectIds.length === 0) return [];
  const items = await db.select().from(reviewItems).where(inArray(reviewItems.projectId, [...projectIds])).orderBy(asc(reviewItems.id));
  if (items.length === 0) return [];
  const versions = await db
    .select()
    .from(reviewVersions)
    .where(inArray(reviewVersions.itemId, items.map((item) => item.id)))
    .orderBy(asc(reviewVersions.number));
  const comments = versions.length
    ? await db
        .select()
        .from(reviewComments)
        .where(inArray(reviewComments.versionId, versions.map((version) => version.id)))
        .orderBy(asc(reviewComments.id))
    : [];
  const byVersion = new Map<number, ReviewComment[]>();
  for (const comment of comments) byVersion.set(comment.versionId, [...(byVersion.get(comment.versionId) ?? []), comment]);
  return items
    .map((item) => ({ item, versions: versions.filter((version) => version.itemId === item.id).map((version) => ({ ...version, comments: byVersion.get(version.id) ?? [] })) }))
    .reverse();
}

export async function getReviewThread(itemId: number): Promise<ReviewThread | null> {
  if (!Number.isInteger(itemId) || itemId <= 0) return null;
  const [item] = await db.select().from(reviewItems).where(eq(reviewItems.id, itemId));
  if (!item) return null;
  const [thread] = (await listReviewThreads([item.projectId])).filter((entry) => entry.item.id === itemId);
  return thread ?? null;
}

/** De que projeto é este material / esta versão? (para o guarda usar o projeto do BANCO, não o do formulário) */
export async function getReviewContext(ref: { itemId: number } | { versionId: number }): Promise<{ itemId: number; projectId: number; title: string; version: ReviewVersion | null } | null> {
  if ("versionId" in ref) {
    if (!Number.isInteger(ref.versionId) || ref.versionId <= 0) return null;
    const [row] = await db
      .select({ version: reviewVersions, itemId: reviewItems.id, projectId: reviewItems.projectId, title: reviewItems.title })
      .from(reviewVersions)
      .innerJoin(reviewItems, eq(reviewItems.id, reviewVersions.itemId))
      .where(eq(reviewVersions.id, ref.versionId));
    return row ?? null;
  }
  if (!Number.isInteger(ref.itemId) || ref.itemId <= 0) return null;
  const [row] = await db.select({ itemId: reviewItems.id, projectId: reviewItems.projectId, title: reviewItems.title }).from(reviewItems).where(eq(reviewItems.id, ref.itemId));
  return row ? { ...row, version: null } : null;
}

/** Novo material, já com a versão 1 liberada para o cliente. */
export async function createReviewItem(projectId: number, input: { title: string; kind: ReviewKind; url: string; note: string }, actor: Actor): Promise<number> {
  return db.transaction(async (tx) => {
    const [item] = await tx.insert(reviewItems).values({ projectId, title: input.title, kind: input.kind, createdBy: actor.id }).returning({ id: reviewItems.id });
    await tx.insert(reviewVersions).values({ itemId: item.id, number: 1, url: input.url, note: input.note, releasedBy: actor.id, releasedByName: actor.name });
    return item.id;
  });
}

/**
 * Nova versão: a anterior ainda aberta vira "substituída" (a aprovada continua aprovada no histórico) e a nova
 * nasce aguardando o cliente.
 */
export async function addReviewVersion(itemId: number, input: { url: string; note: string }, actor: Actor): Promise<number> {
  return db.transaction(async (tx) => {
    const [{ last }] = await tx.select({ last: max(reviewVersions.number) }).from(reviewVersions).where(eq(reviewVersions.itemId, itemId));
    await tx
      .update(reviewVersions)
      .set({ status: "substituida" })
      .where(and(eq(reviewVersions.itemId, itemId), inArray(reviewVersions.status, ["aguardando", "ajustes"])));
    const number = (last ?? 0) + 1;
    await tx.insert(reviewVersions).values({ itemId, number, url: input.url, note: input.note, releasedBy: actor.id, releasedByName: actor.name });
    await tx.update(reviewItems).set({ updatedAt: new Date() }).where(eq(reviewItems.id, itemId));
    return number;
  });
}

export async function deleteReviewItem(itemId: number): Promise<boolean> {
  const rows = await db.delete(reviewItems).where(eq(reviewItems.id, itemId)).returning({ id: reviewItems.id });
  return rows.length > 0;
}

export type CommentResult = { ok: true } | { ok: false; error: "closed" };

/** Comentário numa versão ABERTA. `internal` só vale para o lado da NÓS (o do cliente nunca é interno). */
export async function addReviewComment(
  version: Pick<ReviewVersion, "id" | "status">,
  input: { body: string; videoSeconds: number | null; internal: boolean },
  author: Actor,
  side: "cliente" | "nos",
): Promise<CommentResult> {
  if (!canComment(version)) return { ok: false, error: "closed" };
  await db.insert(reviewComments).values({
    versionId: version.id,
    authorId: author.id,
    authorName: author.name,
    side,
    internal: side === "nos" && input.internal,
    body: input.body,
    videoSeconds: input.videoSeconds,
  });
  return { ok: true };
}

export type DecisionResult = { ok: true } | { ok: false; error: "closed" | "not_current" };

/**
 * Decisão do cliente (aprovar ou pedir ajustes) na versão MAIS NOVA. Guarda quem decidiu e quando, e avisa no
 * painel o responsável pelo projeto, quem liberou a versão e os administradores.
 */
export async function decideReview(versionId: number, decision: "aprovado" | "ajustes", user: Actor, now: Date = new Date()): Promise<DecisionResult> {
  const context = await getReviewContext({ versionId });
  if (!context?.version) return { ok: false, error: "closed" };
  const versions = await db.select({ id: reviewVersions.id, number: reviewVersions.number }).from(reviewVersions).where(eq(reviewVersions.itemId, context.itemId));
  if (currentVersion(versions)?.id !== versionId) return { ok: false, error: "not_current" };
  if (!canDecide(context.version)) return { ok: false, error: "closed" };
  // a condição no UPDATE fecha a corrida de dois cliques (ou duas pessoas da mesma empresa) ao mesmo tempo
  const updated = await db
    .update(reviewVersions)
    .set({ status: decision, decidedBy: user.id, decidedByName: user.name, decidedAt: now })
    .where(and(eq(reviewVersions.id, versionId), inArray(reviewVersions.status, ["aguardando", "ajustes"])))
    .returning({ id: reviewVersions.id });
  if (updated.length === 0) return { ok: false, error: "closed" };

  const [project] = await db.select({ id: projects.id, title: projects.title, ownerId: projects.ownerId }).from(projects).where(eq(projects.id, context.projectId));
  const staff = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.active, true));
  const recipients = new Set(staff.filter((person) => isAdminRole(person.role) || person.id === project?.ownerId || person.id === context.version?.releasedBy).map((person) => person.id));
  // quem só tem a Área da Equipe não tem sino: o aviso é do painel
  const panelRoles = new Set(["admin", "socio", "gestor", "tecnico", "funcionario"]);
  await createNotifications(
    staff
      .filter((person) => recipients.has(person.id) && panelRoles.has(person.role))
      .map((person) => ({
        userId: person.id,
        type: "aprovacao" as const,
        title: decision === "aprovado" ? `${user.name} aprovou "${context.title}"` : `${user.name} pediu ajustes em "${context.title}"`,
        body: `${project?.title ?? "Projeto"} · versão ${context.version?.number}`,
        href: `/painel/projetos/${context.projectId}#aprovacoes`,
      })),
  );
  return { ok: true };
}
