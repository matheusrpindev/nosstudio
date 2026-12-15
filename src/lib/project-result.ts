/**
 * RESULTADO REAL DE UM PROJETO — conta pura (sem banco), coberta por `project-result.test.ts`.
 *
 *   resultado = receita contratada − horas da equipe (custo interno) − freelancers − despesas − impostos − rateio
 *   margem    = resultado ÷ receita            (sem receita não há margem: nunca divide por zero)
 *
 * Sem duplicação:
 *  - horas só custam para quem tem custo/hora cadastrado E não é freelancer (freelancer entra pelo lançamento
 *    de despesa "Pagamento de freelancers", nunca pelas horas);
 *  - impostos: se há lançamento de "Impostos e taxas" no projeto, vale o lançado; senão, a estimativa do
 *    orçamento (% sobre a receita). Nunca os dois;
 *  - o rateio de despesas fixas vem do orçamento (um valor por projeto), não dos lançamentos.
 * Custos e margens são internos: quem monta a tela só chama isto para quem pode ver (`canSeeProjectResult`).
 */

export type ResultEntry = { type: "receita" | "despesa"; category: string; amountCents: number; paid: boolean };
export type ResultHours = { minutes: number; hourlyCostCents: number; freelancer: boolean };

export type ProjectResultInput = {
  /** Total do orçamento aceito que gerou o projeto; `null` = projeto sem orçamento (vale a soma das receitas lançadas). */
  proposalTotalCents: number | null;
  /** Premissas do orçamento (0 quando não há orçamento). */
  taxPercent: number;
  overheadCents: number;
  entries: readonly ResultEntry[];
  hours: readonly ResultHours[];
};

export type ProjectResult = {
  revenueCents: number;
  /** De onde veio a receita contratada. */
  revenueSource: "orcamento" | "lancamentos";
  receivedCents: number;
  /** Receita contratada ainda não recebida (nunca negativa). */
  toReceiveCents: number;
  laborCents: number;
  laborMinutes: number;
  /** Minutos registrados por quem não tem custo/hora (ou é freelancer): aparecem, mas não custam. */
  uncostedMinutes: number;
  freelancersCents: number;
  expensesCents: number;
  taxCents: number;
  taxSource: "lancado" | "estimado" | "nenhum";
  overheadCents: number;
  totalCostCents: number;
  resultCents: number;
  /** resultado ÷ receita, ou `null` sem receita. */
  margin: number | null;
};

const cents = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0);

export function projectResult(input: ProjectResultInput): ProjectResult {
  const sum = (list: readonly ResultEntry[]) => list.reduce((total, entry) => total + cents(entry.amountCents), 0);
  const income = input.entries.filter((entry) => entry.type === "receita");
  const costs = input.entries.filter((entry) => entry.type === "despesa");

  const launchedIncome = sum(income);
  const hasProposal = input.proposalTotalCents !== null && cents(input.proposalTotalCents) > 0;
  const revenueCents = hasProposal ? cents(input.proposalTotalCents as number) : launchedIncome;
  const receivedCents = sum(income.filter((entry) => entry.paid));

  let laborCents = 0;
  let laborMinutes = 0;
  let uncostedMinutes = 0;
  for (const row of input.hours) {
    const minutes = cents(row.minutes);
    if (row.freelancer || cents(row.hourlyCostCents) === 0) uncostedMinutes += minutes;
    else {
      laborMinutes += minutes;
      laborCents += Math.round((minutes * cents(row.hourlyCostCents)) / 60);
    }
  }

  const freelancersCents = sum(costs.filter((entry) => entry.category === "freelancer"));
  const launchedTaxCents = sum(costs.filter((entry) => entry.category === "impostos"));
  const expensesCents = sum(costs.filter((entry) => entry.category !== "freelancer" && entry.category !== "impostos"));
  const taxBp = Math.round(Math.min(100, Math.max(0, input.taxPercent || 0)) * 100);
  const estimatedTaxCents = Math.round((revenueCents * taxBp) / 10_000);
  const taxSource = launchedTaxCents > 0 ? "lancado" : estimatedTaxCents > 0 ? "estimado" : "nenhum";
  const taxCents = launchedTaxCents > 0 ? launchedTaxCents : estimatedTaxCents;
  const overheadCents = cents(input.overheadCents);

  const totalCostCents = laborCents + freelancersCents + expensesCents + taxCents + overheadCents;
  const resultCents = revenueCents - totalCostCents;
  return {
    revenueCents,
    revenueSource: hasProposal ? "orcamento" : "lancamentos",
    receivedCents,
    toReceiveCents: Math.max(0, revenueCents - receivedCents),
    laborCents,
    laborMinutes,
    uncostedMinutes,
    freelancersCents,
    expensesCents,
    taxCents,
    taxSource,
    overheadCents,
    totalCostCents,
    resultCents,
    margin: revenueCents > 0 ? resultCents / revenueCents : null,
  };
}

/** "12h30" a partir de minutos. */
export function formatHours(minutes: number): string {
  const total = cents(minutes);
  return `${Math.floor(total / 60)}h${String(total % 60).padStart(2, "0")}`;
}

/** "32,5%" (uma casa), ou "—" sem base de cálculo. */
export function formatRatio(value: number | null): string {
  return value === null ? "—" : `${(value * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}
