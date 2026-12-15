"use server";

/**
 * Server Actions de Oportunidades (módulo de permissão: `clientes`). Padrão do painel: requirePermission → zod →
 * mutação (src/server/opportunities) → logAudit → refresh()/redirect().
 */
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { flashToast } from "@/components/ui/flash";
import { actionError, actionOk, type ActionState } from "@/lib/action-state";
import { logAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { CONTACT_SOURCES, INTERACTION_KINDS, OPPORTUNITY_STAGE_LABELS, OPPORTUNITY_STAGES, SERVICE_INTERESTS } from "@/lib/domain";
import { seesInternalNotes } from "@/lib/permissions";
import { f, parseForm, parseInput } from "@/server/action";
import { localDateTimeToDate } from "@/server/clients/local-time";
import { addOpportunityInteraction, createOpportunity, deleteOpportunity, setOpportunityStage, updateOpportunity } from "@/server/opportunities";

const LOST_REASON_REQUIRED = "Conte por que a negociação foi perdida — isso ajuda a melhorar as próximas propostas.";
const idSchema = z.object({ id: f.id("Oportunidade inválida.") });

const fields = {
  title: f.text(160, "Dê um nome à negociação. Ex.: Vídeo institucional 2027."),
  serviceInterest: z.enum(SERVICE_INTERESTS, { error: "Selecione o serviço." }),
  source: z.enum(CONTACT_SOURCES, { error: "Selecione a origem." }),
  ownerId: f.optionalId(),
  stage: z.enum(OPPORTUNITY_STAGES, { error: "Selecione a etapa." }),
  lostReason: f.optionalText(500),
  valueCents: f.optionalMoney(),
  nextAction: f.optionalText(300),
  nextActionDate: f.optionalDate(),
  notes: f.optionalText(5000),
};
const requireReason = (value: { stage: string; lostReason: string }, ctx: z.RefinementCtx) => {
  if (value.stage === "perdido" && !value.lostReason) ctx.addIssue({ code: "custom", path: ["lostReason"], message: LOST_REASON_REQUIRED });
};
const createSchema = z.object({ clientId: f.id("Selecione o cliente."), ...fields }).superRefine(requireReason);
const updateSchema = z.object({ id: f.id("Oportunidade inválida."), ...fields }).superRefine(requireReason);

const REF_ERRORS = { client_not_found: "Este cliente não existe mais.", owner_not_found: "Selecione um responsável válido.", not_found: "Esta oportunidade não existe mais." } as const;

export async function createOpportunityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("clientes", "editar");
  const parsed = parseForm(createSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { valueCents, notes, ...rest } = parsed.data;
  const result = await createOpportunity({ ...rest, valueCents: valueCents ?? 0, notes: seesInternalNotes(user) ? notes : "" }, user.id, todayISO());
  if (!result.ok) return actionError(REF_ERRORS[result.reason]);
  await logAudit({ user, action: "create", entity: "opportunity", entityId: result.opportunity.id, summary: `Abriu uma oportunidade para o cliente #${result.opportunity.clientId}` });
  await flashToast("Oportunidade criada.");
  redirect(`/painel/oportunidades/${result.opportunity.id}`);
}

export async function updateOpportunityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("clientes", "editar");
  const parsed = parseForm(updateSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { id, valueCents, notes, ...rest } = parsed.data;
  // quem não vê observações internas não as altera: `undefined` mantém o que está no banco
  const input = { ...rest, valueCents: valueCents ?? 0, ...(seesInternalNotes(user) ? { notes } : {}) };
  const result = await updateOpportunity(id, input, user.id, todayISO());
  if (!result.ok) return actionError(REF_ERRORS[result.reason]);
  await logAudit({ user, action: "update", entity: "opportunity", entityId: id, summary: "Editou uma oportunidade" });
  if (result.stageChanged) await auditStage(user, id, result.stageChanged.from, result.stageChanged.to);
  await flashToast("Oportunidade atualizada.");
  redirect(`/painel/oportunidades/${id}`);
}

type Stage = (typeof OPPORTUNITY_STAGES)[number];
const auditStage = (user: Parameters<typeof logAudit>[0]["user"], id: number, from: Stage, to: Stage, origin = "") =>
  logAudit({ user, action: "status", entity: "opportunity", entityId: id, summary: `Etapa da oportunidade: ${OPPORTUNITY_STAGE_LABELS[from]} → ${OPPORTUNITY_STAGE_LABELS[to]}${origin}` });

/** Chamada pelo funil (Board): recebe `(id, coluna)` direto. "Perdido" exige motivo — só pela ficha. */
export async function moveOpportunityAction(cardId: number, toColumnId: string): Promise<ActionState> {
  const user = await requirePermission("clientes", "editar");
  const parsed = parseInput(z.object({ id: f.id("Oportunidade inválida."), stage: z.enum(OPPORTUNITY_STAGES, { error: "Etapa inválida." }) }), { id: cardId, stage: toColumnId });
  if (!parsed.ok) return actionError(parsed.state.message ?? "Movimento inválido.");
  if (parsed.data.stage === "perdido") return actionError("Para marcar como perdida, abra a oportunidade e informe o motivo.");
  const result = await setOpportunityStage(parsed.data.id, parsed.data.stage, user.id, todayISO());
  if (!result.ok) return actionError(REF_ERRORS.not_found);
  if (result.changed) await auditStage(user, parsed.data.id, result.from, parsed.data.stage, " (funil)");
  refresh();
  return actionOk();
}

const stageSchema = z.object({ id: f.id("Oportunidade inválida."), stage: z.enum(OPPORTUNITY_STAGES, { error: "Selecione a etapa." }), lostReason: f.optionalText(500) }).superRefine(requireReason);

/** Cartão "Etapa" da ficha. */
export async function updateOpportunityStageAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("clientes", "editar");
  const parsed = parseForm(stageSchema, formData);
  if (!parsed.ok) return parsed.state;
  const result = await setOpportunityStage(parsed.data.id, parsed.data.stage, user.id, todayISO(), parsed.data.lostReason);
  if (!result.ok) return actionError(REF_ERRORS.not_found);
  if (!result.changed) return actionOk("A etapa já era essa.");
  await auditStage(user, parsed.data.id, result.from, parsed.data.stage);
  refresh();
  return actionOk("Etapa atualizada.");
}

