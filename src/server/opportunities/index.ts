/**
 * OPORTUNIDADES (negociações) no painel: consultas e mutações. Só fala com o banco — quem autoriza, valida, audita
 * e navega são as Server Actions em `src/app/painel/oportunidades/actions.ts`. Regras puras: `src/lib/opportunities.ts`.
 *
 * Um cliente pode ter várias oportunidades ao mesmo tempo (uma em edição no projeto, outra em negociação). O histórico
 * é o mesmo `client_interactions` da ficha do cliente, marcado com `opportunityId`.
 */
import "server-only";
import { and, count, desc, eq, gte, inArray, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import { clientInteractions, clients, opportunities, projects, proposalItems, proposals, users, type Opportunity } from "@/db/schema";
import { addDays, todayISO, type ISODate } from "@/lib/dates";
import { OPPORTUNITY_OPEN_STAGES, isOpenOpportunity, type ContactSource, type InteractionKind, type OpportunityStage, type ProposalStatus, type ServiceInterest } from "@/lib/domain";
import { opportunityAdvance, opportunityPendings, stageChangeText, type OpportunityEvent, type OpportunityPending } from "@/lib/opportunities";
import { clientNumbers } from "@/lib/proposals/calc";

export const OPPORTUNITIES_PAGE_SIZE = 20;
/** Teto de cartões no funil. */
export const BOARD_LIMIT = 300;

/** Filtro "situação" da lista: pendências e prazo da próxima ação. */
export const OPPORTUNITY_SITUATIONS = ["sem_responsavel", "sem_acao", "acao_atrasada", "acao_semana", "sem_retorno"] as const;
export type OpportunitySituation = (typeof OPPORTUNITY_SITUATIONS)[number];
export const OPPORTUNITY_SITUATION_LABELS: Record<OpportunitySituation, string> = {
  sem_responsavel: "Sem responsável",
  sem_acao: "Sem próxima ação",
  acao_atrasada: "Próxima ação atrasada",
  acao_semana: "Ação nos próximos 7 dias",
  sem_retorno: "Sem retorno",
};

export type OpportunityFilters = {
  stage?: OpportunityStage;
  /** "abertas" (padrão do funil) ou "encerradas". */
  state?: "abertas" | "encerradas";
  owner?: number;
  service?: ServiceInterest;
  source?: ContactSource;
  client?: number;
  situation?: OpportunitySituation;
  q?: string;
  page?: number;
};

const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
const OPEN = [...OPPORTUNITY_OPEN_STAGES];
/** Instante do último contato (ou, sem nenhum, de quando a oportunidade nasceu). */
const lastTouch = sql<number>`coalesce(${opportunities.lastContactAt}, ${opportunities.createdAt})`;

/** Início (ms) do dia local `day` — aproximação pelo fuso do estúdio usada só para "sem retorno há N dias". */
const dayStartMs = (day: ISODate): number => new Date(`${day}T00:00:00-03:00`).getTime();

function where(filters: OpportunityFilters, today: ISODate, staleDays: number): SQL | undefined {
  const conditions: (SQL | undefined)[] = [];
  if (filters.stage) conditions.push(eq(opportunities.stage, filters.stage));
  if (filters.state === "abertas") conditions.push(inArray(opportunities.stage, OPEN));
  if (filters.state === "encerradas") conditions.push(inArray(opportunities.stage, ["ganho", "perdido"]));
  if (filters.owner) conditions.push(eq(opportunities.ownerId, filters.owner));
  if (filters.service) conditions.push(eq(opportunities.serviceInterest, filters.service));
  if (filters.source) conditions.push(eq(opportunities.source, filters.source));
  if (filters.client) conditions.push(eq(opportunities.clientId, filters.client));
  if (filters.situation) {
    conditions.push(inArray(opportunities.stage, OPEN));
    if (filters.situation === "sem_responsavel") conditions.push(isNull(opportunities.ownerId));
    if (filters.situation === "sem_acao") conditions.push(and(eq(sql`trim(${opportunities.nextAction})`, ""), isNull(opportunities.nextActionDate)));
    if (filters.situation === "acao_atrasada") conditions.push(lt(opportunities.nextActionDate, today));
    if (filters.situation === "acao_semana") conditions.push(and(gte(opportunities.nextActionDate, today), lte(opportunities.nextActionDate, addDays(today, 7))));
    // regra desligada (0): o filtro não devolve nada, em vez de devolver tudo
    if (filters.situation === "sem_retorno") conditions.push(staleDays > 0 ? lt(lastTouch, dayStartMs(addDays(today, -staleDays + 1))) : sql`0`);
  }
  const q = filters.q?.trim().slice(0, 80);
  if (q) {
    const text = likePattern(q.toLowerCase());
    conditions.push(or(sql`lower(${opportunities.title}) like ${text} escape '\\'`, sql`lower(${clients.name}) like ${text} escape '\\'`));
  }
  return and(...conditions);
}

export type OpportunityListItem = Pick<Opportunity, "id" | "title" | "stage" | "serviceInterest" | "source" | "valueCents" | "nextAction" | "nextActionDate" | "ownerId" | "closedAt" | "updatedAt"> & {
  clientId: number;
  clientName: string;
  ownerName: string | null;
  pendings: OpportunityPending[];
};

const listColumns = {
  id: opportunities.id,
  title: opportunities.title,
  stage: opportunities.stage,
  serviceInterest: opportunities.serviceInterest,
  source: opportunities.source,
  valueCents: opportunities.valueCents,
  nextAction: opportunities.nextAction,
  nextActionDate: opportunities.nextActionDate,
  ownerId: opportunities.ownerId,
  closedAt: opportunities.closedAt,
  updatedAt: opportunities.updatedAt,
  clientId: opportunities.clientId,
  clientName: clients.name,
  ownerName: users.name,
  lastTouch,
};

type Row = Omit<OpportunityListItem, "pendings"> & { lastTouch: number };
const withPendings = (rows: Row[], today: ISODate, staleDays: number): OpportunityListItem[] =>
  rows.map(({ lastTouch: touched, ...row }) => ({
    ...row,
    pendings: opportunityPendings({ ...row, lastContactDay: todayISO(new Date(Number(touched))) }, today, staleDays),
  }));

const baseQuery = () => db.select(listColumns).from(opportunities).innerJoin(clients, eq(clients.id, opportunities.clientId)).leftJoin(users, eq(users.id, opportunities.ownerId));

/** Lista paginada: em aberto primeiro (próxima ação mais próxima no topo), depois as encerradas mais recentes. */
export async function listOpportunities(filters: OpportunityFilters, today: ISODate, staleDays: number): Promise<{ rows: OpportunityListItem[]; total: number; page: number; pageSize: number }> {
  const condition = where(filters, today, staleDays);
  const [{ total }] = await db.select({ total: count() }).from(opportunities).innerJoin(clients, eq(clients.id, opportunities.clientId)).where(condition);
  const page = Math.max(1, Math.min(filters.page ?? 1, Math.max(1, Math.ceil(total / OPPORTUNITIES_PAGE_SIZE))));
  const rows = await baseQuery()
    .where(condition)
    .orderBy(sql`case when ${opportunities.stage} in ('ganho','perdido') then 1 else 0 end`, sql`coalesce(${opportunities.nextActionDate}, '9999-12-31')`, desc(opportunities.updatedAt), desc(opportunities.id))
    .limit(OPPORTUNITIES_PAGE_SIZE)
    .offset((page - 1) * OPPORTUNITIES_PAGE_SIZE);
  return { rows: withPendings(rows, today, staleDays), total, page, pageSize: OPPORTUNITIES_PAGE_SIZE };
}

/** Cartões do funil: todas as em aberto + as encerradas nos últimos 30 dias (para o quadro não crescer sem fim). */
export async function listOpportunitiesForBoard(filters: Omit<OpportunityFilters, "stage" | "state" | "page">, today: ISODate, staleDays: number): Promise<{ rows: OpportunityListItem[]; truncated: boolean }> {
  const recent = or(inArray(opportunities.stage, OPEN), gte(opportunities.closedAt, addDays(today, -30)));
  const rows = await baseQuery()
    .where(and(where(filters, today, staleDays), recent))
    .orderBy(sql`coalesce(${opportunities.nextActionDate}, '9999-12-31')`, desc(opportunities.updatedAt), desc(opportunities.id))
    .limit(BOARD_LIMIT + 1);
  return { rows: withPendings(rows.slice(0, BOARD_LIMIT), today, staleDays), truncated: rows.length > BOARD_LIMIT };
}

/** Oportunidades de um cliente (ficha do cliente), abertas primeiro. */
export async function listClientOpportunities(clientId: number, today: ISODate, staleDays: number): Promise<OpportunityListItem[]> {
  const rows = await baseQuery()
    .where(eq(opportunities.clientId, clientId))
    .orderBy(sql`case when ${opportunities.stage} in ('ganho','perdido') then 1 else 0 end`, desc(opportunities.updatedAt), desc(opportunities.id))
    .limit(100);
  return withPendings(rows, today, staleDays);
}

/** Para campos de seleção: negociações em aberto de um cliente. */
export async function getOpenOpportunityOptions(clientId: number): Promise<{ value: number; label: string }[]> {
  return db
    .select({ value: opportunities.id, label: opportunities.title })
    .from(opportunities)
    .where(and(eq(opportunities.clientId, clientId), inArray(opportunities.stage, OPEN)))
    .orderBy(desc(opportunities.id));
}

export type OpportunityDetail = Opportunity & { clientName: string; ownerName: string | null; projectTitle: string | null; pendings: OpportunityPending[] };

export async function getOpportunity(id: number, today: ISODate, staleDays: number): Promise<OpportunityDetail | null> {
  const [row] = await db
    .select({ opportunity: opportunities, clientName: clients.name, ownerName: users.name, projectTitle: projects.title })
    .from(opportunities)
    .innerJoin(clients, eq(clients.id, opportunities.clientId))
    .leftJoin(users, eq(users.id, opportunities.ownerId))
    .leftJoin(projects, eq(projects.id, opportunities.projectId))
    .where(eq(opportunities.id, id));
  if (!row) return null;
  const o = row.opportunity;
  return {
    ...o,
    clientName: row.clientName,
    ownerName: row.ownerName,
    projectTitle: row.projectTitle,
    pendings: opportunityPendings({ ...o, lastContactDay: todayISO(o.lastContactAt ?? o.createdAt) }, today, staleDays),
  };
}

export type OpportunityProposal = { id: number; number: string; version: number; title: string; status: ProposalStatus; validUntil: string | null; sentAt: Date | null; projectId: number | null };

/** Propostas da negociação (rascunhos e enviadas aparecem separados pelo status). */
export async function listOpportunityProposals(opportunityId: number): Promise<OpportunityProposal[]> {
  return db
    .select({ id: proposals.id, number: proposals.number, version: proposals.version, title: proposals.title, status: proposals.status, validUntil: proposals.validUntil, sentAt: proposals.sentAt, projectId: proposals.projectId })
    .from(proposals)
    .where(and(eq(proposals.opportunityId, opportunityId), eq(proposals.isTemplate, false)))
    .orderBy(desc(proposals.id));
}

export type OpportunityHistoryItem = { id: number; kind: InteractionKind; content: string; occurredAt: Date; userName: string | null };

export async function listOpportunityHistory(opportunityId: number): Promise<OpportunityHistoryItem[]> {
  return db
    .select({ id: clientInteractions.id, kind: clientInteractions.kind, content: clientInteractions.content, occurredAt: clientInteractions.occurredAt, userName: users.name })
    .from(clientInteractions)
    .leftJoin(users, eq(users.id, clientInteractions.userId))
    .where(eq(clientInteractions.opportunityId, opportunityId))
    .orderBy(desc(clientInteractions.occurredAt), desc(clientInteractions.id))
    .limit(200);
}

// ------------------------------------------------------------------ mutações
export type OpportunityInput = {
  clientId: number;
  title: string;
  serviceInterest: ServiceInterest;
  source: ContactSource;
  ownerId: number | null;
  stage: OpportunityStage;
  lostReason: string;
  valueCents: number;
  nextAction: string;
  nextActionDate: ISODate | null;
  notes: string;
};

/** Campos que dependem da etapa: motivo só em "Perdido"; data de encerramento só nas encerradas. */
const stageFields = (stage: OpportunityStage, lostReason: string, today: ISODate, previousClosedAt: string | null = null) => ({
  stage,
  lostReason: stage === "perdido" ? lostReason.trim() : "",
  closedAt: isOpenOpportunity(stage) ? null : (previousClosedAt ?? today),
});

export type CreateOpportunityResult = { ok: true; opportunity: Opportunity } | { ok: false; reason: "client_not_found" | "owner_not_found" };

async function refsProblem(executor: DbOrTx, input: Pick<OpportunityInput, "clientId" | "ownerId">): Promise<"client_not_found" | "owner_not_found" | null> {
  const [client] = await executor.select({ id: clients.id }).from(clients).where(eq(clients.id, input.clientId));
  if (!client) return "client_not_found";
  if (input.ownerId !== null) {
    const [owner] = await executor.select({ id: users.id }).from(users).where(eq(users.id, input.ownerId));
    if (!owner) return "owner_not_found";
  }
  return null;
}

export async function createOpportunity(input: OpportunityInput, userId: number | null, today: ISODate, extra: { leadId?: number | null } = {}): Promise<CreateOpportunityResult> {
  return db.transaction(async (tx) => {
    const problem = await refsProblem(tx, input);
    if (problem) return { ok: false, reason: problem } as const;
    const [opportunity] = await tx
      .insert(opportunities)
      .values({ ...input, ...stageFields(input.stage, input.lostReason, today), leadId: extra.leadId ?? null })
      .returning();
    await tx.insert(clientInteractions).values({ clientId: input.clientId, opportunityId: opportunity.id, userId, kind: "status", content: `Oportunidade aberta: ${opportunity.title}` });
    return { ok: true, opportunity } as const;
  });
}

export type UpdateOpportunityResult = { ok: true; opportunity: Opportunity; stageChanged: { from: OpportunityStage; to: OpportunityStage } | null } | { ok: false; reason: "not_found" | "client_not_found" | "owner_not_found" };

/** Edita a oportunidade (o cliente não muda). Mudança de etapa fica no histórico, na mesma transação. */
export async function updateOpportunity(id: number, input: Omit<OpportunityInput, "clientId" | "notes"> & { /** `undefined` mantém as observações atuais. */ notes?: string }, userId: number, today: ISODate): Promise<UpdateOpportunityResult> {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(opportunities).where(eq(opportunities.id, id));
    if (!before) return { ok: false, reason: "not_found" } as const;
    const problem = await refsProblem(tx, { clientId: before.clientId, ownerId: input.ownerId });
    if (problem) return { ok: false, reason: problem } as const;
    const [opportunity] = await tx
      .update(opportunities)
      .set({ ...input, ...stageFields(input.stage, input.lostReason, today, before.stage === input.stage ? before.closedAt : null) })
      .where(eq(opportunities.id, id))
      .returning();
    const changed = before.stage !== opportunity.stage;
    if (changed) {
      await tx.insert(clientInteractions).values({ clientId: before.clientId, opportunityId: id, userId, kind: "status", content: stageChangeText(before.stage, opportunity.stage, { lostReason: opportunity.lostReason }) });
    }
    return { ok: true, opportunity, stageChanged: changed ? { from: before.stage, to: opportunity.stage } : null } as const;
  });
}

