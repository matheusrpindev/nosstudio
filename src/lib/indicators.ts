/**
 * INDICADORES do resumo comercial — contas puras (sem banco), cobertas por `indicators.test.ts`.
 * Definições (as mesmas que a tela explica):
 *  - conversão = ganhos ÷ (ganhos + perdas) das negociações ENCERRADAS no período (sem encerradas: sem taxa);
 *  - ticket médio = valor das negociações ganhas no período ÷ quantidade de ganhos;
 *  - valor em aberto = soma do valor estimado das negociações em aberto HOJE (não depende do período);
 *  - faturamento = receitas do Financeiro: "recebido" pelo mês do recebimento; "a receber" pelo mês do vencimento.
 */
import { addDays, type ISODate } from "@/lib/dates";
import { isOpenOpportunity, type OpportunityStage } from "@/lib/domain";
import { averageTicket, conversionRate, opportunityPendings } from "@/lib/opportunities";

export const PERIOD_PRESETS = ["mes", "90dias", "ano", "ano_passado", "tudo"] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];
export const PERIOD_PRESET_LABELS: Record<PeriodPreset, string> = { mes: "Este mês", "90dias": "Últimos 90 dias", ano: "Este ano", ano_passado: "Ano passado", tudo: "Todo o período" };

export type Period = { from: ISODate; to: ISODate; label: string; /** Ano mostrado no faturamento mensal. */ year: number };

export function resolvePeriod(preset: PeriodPreset, today: ISODate): Period {
  const year = Number(today.slice(0, 4));
  switch (preset) {
    case "mes":
      return { from: `${today.slice(0, 7)}-01`, to: today, label: PERIOD_PRESET_LABELS.mes, year };
    case "90dias":
      return { from: addDays(today, -89), to: today, label: PERIOD_PRESET_LABELS["90dias"], year };
    case "ano_passado":
      return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31`, label: String(year - 1), year: year - 1 };
    case "tudo":
      return { from: "2000-01-01", to: today, label: PERIOD_PRESET_LABELS.tudo, year };
    default:
      return { from: `${year}-01-01`, to: today, label: String(year), year };
  }
}

const within = (day: ISODate | null, period: Period) => day !== null && day >= period.from && day <= period.to;

export type IndicatorOpportunity = {
  clientId: number;
  stage: OpportunityStage;
  valueCents: number;
  createdDay: ISODate;
  closedAt: ISODate | null;
  ownerId: number | null;
  nextAction: string;
  nextActionDate: ISODate | null;
  lastContactDay: ISODate;
};

export type OpportunitySummary = {
  opened: number;
  won: number;
  lost: number;
  conversion: number | null;
  wonValueCents: number;
  averageTicketCents: number | null;
  openCount: number;
  openValueCents: number;
  pendingCount: number;
};

export function summarizeOpportunities(rows: readonly IndicatorOpportunity[], period: Period, today: ISODate, staleDays: number): OpportunitySummary {
  const won = rows.filter((row) => row.stage === "ganho" && within(row.closedAt, period));
  const lost = rows.filter((row) => row.stage === "perdido" && within(row.closedAt, period));
  const open = rows.filter((row) => isOpenOpportunity(row.stage));
  const wonValueCents = won.reduce((total, row) => total + Math.max(0, row.valueCents), 0);
  return {
    opened: rows.filter((row) => within(row.createdDay, period)).length,
    won: won.length,
    lost: lost.length,
    conversion: conversionRate(won.length, lost.length),
    wonValueCents,
    averageTicketCents: averageTicket(wonValueCents, won.length),
    openCount: open.length,
    openValueCents: open.reduce((total, row) => total + Math.max(0, row.valueCents), 0),
    pendingCount: open.filter((row) => opportunityPendings(row, today, staleDays).length > 0).length,
  };
}

/** Clientes recorrentes: mais de uma negociação ganha no total, com pelo menos uma no período. */
export function recurringClients(rows: readonly IndicatorOpportunity[], period: Period): number {
  const total = new Map<number, number>();
  const inPeriod = new Set<number>();
  for (const row of rows) {
    if (row.stage !== "ganho") continue;
    total.set(row.clientId, (total.get(row.clientId) ?? 0) + 1);
    if (within(row.closedAt, period)) inPeriod.add(row.clientId);
  }
  return [...inPeriod].filter((clientId) => (total.get(clientId) ?? 0) > 1).length;
}

export type BillingEntry = { amountCents: number; dueDate: ISODate; paidAt: ISODate | null };
export type BillingMonth = { month: string; receivedCents: number; toReceiveCents: number };
export type Billing = { year: number; months: BillingMonth[]; receivedCents: number; toReceiveCents: number };

/** Faturamento do ano, mês a mês: recebido (pelo dia do recebimento) e a receber (pelo vencimento). */
export function billingByMonth(entries: readonly BillingEntry[], year: number): Billing {
  const months: BillingMonth[] = Array.from({ length: 12 }, (_, index) => ({ month: `${year}-${String(index + 1).padStart(2, "0")}`, receivedCents: 0, toReceiveCents: 0 }));
  for (const entry of entries) {
    const reference = entry.paidAt ?? entry.dueDate;
    const slot = months.find((month) => month.month === reference.slice(0, 7));
    if (!slot) continue;
    if (entry.paidAt) slot.receivedCents += entry.amountCents;
    else slot.toReceiveCents += entry.amountCents;
  }
  return { year, months, receivedCents: months.reduce((total, month) => total + month.receivedCents, 0), toReceiveCents: months.reduce((total, month) => total + month.toReceiveCents, 0) };
}
