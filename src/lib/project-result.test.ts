import { describe, expect, it } from "vitest";
import { formatHours, formatRatio, projectResult } from "./project-result";

const receita = (amountCents: number, paid = false) => ({ type: "receita" as const, category: "servico", amountCents, paid });
const despesa = (category: string, amountCents: number) => ({ type: "despesa" as const, category, amountCents, paid: true });

describe("resultado real do projeto", () => {
  it("receita − horas − freelancers − despesas − impostos − rateio; margem = resultado ÷ receita", () => {
    const r = projectResult({
      proposalTotalCents: 1_000_000,
      taxPercent: 6,
      overheadCents: 50_000,
      entries: [receita(300_000, true), receita(700_000), despesa("freelancer", 120_000), despesa("producao", 80_000), despesa("deslocamento", 20_000)],
      hours: [{ minutes: 600, hourlyCostCents: 5_000, freelancer: false }],
    });
    expect(r.revenueCents).toBe(1_000_000);
    expect(r.laborCents).toBe(50_000);
    expect(r.freelancersCents).toBe(120_000);
    expect(r.expensesCents).toBe(100_000);
    expect(r.taxCents).toBe(60_000);
    expect(r.taxSource).toBe("estimado");
    expect(r.totalCostCents).toBe(380_000);
    expect(r.resultCents).toBe(620_000);
    expect(r.margin).toBeCloseTo(0.62);
    expect(r.receivedCents).toBe(300_000);
    expect(r.toReceiveCents).toBe(700_000);
  });
  it("sem receita não há margem (sem divisão por zero)", () => {
    const r = projectResult({ proposalTotalCents: null, taxPercent: 10, overheadCents: 0, entries: [despesa("producao", 10_000)], hours: [] });
    expect(r.revenueCents).toBe(0);
    expect(r.margin).toBeNull();
    expect(r.resultCents).toBe(-10_000);
    expect(formatRatio(r.margin)).toBe("—");
  });
  it("sem orçamento, a receita contratada é a soma das receitas lançadas", () => {
    const r = projectResult({ proposalTotalCents: null, taxPercent: 0, overheadCents: 0, entries: [receita(200_000, true), receita(100_000)], hours: [] });
    expect(r.revenueSource).toBe("lancamentos");
    expect(r.revenueCents).toBe(300_000);
    expect(r.toReceiveCents).toBe(100_000);
    expect(r.margin).toBe(1);
  });
  it("não duplica: freelancer não custa por hora; imposto lançado substitui o estimado", () => {
    const r = projectResult({
      proposalTotalCents: 100_000,
      taxPercent: 10,
      overheadCents: 0,
      entries: [despesa("freelancer", 30_000), despesa("impostos", 7_000)],
      hours: [{ minutes: 120, hourlyCostCents: 9_000, freelancer: true }, { minutes: 60, hourlyCostCents: 0, freelancer: false }],
    });
    expect(r.laborCents).toBe(0);
    expect(r.uncostedMinutes).toBe(180);
    expect(r.taxCents).toBe(7_000);
    expect(r.taxSource).toBe("lancado");
    expect(r.resultCents).toBe(63_000);
  });
  it("formatos", () => {
    expect(formatHours(150)).toBe("2h30");
    expect(formatRatio(0.325)).toBe("32,5%");
  });
});