export type StageResult = { ok: true; opportunity: Opportunity; changed: boolean; from: OpportunityStage } | { ok: false; reason: "not_found" };

/** Só a etapa (funil e cartão da ficha). Sem mudança real não grava nada. */
export async function setOpportunityStage(id: number, stage: OpportunityStage, userId: number, today: ISODate, lostReason = ""): Promise<StageResult> {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(opportunities).where(eq(opportunities.id, id));
    if (!before) return { ok: false, reason: "not_found" } as const;
    const fields = stageFields(stage, stage === "perdido" ? lostReason.trim() || before.lostReason : "", today, before.stage === stage ? before.closedAt : null);
    if (before.stage === stage && before.lostReason === fields.lostReason) return { ok: true, opportunity: before, changed: false, from: before.stage } as const;
    const [opportunity] = await tx.update(opportunities).set(fields).where(eq(opportunities.id, id)).returning();
    if (before.stage !== stage) {
      await tx.insert(clientInteractions).values({ clientId: before.clientId, opportunityId: id, userId, kind: "status", content: stageChangeText(before.stage, stage, { lostReason: fields.lostReason }) });
    }
    return { ok: true, opportunity, changed: before.stage !== stage, from: before.stage } as const;
  });
}

/** Registro de atendimento na negociação: entra no histórico do cliente e conta como último contato. */
export async function addOpportunityInteraction(input: { opportunityId: number; userId: number; kind: InteractionKind; content: string; occurredAt: Date; nextAction?: string; nextActionDate?: ISODate | null }): Promise<{ id: number } | null> {
  return db.transaction(async (tx) => {
    const [opportunity] = await tx.select({ id: opportunities.id, clientId: opportunities.clientId, lastContactAt: opportunities.lastContactAt }).from(opportunities).where(eq(opportunities.id, input.opportunityId));
    if (!opportunity) return null;
    const [row] = await tx
      .insert(clientInteractions)
      .values({ clientId: opportunity.clientId, opportunityId: opportunity.id, userId: input.userId, kind: input.kind, content: input.content, occurredAt: input.occurredAt })
      .returning({ id: clientInteractions.id });
    const lastContactAt = !opportunity.lastContactAt || opportunity.lastContactAt < input.occurredAt ? input.occurredAt : opportunity.lastContactAt;
    await tx
      .update(opportunities)
      .set({ lastContactAt, ...(input.nextAction !== undefined ? { nextAction: input.nextAction, nextActionDate: input.nextActionDate ?? null } : {}) })
      .where(eq(opportunities.id, opportunity.id));
    await tx.update(clients).set({ updatedAt: new Date() }).where(eq(clients.id, opportunity.clientId));
    return row;
  });
}

