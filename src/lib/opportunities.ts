/**
 * Regras puras do funil de OPORTUNIDADES (sem banco, sem Next) — cobertas por `opportunities.test.ts`.
 *
 * A etapa comercial é da oportunidade; a operacional é do projeto. Uma proposta enviada, aceita, um contrato
 * assinado ou um projeto criado fazem a oportunidade andar sozinha — só PARA A FRENTE e só enquanto ela está em
 * aberto ("Ganho" e "Perdido" são decisão de gente e não são desfeitos por automação). Proposta em rascunho não
 * move nada: rascunho fica separado de enviado.
 */
import { addDays, type ISODate } from "@/lib/dates";
import { OPPORTUNITY_OPEN_STAGES, OPPORTUNITY_STAGE_LABELS, isOpenOpportunity, type OpportunityStage } from "@/lib/domain";

export const OPPORTUNITY_EVENTS = ["proposta_enviada", "proposta_aceita", "contrato_assinado", "projeto_criado"] as const;
export type OpportunityEvent = (typeof OPPORTUNITY_EVENTS)[number];

export const OPPORTUNITY_EVENT_TARGET: Record<OpportunityEvent, OpportunityStage> = {
  proposta_enviada: "proposta_enviada",
  proposta_aceita: "assinatura",
  contrato_assinado: "ganho",
  projeto_criado: "ganho",
};

const ORDER: readonly OpportunityStage[] = [...OPPORTUNITY_OPEN_STAGES, "ganho"];

/** Nova etapa depois do acontecimento, ou `null` se a oportunidade fica onde está. */
export function opportunityAdvance(current: OpportunityStage, event: OpportunityEvent): OpportunityStage | null {
  if (!isOpenOpportunity(current)) return null;
  const target = OPPORTUNITY_EVENT_TARGET[event];
  return ORDER.indexOf(target) > ORDER.indexOf(current) ? target : null;
}

/** Linha do histórico: "Etapa: Atendimento → Proposta enviada (proposta 2026-001 enviada)". */
export function stageChangeText(from: OpportunityStage, to: OpportunityStage, detail?: { reason?: string; lostReason?: string }): string {
  const base = `Etapa: ${OPPORTUNITY_STAGE_LABELS[from]} → ${OPPORTUNITY_STAGE_LABELS[to]}${detail?.reason ? ` (${detail.reason})` : ""}`;
  return to === "perdido" && detail?.lostReason?.trim() ? `${base}\nMotivo: ${detail.lostReason.trim()}` : base;
}

// ---------------------------------------------------------------- pendências
export const OPPORTUNITY_PENDINGS = ["sem_responsavel", "sem_acao", "acao_atrasada", "sem_retorno"] as const;
export type OpportunityPending = (typeof OPPORTUNITY_PENDINGS)[number];
export const OPPORTUNITY_PENDING_LABELS: Record<OpportunityPending, string> = {
  sem_responsavel: "Sem responsável",
  sem_acao: "Sem próxima ação",
  acao_atrasada: "Próxima ação atrasada",
  sem_retorno: "Sem retorno",
};

export type PendingInput = {
  stage: OpportunityStage;
  ownerId: number | null;
  nextAction: string;
  nextActionDate: ISODate | null;
  /** Dia (fuso do estúdio) do último contato; sem contato registrado, o dia em que a oportunidade nasceu. */
  lastContactDay: ISODate;
};

/** O que falta numa oportunidade EM ABERTO (as encerradas nunca têm pendência). `staleDays` 0 = regra desligada. */
export function opportunityPendings(input: PendingInput, today: ISODate, staleDays: number): OpportunityPending[] {
  if (!isOpenOpportunity(input.stage)) return [];
  const list: OpportunityPending[] = [];
  if (input.ownerId === null) list.push("sem_responsavel");
  if (!input.nextAction.trim() && !input.nextActionDate) list.push("sem_acao");
  else if (input.nextActionDate && input.nextActionDate < today) list.push("acao_atrasada");
  if (staleDays > 0 && input.lastContactDay <= addDays(today, -staleDays)) list.push("sem_retorno");
  return list;
}

// --------------------------------------------------------------- indicadores
/** Conversão = ganhos ÷ (ganhos + perdas). Sem nenhuma negociação encerrada não há taxa (nunca divide por zero). */
export function conversionRate(won: number, lost: number): number | null {
  const closed = won + lost;
  return closed > 0 ? won / closed : null;
}

/** Ticket médio dos ganhos (centavos), ou `null` sem nenhum ganho. */
export function averageTicket(totalWonCents: number, won: number): number | null {
  return won > 0 ? Math.round(totalWonCents / won) : null;
}
