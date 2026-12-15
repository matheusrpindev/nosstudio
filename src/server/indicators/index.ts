/**
 * Indicadores (resumo comercial) — leitura do banco para as contas puras de `src/lib/indicators.ts`.
 * O faturamento só é consultado quando quem pede vê o Financeiro (`options.finance`).
 */
import "server-only";
import { and, eq, gte, inArray, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { clients, financeEntries, opportunities, projects } from "@/db/schema";
import { todayISO, type ISODate } from "@/lib/dates";
import { PROJECT_OPEN_STAGES, type ContactSource, type ServiceInterest } from "@/lib/domain";
import { billingByMonth, recurringClients, summarizeOpportunities, type Billing, type IndicatorOpportunity, type OpportunitySummary, type Period } from "@/lib/indicators";

export type IndicatorFilters = { source?: ContactSource; service?: ServiceInterest; owner?: number };

export type Indicators = {
  opportunities: OpportunitySummary;
  clients: { active: number; fresh: number; recurring: number };
  /** `null` para quem não vê o Financeiro. */
  billing: Billing | null;
};

export async function getIndicators(period: Period, filters: IndicatorFilters, today: ISODate, staleDays: number, options: { finance: boolean }): Promise<Indicators> {
  const opportunityWhere = and(
    filters.source ? eq(opportunities.source, filters.source) : undefined,
    filters.service ? eq(opportunities.serviceInterest, filters.service) : undefined,
    filters.owner ? eq(opportunities.ownerId, filters.owner) : undefined,
  );
  const clientWhere = and(
    filters.source ? eq(clients.source, filters.source) : undefined,
    filters.service ? eq(clients.serviceInterest, filters.service) : undefined,
    filters.owner ? eq(clients.ownerId, filters.owner) : undefined,
  );
  const yearStart = `${period.year}-01-01`;
  const yearEnd = `${period.year}-12-31`;

  const [opportunityRows, clientRows, activeRows, billingRows] = await Promise.all([
    db
      .select({ clientId: opportunities.clientId, stage: opportunities.stage, valueCents: opportunities.valueCents, createdAt: opportunities.createdAt, closedAt: opportunities.closedAt, ownerId: opportunities.ownerId, nextAction: opportunities.nextAction, nextActionDate: opportunities.nextActionDate, lastContactAt: opportunities.lastContactAt })
      .from(opportunities)
      .where(opportunityWhere),
    db.select({ id: clients.id, createdAt: clients.createdAt }).from(clients).where(clientWhere),
    db
      .selectDistinct({ clientId: projects.clientId })
      .from(projects)
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .where(and(inArray(projects.stage, [...PROJECT_OPEN_STAGES]), clientWhere)),
    options.finance
      ? db
          .select({ amountCents: financeEntries.amountCents, dueDate: financeEntries.dueDate, paidAt: financeEntries.paidAt })
          .from(financeEntries)
          .where(and(eq(financeEntries.type, "receita"), or(and(gte(financeEntries.paidAt, yearStart), lte(financeEntries.paidAt, yearEnd)), and(gte(financeEntries.dueDate, yearStart), lte(financeEntries.dueDate, yearEnd)))))
      : null,
  ]);

  const rows: IndicatorOpportunity[] = opportunityRows.map((row) => ({
    clientId: row.clientId,
    stage: row.stage,
    valueCents: row.valueCents,
    createdDay: todayISO(row.createdAt),
    closedAt: row.closedAt,
    ownerId: row.ownerId,
    nextAction: row.nextAction,
    nextActionDate: row.nextActionDate,
    lastContactDay: todayISO(row.lastContactAt ?? row.createdAt),
  }));
  return {
    opportunities: summarizeOpportunities(rows, period, today, staleDays),
    clients: {
      active: activeRows.length,
      fresh: clientRows.filter((client) => {
        const day = todayISO(client.createdAt);
        return day >= period.from && day <= period.to;
      }).length,
      recurring: recurringClients(rows, period),
    },
    billing: billingRows ? billingByMonth(billingRows, period.year) : null,
  };
}