/** Exclui a negociação. Propostas ficam sem oportunidade (set null) e o histórico continua na ficha do cliente. */
export async function deleteOpportunity(id: number): Promise<{ id: number; clientId: number } | null> {
  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: opportunities.id, clientId: opportunities.clientId }).from(opportunities).where(eq(opportunities.id, id));
    if (!existing) return null;
    await tx.update(clientInteractions).set({ opportunityId: null }).where(eq(clientInteractions.opportunityId, id));
    await tx.delete(opportunities).where(eq(opportunities.id, id));
    return existing;
  });
}

// ------------------------------------------- automação (propostas, contratos, projetos)
export type OpportunityMove = { opportunityId: number; from: OpportunityStage; to: OpportunityStage };

/**
 * Faz a oportunidade andar por causa de um acontecimento (proposta enviada/aceita, contrato assinado, projeto
 * criado) — só para a frente e só se estiver em aberto (`opportunityAdvance`). Chame DENTRO da transação da mutação.
 * `valueCents`/`projectId`/`contact` atualizam a oportunidade mesmo quando a etapa não muda.
 */
export async function advanceOpportunity(
  tx: DbOrTx,
  input: { opportunityId: number | null; event: OpportunityEvent; reason: string; userId: number | null; today: ISODate; at?: Date; valueCents?: number; projectId?: number },
): Promise<OpportunityMove | null> {
  if (!input.opportunityId) return null;
  const [current] = await tx.select().from(opportunities).where(eq(opportunities.id, input.opportunityId));
  if (!current) return null;
  const to = opportunityAdvance(current.stage, input.event);
  const at = input.at ?? new Date();
  await tx
    .update(opportunities)
    .set({
      ...(to ? stageFields(to, "", input.today) : {}),
      ...(input.valueCents !== undefined && isOpenOpportunity(current.stage) ? { valueCents: input.valueCents } : {}),
      ...(input.projectId !== undefined && current.projectId === null ? { projectId: input.projectId } : {}),
      ...(input.event === "proposta_enviada" || input.event === "proposta_aceita" ? { lastContactAt: at } : {}),
    })
    .where(eq(opportunities.id, current.id));
  if (!to) return null;
  await tx.insert(clientInteractions).values({ clientId: current.clientId, opportunityId: current.id, userId: input.userId, kind: "status", content: stageChangeText(current.stage, to, { reason: input.reason }), occurredAt: at });
  return { opportunityId: current.id, from: current.stage, to };
}

