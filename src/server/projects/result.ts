/**
 * Resultado real de um projeto — leitura do banco para a conta pura de `src/lib/project-result.ts`.
 * DADO INTERNO (custos, custo/hora, margem): só chame para quem passa em `canSeeProjectResult`.
 */
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { financeEntries, projects, proposalCosts, proposals, timeEntries, users } from "@/db/schema";
import { canEverywhere, seesInternalNotes, type PermissionSubject } from "@/lib/permissions";
import { projectResult, type ProjectResult } from "@/lib/project-result";
import { internalNumbers, type InternalNumbers } from "@/lib/proposals/calc";
import { proposalTotalCents } from "@/server/opportunities";

/** Custos e margens: financeiro inteiro + acesso integral (os mesmos que veem o cálculo interno do orçamento). */
export const canSeeProjectResult = (subject: PermissionSubject): boolean => canEverywhere(subject, "financeiro", "ver") && seesInternalNotes(subject);

export type ProjectResultView = {
  real: ProjectResult;
  /** Previsto no orçamento de origem (`null` quando o projeto não nasceu de um orçamento). */
  planned: (Pick<InternalNumbers, "directCostCents" | "overheadCents" | "taxCents" | "totalCostCents" | "profitCents" | "netMarginPercent"> & { priceCents: number; proposalId: number; label: string }) | null;
};

export async function getProjectResult(projectId: number): Promise<ProjectResultView | null> {
  const [project] = await db.select({ id: projects.id, proposalId: projects.proposalId }).from(projects).where(eq(projects.id, projectId));
  if (!project) return null;
  const [entries, hours, proposalRows] = await Promise.all([
    db.select({ type: financeEntries.type, category: financeEntries.category, amountCents: financeEntries.amountCents, paidAt: financeEntries.paidAt }).from(financeEntries).where(eq(financeEntries.projectId, projectId)),
    db
      .select({ minutes: timeEntries.minutes, hourlyCostCents: users.hourlyCostCents, role: users.role })
      .from(timeEntries)
      .innerJoin(users, eq(users.id, timeEntries.userId))
      .where(eq(timeEntries.projectId, projectId)),
    project.proposalId ? db.select().from(proposals).where(eq(proposals.id, project.proposalId)) : [],
  ]);
  const proposal = proposalRows[0] ?? null;
  const priceCents = proposal ? await proposalTotalCents(db, proposal) : null;
  const costs = proposal ? await db.select({ amountCents: proposalCosts.amountCents }).from(proposalCosts).where(eq(proposalCosts.proposalId, proposal.id)) : [];

  const real = projectResult({
    proposalTotalCents: priceCents,
    taxPercent: proposal?.taxPercent ?? 0,
    overheadCents: proposal?.overheadCents ?? 0,
    entries: entries.map((entry) => ({ type: entry.type, category: entry.category, amountCents: entry.amountCents, paid: entry.paidAt !== null })),
    hours: hours.map((row) => ({ minutes: row.minutes, hourlyCostCents: row.hourlyCostCents, freelancer: row.role === "freelancer" })),
  });
  if (!proposal || priceCents === null) return { real, planned: null };
  const numbers = internalNumbers({ totalCents: priceCents, costs, overheadCents: proposal.overheadCents, taxPercent: proposal.taxPercent, targetMarginPercent: proposal.targetMarginPercent });
  return {
    real,
    planned: {
      priceCents,
      proposalId: proposal.id,
      label: `${proposal.number}${proposal.version > 1 ? ` v${proposal.version}` : ""}`,
      directCostCents: numbers.directCostCents,
      overheadCents: numbers.overheadCents,
      taxCents: numbers.taxCents,
      totalCostCents: numbers.totalCostCents,
      profitCents: numbers.profitCents,
      netMarginPercent: numbers.netMarginPercent,
    },
  };
}