const MANUAL_KINDS = INTERACTION_KINDS.filter((kind) => kind !== "status") as readonly Exclude<(typeof INTERACTION_KINDS)[number], "status">[];
const interactionSchema = z.object({
  id: f.id("Oportunidade inválida."),
  kind: z.enum(MANUAL_KINDS as [string, ...string[]], { error: "Selecione o tipo de contato." }),
  content: f.text(4000, "Escreva o que aconteceu no contato."),
  occurredAt: z
    .string()
    .transform((v) => localDateTimeToDate(v))
    .refine((v): v is Date => v !== null, "Informe uma data e hora válidas."),
  nextAction: f.optionalText(300),
  nextActionDate: f.optionalDate(),
});

/** Registra um contato e, de quebra, a próxima ação (o que sempre deveria sair de um contato). */
export async function addOpportunityInteractionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("clientes", "editar");
  const parsed = parseForm(interactionSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { id, kind, content, occurredAt, nextAction, nextActionDate } = parsed.data;
  const keepNext = !nextAction && !nextActionDate; // campos vazios = não mexe na próxima ação atual
  const created = await addOpportunityInteraction({ opportunityId: id, userId: user.id, kind: kind as (typeof MANUAL_KINDS)[number], content, occurredAt, ...(keepNext ? {} : { nextAction, nextActionDate }) });
  if (!created) return actionError(REF_ERRORS.not_found);
  await logAudit({ user, action: "create", entity: "client_interaction", entityId: created.id, summary: `Registrou um contato na oportunidade #${id}` });
  refresh();
  return actionOk("Contato registrado.");
}

export async function deleteOpportunityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("clientes", "excluir");
  const parsed = parseForm(idSchema, formData);
  if (!parsed.ok) return parsed.state;
  const deleted = await deleteOpportunity(parsed.data.id);
  if (deleted) await logAudit({ user, action: "delete", entity: "opportunity", entityId: deleted.id, summary: "Excluiu uma oportunidade" });
  await flashToast("Oportunidade excluída.");
  redirect(deleted ? `/painel/clientes/${deleted.clientId}` : "/painel/oportunidades");
}