/** Total ao cliente de uma proposta (mesma conta do PDF), para acompanhar o valor da negociação. */
export async function proposalTotalCents(tx: DbOrTx, proposal: { id: number; discountCents: number; discountApproved: boolean; entryMode: "percentual" | "valor"; entryPercent: number; entryCents: number }): Promise<number> {
  const items = await tx.select({ kind: proposalItems.kind, quantity: proposalItems.quantity, unitPriceCents: proposalItems.unitPriceCents }).from(proposalItems).where(eq(proposalItems.proposalId, proposal.id));
  return clientNumbers({ ...proposal, items }).totalCents;
}

/**
 * Toda proposta de um cliente pertence a uma negociação. Devolve a oportunidade pedida (se for do mesmo cliente e
 * ainda existir) ou abre uma nova em "Atendimento" — rascunho não é "Proposta enviada".
 */
export async function ensureOpportunityForProposal(
  tx: DbOrTx,
  input: { opportunityId?: number | null; clientId: number; title: string; serviceInterest: ServiceInterest; ownerId: number | null; userId: number | null },
): Promise<number> {
  if (input.opportunityId) {
    const [existing] = await tx.select({ id: opportunities.id }).from(opportunities).where(and(eq(opportunities.id, input.opportunityId), eq(opportunities.clientId, input.clientId)));
    if (existing) return existing.id;
  }
  const [client] = await tx.select({ source: clients.source }).from(clients).where(eq(clients.id, input.clientId));
  const [created] = await tx
    .insert(opportunities)
    .values({ clientId: input.clientId, title: input.title, serviceInterest: input.serviceInterest, source: client?.source ?? "outro", ownerId: input.ownerId, stage: "atendimento" })
    .returning({ id: opportunities.id });
  await tx.insert(clientInteractions).values({ clientId: input.clientId, opportunityId: created.id, userId: input.userId, kind: "status", content: `Oportunidade aberta com o orçamento: ${input.title}` });
  return created.id;
}

/** Contagem por etapa (cabeçalho do funil) e valor em aberto. */
export async function opportunityTotals(): Promise<{ open: number; openValueCents: number }> {
  const [row] = await db
    .select({ open: count(), value: sql<number>`coalesce(sum(${opportunities.valueCents}), 0)` })
    .from(opportunities)
    .where(inArray(opportunities.stage, OPEN));
  return { open: row?.open ?? 0, openValueCents: Number(row?.value ?? 0) };
}
