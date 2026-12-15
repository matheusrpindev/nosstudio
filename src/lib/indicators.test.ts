import { describe, expect, it } from "vitest";
import { billingByMonth, recurringClients, resolvePeriod, summarizeOpportunities, type IndicatorOpportunity } from "./indicators";

const today = "2026-12-15";
const row = (over: Partial<IndicatorOpportunity>): IndicatorOpportunity => ({ clientId: 1, stage: "atendimento", valueCents: 0, createdDay: "2026-12-01", closedAt: null, ownerId: 1, nextAction: "Ligar", nextActionDate: "2026-12-20", lastContactDay: "2026-12-14", ...over });

describe("período", () => {
  it("resolve os atalhos", () => {
    expect(resolvePeriod("mes", today)).toMatchObject({ from: "2026-12-01", to: today, year: 2026 });
    expect(resolvePeriod("ano", today)).toMatchObject({ from: "2026-01-01", to: today, year: 2026 });
    expect(resolvePeriod("ano_passado", today)).toMatchObject({ from: "2025-01-01", to: "2025-12-31", year: 2025 });
    expect(resolvePeriod("90dias", today).from).toBe("2026-09-17");
  });
});

describe("resumo das oportunidades", () => {
  const period = resolvePeriod("ano", today);
  it("duas negociações da mesma empresa: uma ganha, outra aberta — totais certos", () => {
    const s = summarizeOpportunities([row({ stage: "ganho", valueCents: 500_000, closedAt: "2026-12-10" }), row({ stage: "negociacao", valueCents: 300_000 })], period, today, 7);
    expect(s).toMatchObject({ won: 1, lost: 0, conversion: 1, wonValueCents: 500_000, averageTicketCents: 500_000, openCount: 1, openValueCents: 300_000, pendingCount: 0 });
  });
  it("conversão = ganhos ÷ (ganhos + perdas), só do período; sem encerradas não há taxa", () => {
    const rows = [row({ stage: "ganho", valueCents: 100, closedAt: "2026-03-01" }), row({ stage: "perdido", closedAt: "2026-04-01" }), row({ stage: "perdido", closedAt: "2026-05-01" }), row({ stage: "ganho", valueCents: 900, closedAt: "2025-05-01" })];
    expect(summarizeOpportunities(rows, period, today, 7).conversion).toBeCloseTo(1 / 3);
    const none = summarizeOpportunities([row({})], period, today, 7);
    expect(none.conversion).toBeNull();
    expect(none.averageTicketCents).toBeNull();
  });
  it("pendências contam só as em aberto", () => {
    const s = summarizeOpportunities([row({ ownerId: null }), row({ stage: "perdido", ownerId: null, closedAt: "2026-12-01" }), row({ nextAction: "", nextActionDate: null })], period, today, 7);
    expect(s.pendingCount).toBe(2);
  });
  it("recorrentes: mais de um ganho no total e ao menos um no período", () => {
    const rows = [row({ clientId: 1, stage: "ganho", closedAt: "2025-02-01" }), row({ clientId: 1, stage: "ganho", closedAt: "2026-02-01" }), row({ clientId: 2, stage: "ganho", closedAt: "2026-02-01" }), row({ clientId: 3, stage: "ganho", closedAt: "2024-01-01" }), row({ clientId: 3, stage: "ganho", closedAt: "2025-01-01" })];
    expect(recurringClients(rows, period)).toBe(1);
  });
});

describe("faturamento", () => {
  it("recebido pelo mês do recebimento; a receber pelo vencimento; outros anos ficam de fora", () => {
    const b = billingByMonth([{ amountCents: 1000, dueDate: "2026-01-10", paidAt: "2026-02-03" }, { amountCents: 500, dueDate: "2026-03-10", paidAt: null }, { amountCents: 700, dueDate: "2025-12-10", paidAt: "2025-12-10" }], 2026);
    expect(b.months[1]).toEqual({ month: "2026-02", receivedCents: 1000, toReceiveCents: 0 });
    expect(b.months[2].toReceiveCents).toBe(500);
    expect(b.receivedCents).toBe(1000);
    expect(b.toReceiveCents).toBe(500);
  });
});
