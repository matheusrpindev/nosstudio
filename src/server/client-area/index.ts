/**
 * Área do Cliente — tudo o que uma conta de cliente pode LER. Só sai o que está numa lista de campos permitidos:
 * a visão do projeto (`toClientProjectView`), o que a NÓS liberou naquele projeto (`projects.clientShare`), as
 * aprovações (`toClientReview`) e as entregas publicadas. Custos, margens, notas internas, responsáveis, links
 * de trabalho e lançamentos de despesa nunca passam por aqui.
 * Quem chama já passou por `requireClientUser()`; o recorte por conta é feito AQUI (`projectScope`).
 */
import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { contracts, deliveries, financeEntries, projects, type ClientShare, type Project } from "@/db/schema";
import { deliveryPath, isDeliveryLive } from "@/lib/deliveries";
import type { ContractStatus } from "@/lib/domain";
import { safeUrl } from "@/lib/format";
import { toClientReview, type ClientReview } from "@/lib/reviews";
import { projectScope, toClientProjectView, type AccessUser, type ClientProjectView } from "@/server/access";
import { listReviewThreads } from "@/server/reviews";

const NOTHING_SHARED: ClientShare = { schedule: false, files: false, contracts: false, billing: false };
/** Lê a liberação com tolerância: chave ausente = não liberado. */
export function readClientShare(value: unknown): ClientShare {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return { schedule: raw.schedule === true, files: raw.files === true, contracts: raw.contracts === true, billing: raw.billing === true };
}

export type ClientDeliveryLink = { title: string; path: string; projectId: number | null };
export type ClientProjectSummary = Omit<ClientProjectView, "eventDate" | "deliveryDeadline"> & { eventDate: string | null; deliveryDeadline: string | null };

/** Datas só saem com o cronograma liberado. */
function summarize(project: Project): ClientProjectSummary {
  const view = toClientProjectView(project);
  const share = readClientShare(project.clientShare);
  return share.schedule ? view : { ...view, eventDate: null, deliveryDeadline: null };
}

async function scopedProjects(user: AccessUser): Promise<Project[]> {
  if (user.role !== "cliente") return [];
  const scope = await projectScope(user);
  if (scope === "todos" || scope.length === 0) return []; // "todos" nunca vale para conta de cliente
  return db.select().from(projects).where(inArray(projects.id, scope)).orderBy(asc(projects.id));
}

async function liveDeliveries(projectIds: readonly number[], today: string): Promise<ClientDeliveryLink[]> {
  if (projectIds.length === 0) return [];
  const rows = await db.select().from(deliveries).where(and(inArray(deliveries.projectId, [...projectIds]), eq(deliveries.status, "publicado")));
  return rows.filter((row) => isDeliveryLive(row, today)).map((row) => ({ title: row.title.trim() || "Entrega", path: deliveryPath(row.token), projectId: row.projectId }));
}

export type ClientHome = {
  projects: ClientProjectSummary[];
  /** Materiais esperando a decisão do cliente. */
  pending: ClientReview[];
  /** Próximas entregas (só de projetos com o cronograma liberado), da mais próxima para a mais distante. */
  upcoming: { projectId: number; title: string; deliveryDeadline: string }[];
  deliveries: ClientDeliveryLink[];
};

export async function getClientHome(user: AccessUser & { id: number }, today: string, brandName: string): Promise<ClientHome> {
  const rows = await scopedProjects(user);
  const ids = rows.map((row) => row.id);
  const [threads, links] = await Promise.all([listReviewThreads(ids), liveDeliveries(ids, today)]);
  const list = rows.map(summarize).filter((project) => project.stage !== "cancelado");
  return {
    projects: list,
    pending: threads.map((thread) => toClientReview(thread, user.id, brandName)).filter((review) => review.status === "aguardando"),
    upcoming: list
      .filter((project): project is ClientProjectSummary & { deliveryDeadline: string } => project.deliveryDeadline !== null && project.deliveredAt === null && project.deliveryDeadline >= today)
      .map((project) => ({ projectId: project.id, title: project.title, deliveryDeadline: project.deliveryDeadline }))
      .sort((a, b) => a.deliveryDeadline.localeCompare(b.deliveryDeadline)),
    deliveries: links,
  };
}

export type ClientContract = { title: string; status: Extract<ContractStatus, "enviado" | "assinado">; signedAt: string | null };
export type ClientCharge = { description: string; amountCents: number; dueDate: string | null; paid: boolean };
export type ClientProjectDetail = {
  project: ClientProjectSummary;
  share: ClientShare;
  reviews: ClientReview[];
  deliveries: ClientDeliveryLink[];
  files: { label: string; url: string }[];
  contracts: ClientContract[];
  charges: ClientCharge[];
};

/** O projeto `projectId` como o cliente vê — `null` se não for de um cliente vinculado à conta (vira 404). */
export async function getClientProjectDetail(user: AccessUser & { id: number }, projectId: number, today: string, brandName: string): Promise<ClientProjectDetail | null> {
  const project = (await scopedProjects(user)).find((row) => row.id === projectId);
  if (!project) return null;
  const share = project.stage === "cancelado" ? NOTHING_SHARED : readClientShare(project.clientShare);
  const [threads, links, contractRows, chargeRows] = await Promise.all([
    listReviewThreads([project.id]),
    liveDeliveries([project.id], today),
    share.contracts
      ? db
          .select({ title: contracts.title, status: contracts.status, signedAt: contracts.signedAt })
          .from(contracts)
          .where(and(eq(contracts.projectId, project.id), inArray(contracts.status, ["enviado", "assinado"])))
          .orderBy(asc(contracts.id))
      : [],
    share.billing
      ? db
          .select({ description: financeEntries.description, amountCents: financeEntries.amountCents, dueDate: financeEntries.dueDate, paidAt: financeEntries.paidAt })
          .from(financeEntries)
          // só o que o cliente paga à NÓS: despesas e custos do projeto nunca aparecem
          .where(and(eq(financeEntries.projectId, project.id), eq(financeEntries.type, "receita")))
          .orderBy(asc(financeEntries.dueDate))
      : [],
  ]);
  const files = share.files
    ? [
        { label: "Galeria", url: safeUrl(project.galleryUrl) },
        { label: "Arquivos finais", url: safeUrl(project.finalFilesUrl) },
      ].filter((file) => file.url)
    : [];
  return {
    project: summarize(project),
    share,
    reviews: threads.map((thread) => toClientReview(thread, user.id, brandName)),
    deliveries: links,
    files,
    contracts: contractRows.map((row) => ({ title: row.title, status: row.status as ClientContract["status"], signedAt: row.signedAt })),
    charges: chargeRows.map((row) => ({ description: row.description, amountCents: row.amountCents, dueDate: row.dueDate, paid: row.paidAt !== null })),
  };
}
