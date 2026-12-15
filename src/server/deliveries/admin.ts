/**
 * Entregas no PAINEL. Só fala com o banco: recebe dados já validados. Autorização, zod e auditoria ficam nas
 * Server Actions (`src/app/painel/entregas/actions.ts`). A leitura da página pública fica em ./public.ts.
 */
import "server-only";
import { and, count, desc, eq, or, sql, type SQL } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { db } from "@/db";
import { clients, deliveries, projects, type Delivery, type DeliveryBlock, type DeliveryItem } from "@/db/schema";
import { duplicateStructure, templateStructure } from "@/lib/deliveries";
import type { DeliveryStatus, DeliveryTemplate } from "@/lib/domain";

export const DELIVERIES_PAGE_SIZE = 20;

const likePattern = (term: string) => `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
/** Segredo do link público: 144 bits aleatórios (24 caracteres). */
const newToken = () => randomBytes(18).toString("base64url");
/** Id estável de uma linha (bloco/material) dentro do JSON. */
export const newRowId = () => randomBytes(6).toString("base64url");

// ------------------------------------------------------------------ consultas
export type DeliveryFilters = { status?: DeliveryStatus; clientId?: number; q?: string; page?: number };

export type DeliveryListItem = Pick<Delivery, "id" | "name" | "template" | "status" | "expiresAt" | "viewCount" | "lastViewedAt" | "clientId" | "feedbackRating"> & {
  clientName: string | null;
};

function deliveryWhere(filters: DeliveryFilters, today: string): SQL | undefined {
  const conditions: (SQL | undefined)[] = [];
  // "expirado" não é gravado: é o publicado com a validade vencida
  if (filters.status === "expirado") conditions.push(eq(deliveries.status, "publicado"), sql`${deliveries.expiresAt} is not null and ${deliveries.expiresAt} < ${today}`);
  else if (filters.status === "publicado") conditions.push(eq(deliveries.status, "publicado"), sql`(${deliveries.expiresAt} is null or ${deliveries.expiresAt} >= ${today})`);
  else if (filters.status) conditions.push(eq(deliveries.status, filters.status));
  if (filters.clientId) conditions.push(eq(deliveries.clientId, filters.clientId));
  const q = filters.q?.trim().slice(0, 80);
  if (q) {
    const text = likePattern(q.toLowerCase());
    conditions.push(or(sql`lower(${deliveries.name}) like ${text} escape '\\'`, sql`lower(coalesce(${clients.name}, '')) like ${text} escape '\\'`));
  }
  return conditions.length ? and(...conditions) : undefined;
}

const listColumns = {
  id: deliveries.id,
  name: deliveries.name,
  template: deliveries.template,
  status: deliveries.status,
  expiresAt: deliveries.expiresAt,
  viewCount: deliveries.viewCount,
  lastViewedAt: deliveries.lastViewedAt,
  clientId: deliveries.clientId,
  feedbackRating: deliveries.feedbackRating,
  clientName: clients.name,
};

/** Lista paginada, mais recentes primeiro. `today` (YYYY-MM-DD) decide o que já expirou. */
export async function listDeliveries(filters: DeliveryFilters, today: string): Promise<{ rows: DeliveryListItem[]; total: number; page: number; pageSize: number }> {
  const where = deliveryWhere(filters, today);
  const [{ total }] = await db.select({ total: count() }).from(deliveries).leftJoin(clients, eq(clients.id, deliveries.clientId)).where(where);
  const pageCount = Math.max(1, Math.ceil(total / DELIVERIES_PAGE_SIZE));
  const page = Math.min(Math.max(1, filters.page ?? 1), pageCount);
  const rows = await db
    .select(listColumns)
    .from(deliveries)
    .leftJoin(clients, eq(clients.id, deliveries.clientId))
    .where(where)
    .orderBy(desc(deliveries.updatedAt), desc(deliveries.id))
    .limit(DELIVERIES_PAGE_SIZE)
    .offset((page - 1) * DELIVERIES_PAGE_SIZE);
  return { rows, total, page, pageSize: DELIVERIES_PAGE_SIZE };
}

/** Entregas de um cliente (aba da ficha do cliente), mais recentes primeiro. */
export async function listClientDeliveries(clientId: number): Promise<DeliveryListItem[]> {
  return db
    .select(listColumns)
    .from(deliveries)
    .leftJoin(clients, eq(clients.id, deliveries.clientId))
    .where(eq(deliveries.clientId, clientId))
    .orderBy(desc(deliveries.updatedAt), desc(deliveries.id))
    .limit(50);
}

export type DeliveryDetail = Delivery & { client: { id: number; name: string; whatsapp: string } | null; project: { id: number; title: string } | null };

export async function getDelivery(id: number): Promise<DeliveryDetail | null> {
  const [row] = await db.select().from(deliveries).where(eq(deliveries.id, id));
  if (!row) return null;
  const [client, project] = await Promise.all([
    row.clientId ? db.select({ id: clients.id, name: clients.name, whatsapp: clients.whatsapp }).from(clients).where(eq(clients.id, row.clientId)) : [],
    row.projectId ? db.select({ id: projects.id, title: projects.title }).from(projects).where(eq(projects.id, row.projectId)) : [],
  ]);
  return { ...row, client: client[0] ?? null, project: project[0] ?? null };
}

/** Cliente e projeto existem? E o projeto é do cliente escolhido? Devolve erros por campo (vazio = tudo certo). */
export async function findDeliveryLinkErrors(input: { clientId: number | null; projectId: number | null }): Promise<Record<string, string>> {
  const errors: Record<string, string> = {};
  if (input.clientId) {
    const [client] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, input.clientId));
    if (!client) errors.clientId = "Cliente não encontrado.";
  }
  if (input.projectId) {
    const [project] = await db.select({ id: projects.id, clientId: projects.clientId }).from(projects).where(eq(projects.id, input.projectId));
    if (!project) errors.projectId = "Projeto não encontrado.";
    else if (input.clientId && project.clientId !== null && project.clientId !== input.clientId) errors.projectId = "Este projeto é de outro cliente.";
  }
  return errors;
}

// ------------------------------------------------------------------- gravação
export type DeliveryCreateInput = { name: string; clientId: number | null; projectId: number | null; template: DeliveryTemplate; copyStructureFrom?: number | null; createdBy: number };

/**
 * Nova entrega em rascunho, com a estrutura do modelo — ou com a estrutura (só títulos e rótulos) de outra
 * entrega. Nunca copia textos, links, capa, cliente ou autorizações da entrega de origem.
 */
export async function createDelivery(input: DeliveryCreateInput): Promise<Delivery> {
  let structure = templateStructure(input.template, newRowId);
  let template = input.template;
  if (input.copyStructureFrom) {
    const [source] = await db.select({ blocks: deliveries.blocks, items: deliveries.items, template: deliveries.template }).from(deliveries).where(eq(deliveries.id, input.copyStructureFrom));
    if (source) {
      structure = duplicateStructure(source, newRowId);
      template = source.template;
    }
  }
  const [row] = await db
    .insert(deliveries)
    .values({ token: newToken(), name: input.name, clientId: input.clientId, projectId: input.projectId, template, blocks: structure.blocks, items: structure.items, createdBy: input.createdBy })
    .returning();
  return row;
}

export type DeliveryUpdateInput = {
  name: string;
  clientId: number | null;
  projectId: number | null;
  title: string;
  greeting: string;
  coverMediaId: number | null;
  blocks: DeliveryBlock[];
  items: DeliveryItem[];
  signature: string;
  expiresAt: string | null;
  internalNotes: string;
};

export async function updateDelivery(id: number, input: DeliveryUpdateInput): Promise<{ before: Delivery; after: Delivery } | null> {
  const [before] = await db.select().from(deliveries).where(eq(deliveries.id, id));
  if (!before) return null;
  const [after] = await db.update(deliveries).set(input).where(eq(deliveries.id, id)).returning();
  return { before, after };
}

export async function setDeliveryStatus(id: number, status: Exclude<DeliveryStatus, "expirado">): Promise<Delivery | null> {
  const [row] = await db
    .update(deliveries)
    .set({ status, ...(status === "publicado" ? { publishedAt: new Date() } : null) })
    .where(eq(deliveries.id, id))
    .returning();
  return row ?? null;
}

/** Troca o segredo do link: o endereço antigo deixa de abrir na hora. */
export async function rotateDeliveryToken(id: number): Promise<Delivery | null> {
  const [row] = await db.update(deliveries).set({ token: newToken() }).where(eq(deliveries.id, id)).returning();
  return row ?? null;
}

export async function deleteDelivery(id: number): Promise<Delivery | null> {
  const [row] = await db.delete(deliveries).where(eq(deliveries.id, id)).returning();
  return row ?? null;
}

/** Opções para "copiar a estrutura de" (as 30 entregas mais recentes). */
export async function getDeliveryStructureOptions(): Promise<{ value: number; label: string }[]> {
  const rows = await db.select({ id: deliveries.id, name: deliveries.name }).from(deliveries).orderBy(desc(deliveries.updatedAt)).limit(30);
  return rows.map((row) => ({ value: row.id, label: row.name }));
}
