/**
 * Contratos no PAINEL: documentos (`isTemplate = false`) e modelos de texto (`isTemplate = true`) na mesma tabela.
 * Só fala com o banco: recebe dados já validados. Autorização, zod e auditoria ficam nas Server Actions.
 */
import "server-only";
import { and, count, desc, eq, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { clients, contracts, projects, proposals, type Contract } from "@/db/schema";
import { todayISO, type ISODate } from "@/lib/dates";
import type { ContractKind, ContractStatus } from "@/lib/domain";
import { deleteMedia, findMediaUsage, getMediaById } from "@/server/media";
import { advanceOpportunity } from "@/server/opportunities";
import { loadPublicProposal } from "@/server/proposals/source";
import { buildContractFieldValues, fillContractFields, type ContractFieldValues } from "./fields";

export const CONTRACTS_PAGE_SIZE = 20;

const likePattern = (term: string) => `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

// ------------------------------------------------------------------ consultas
export type ContractFilters = {
  kind?: ContractKind;
  status?: ContractStatus;
  clientId?: number;
  q?: string;
  page?: number;
};

export type ContractListItem = Pick<Contract, "id" | "title" | "kind" | "status" | "versionLabel" | "signedAt" | "validUntil" | "clientId"> & {
  clientName: string | null;
  hasFile: boolean;
};

function contractWhere(filters: ContractFilters): SQL | undefined {
  const conditions: (SQL | undefined)[] = [eq(contracts.isTemplate, false)];
  if (filters.kind) conditions.push(eq(contracts.kind, filters.kind));
  if (filters.status) conditions.push(eq(contracts.status, filters.status));
  if (filters.clientId) conditions.push(eq(contracts.clientId, filters.clientId));
  const q = filters.q?.trim().slice(0, 80);
  if (q) {
    const text = likePattern(q.toLowerCase());
    conditions.push(or(sql`lower(${contracts.title}) like ${text} escape '\\'`, sql`lower(coalesce(${clients.name}, '')) like ${text} escape '\\'`));
  }
  return and(...conditions);
}

/** Lista paginada, mais recentes primeiro. */
export async function listContracts(filters: ContractFilters = {}): Promise<{ rows: ContractListItem[]; total: number; page: number; pageSize: number }> {
  const where = contractWhere(filters);
  const [{ total }] = await db.select({ total: count() }).from(contracts).leftJoin(clients, eq(clients.id, contracts.clientId)).where(where);
  const pageCount = Math.max(1, Math.ceil(total / CONTRACTS_PAGE_SIZE));
  const page = Math.min(Math.max(1, filters.page ?? 1), pageCount);
  const rows = await db
    .select({
      id: contracts.id,
      title: contracts.title,
      kind: contracts.kind,
      status: contracts.status,
      versionLabel: contracts.versionLabel,
      signedAt: contracts.signedAt,
      validUntil: contracts.validUntil,
      clientId: contracts.clientId,
      clientName: clients.name,
      fileMediaId: contracts.fileMediaId,
      externalUrl: contracts.externalUrl,
    })
    .from(contracts)
    .leftJoin(clients, eq(clients.id, contracts.clientId))
    .where(where)
    .orderBy(desc(contracts.updatedAt), desc(contracts.id))
    .limit(CONTRACTS_PAGE_SIZE)
    .offset((page - 1) * CONTRACTS_PAGE_SIZE);
  return {
    rows: rows.map(({ fileMediaId, externalUrl, ...row }) => ({ ...row, hasFile: fileMediaId !== null || externalUrl !== "" })),
    total,
    page,
    pageSize: CONTRACTS_PAGE_SIZE,
  };
}

export type ContractDetail = Contract & {
  client: { id: number; name: string } | null;
  project: { id: number; title: string } | null;
  proposal: { id: number; number: string; title: string } | null;
};

export async function getContract(id: number): Promise<ContractDetail | null> {
  const [row] = await db.select().from(contracts).where(and(eq(contracts.id, id), eq(contracts.isTemplate, false)));
  if (!row) return null;
  const [client, project, proposal] = await Promise.all([
    row.clientId ? db.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.id, row.clientId)) : [],
    row.projectId ? db.select({ id: projects.id, title: projects.title }).from(projects).where(eq(projects.id, row.projectId)) : [],
    row.proposalId ? db.select({ id: proposals.id, number: proposals.number, title: proposals.title }).from(proposals).where(eq(proposals.id, row.proposalId)) : [],
  ]);
  return { ...row, client: client[0] ?? null, project: project[0] ?? null, proposal: proposal[0] ?? null };
}

export type TemplateItem = Pick<Contract, "id" | "title" | "kind" | "versionLabel" | "body" | "updatedAt">;

export async function listTemplates(): Promise<TemplateItem[]> {
  return db
    .select({ id: contracts.id, title: contracts.title, kind: contracts.kind, versionLabel: contracts.versionLabel, body: contracts.body, updatedAt: contracts.updatedAt })
    .from(contracts)
    .where(eq(contracts.isTemplate, true))
    .orderBy(contracts.kind, contracts.title);
}

export async function getTemplate(id: number): Promise<Contract | null> {
  const [row] = await db.select().from(contracts).where(and(eq(contracts.id, id), eq(contracts.isTemplate, true)));
  return row ?? null;
}

/**
 * Vínculos sugeridos ao começar um contrato a partir de um projeto ou proposta.
 * Um puxa o outro: partindo da proposta que já virou projeto, o projeto vem junto; partindo do projeto que nasceu
 * de uma proposta, a proposta vem junto — assim os campos automáticos (`{{valor_total}}`, `{{projeto}}`…) têm de
 * onde sair. São só sugestões: dá para trocar no formulário.
 */
export async function getLinkDefaults(input: { projectId?: number; proposalId?: number }): Promise<{ clientId: number | null; projectId: number | null; proposalId: number | null; title: string }> {
  let clientId: number | null = null;
  let projectId: number | null = null;
  let proposalId: number | null = null;
  let title = "";
  const loadProject = async (id: number) =>
    (await db.select({ id: projects.id, clientId: projects.clientId, title: projects.title, proposalId: projects.proposalId }).from(projects).where(eq(projects.id, id)))[0];
  const loadProposal = async (id: number) =>
    (
      await db
        .select({ id: proposals.id, clientId: proposals.clientId, title: proposals.title, projectId: proposals.projectId })
        .from(proposals)
        .where(and(eq(proposals.id, id), eq(proposals.isTemplate, false)))
    )[0];

  const project = input.projectId ? await loadProject(input.projectId) : undefined;
  const proposal = input.proposalId ? await loadProposal(input.proposalId) : undefined;
  if (project) {
    projectId = project.id;
    clientId = project.clientId;
    title = project.title;
  }
  if (proposal) {
    proposalId = proposal.id;
    clientId ??= proposal.clientId;
    title ||= proposal.title;
  }
  // o par que faltou, desde que seja do mesmo cliente
  if (project && !proposal && project.proposalId) {
    const linked = await loadProposal(project.proposalId);
    if (linked && linked.clientId === project.clientId) proposalId = linked.id;
  }
  if (proposal && !project && proposal.projectId) {
    const linked = await loadProject(proposal.projectId);
    if (linked && linked.clientId === proposal.clientId) projectId = linked.id;
  }
  return { clientId, projectId, proposalId, title };
}

// ------------------------------------------------------------- campos automáticos
type ContractLinks = { clientId: number | null; projectId: number | null; proposalId: number | null };

/**
 * Valores dos campos `{{…}}` para os vínculos escolhidos (ver `fields.ts`).
 * SEGURANÇA: a proposta entra só por `loadPublicProposal()` → `toPublicProposal()`, a mesma visão do PDF — custos,
 * margem, notas internas e desconto não aprovado não chegam aqui.
 */
export async function loadContractFieldValues(links: ContractLinks, today: ISODate): Promise<ContractFieldValues> {
  const [clientRows, projectRows, proposal] = await Promise.all([
    links.clientId
      ? db
          .select({ name: clients.name, contactName: clients.contactName, document: clients.document, email: clients.email, whatsapp: clients.whatsapp, city: clients.city })
          .from(clients)
          .where(eq(clients.id, links.clientId))
      : [],
    links.projectId ? db.select({ title: projects.title, eventDate: projects.eventDate, location: projects.location }).from(projects).where(eq(projects.id, links.projectId)) : [],
    links.proposalId ? loadPublicProposal(links.proposalId) : null,
  ]);
  return buildContractFieldValues({ client: clientRows[0] ?? null, project: projectRows[0] ?? null, proposal, today });
}

/** Preenche os campos `{{…}}` do texto com os dados dos vínculos. Texto sem campos volta igual, sem consultar o banco. */
export async function fillContractBody(body: string, links: ContractLinks, today: ISODate): Promise<string> {
  if (!body.includes("{{")) return body;
  return fillContractFields(body, await loadContractFieldValues(links, today));
}

// ------------------------------------------------------------------ mutações
export type ContractInput = {
  title: string;
  kind: ContractKind;
  body: string;
  versionLabel: string;
  clientId: number | null;
  projectId: number | null;
  proposalId: number | null;
  status: ContractStatus;
  signedAt: string | null;
  validFrom: string | null;
  validUntil: string | null;
  fileMediaId: number | null;
  externalUrl: string;
  notes: string;
};

/** O arquivo do contrato tem de ser um upload PRIVADO existente (nunca uma imagem pública do site). */
export async function isPrivateMedia(mediaId: number): Promise<boolean> {
  const row = await getMediaById(mediaId);
  return row?.visibility === "private";
}

/** Apaga o arquivo se ele ficou sem uso depois de um desvínculo/exclusão. */
async function releaseMedia(mediaId: number | null | undefined): Promise<void> {
  if (!mediaId) return;
  if ((await findMediaUsage(mediaId)).length === 0) await deleteMedia(mediaId);
}

/** Contrato assinado: a negociação da proposta vinculada vira "Ganho" (só para a frente; ver `src/lib/opportunities.ts`). */
async function signalSigned(contract: Contract, wasSigned: boolean): Promise<void> {
  if (contract.status !== "assinado" || wasSigned || !contract.proposalId) return;
  const [proposal] = await db.select({ opportunityId: proposals.opportunityId, number: proposals.number }).from(proposals).where(eq(proposals.id, contract.proposalId));
  if (!proposal?.opportunityId) return;
  await db.transaction((tx) => advanceOpportunity(tx, { opportunityId: proposal.opportunityId, event: "contrato_assinado", reason: `contrato da proposta ${proposal.number} assinado`, userId: null, today: todayISO() }));
}

export async function createContract(input: ContractInput): Promise<Contract> {
  const [row] = await db.insert(contracts).values({ ...input, isTemplate: false }).returning();
  await signalSigned(row, false);
  return row;
}

export async function updateContract(id: number, input: ContractInput): Promise<Contract | null> {
  const existing = await getContract(id);
  if (!existing) return null;
  const [row] = await db.update(contracts).set({ ...input, updatedAt: new Date() }).where(eq(contracts.id, id)).returning();
  if (existing.fileMediaId && existing.fileMediaId !== input.fileMediaId) await releaseMedia(existing.fileMediaId);
  if (row) await signalSigned(row, existing.status === "assinado");
  return row ?? null;
}

export async function setContractStatus(id: number, status: ContractStatus): Promise<Contract | null> {
  const [before] = await db.select({ status: contracts.status }).from(contracts).where(eq(contracts.id, id));
  const [row] = await db
    .update(contracts)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(contracts.id, id), eq(contracts.isTemplate, false)))
    .returning();
  if (row) await signalSigned(row, before?.status === "assinado");
  return row ?? null;
}

export async function deleteContract(id: number): Promise<Contract | null> {
  const existing = await getContract(id);
  if (!existing) return null;
  await db.delete(contracts).where(eq(contracts.id, id));
  await releaseMedia(existing.fileMediaId);
  return existing;
}

export type TemplateInput = { title: string; kind: ContractKind; versionLabel: string; body: string };

export async function createTemplate(input: TemplateInput): Promise<Contract> {
  const [row] = await db.insert(contracts).values({ ...input, isTemplate: true, status: "rascunho" }).returning();
  return row;
}

export async function updateTemplate(id: number, input: TemplateInput): Promise<Contract | null> {
  const [row] = await db
    .update(contracts)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(contracts.id, id), eq(contracts.isTemplate, true)))
    .returning();
  return row ?? null;
}

export async function deleteTemplate(id: number): Promise<Contract | null> {
  const [row] = await db
    .delete(contracts)
    .where(and(eq(contracts.id, id), eq(contracts.isTemplate, true)))
    .returning();
  return row ?? null;
}

/** Confere se cliente/projeto/proposta existem (senão a chave estrangeira derrubaria a gravação com erro genérico). */
export async function findMissingLinks(input: Pick<ContractInput, "clientId" | "projectId" | "proposalId">): Promise<Partial<Record<"clientId" | "projectId" | "proposalId", string>>> {
  const errors: Partial<Record<"clientId" | "projectId" | "proposalId", string>> = {};
  const [client, project, proposal] = await Promise.all([
    input.clientId ? db.select({ id: clients.id }).from(clients).where(eq(clients.id, input.clientId)) : null,
    input.projectId ? db.select({ id: projects.id }).from(projects).where(eq(projects.id, input.projectId)) : null,
    input.proposalId ? db.select({ id: proposals.id }).from(proposals).where(eq(proposals.id, input.proposalId)) : null,
  ]);
  if (client && client.length === 0) errors.clientId = "Este cliente não existe mais.";
  if (project && project.length === 0) errors.projectId = "Este projeto não existe mais.";
  if (proposal && proposal.length === 0) errors.proposalId = "Esta proposta não existe mais.";
  return errors;
}
