"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { actionOk, type ActionState } from "@/lib/action-state";
import { logAudit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { isValidEmail } from "@/lib/format";
import { f, jsonField, parseForm, parseInput } from "@/server/action";
import { saveSetting } from "@/server/settings";

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(160, "E-mail longo demais.")
  .refine(isValidEmail, "Há um e-mail inválido na lista.");

const schema = z.object({
  notifyOnLead: f.checkbox(),
  leadEmails: z.array(emailSchema).max(10, "No máximo 10 destinatários."),
});

/**
 * Só administradores: a lista define para onde vão os dados de cada pedido de orçamento. Uma conta de acesso
 * técnico (temporária) não pode colocar um endereço de fora que continuaria recebendo leads depois de revogada.
 */
export async function saveNotificationsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = parseInput(schema, { notifyOnLead: formData.get("notifyOnLead") ?? undefined, leadEmails: jsonField(formData, "leadEmails") ?? [] });
  if (!parsed.ok) {
    // o erro de um item da lista (`leadEmails.2`) aparece no campo da lista inteira
    const errors = parsed.state.fieldErrors ?? {};
    const listError = Object.entries(errors).find(([key]) => key.startsWith("leadEmails"))?.[1];
    return listError ? { ...parsed.state, fieldErrors: { ...errors, leadEmails: listError } } : parsed.state;
  }

  const leadEmails = [...new Set(parsed.data.leadEmails)];
  await saveSetting("notifications", { notifyOnLead: parsed.data.notifyOnLead, leadEmails }, user.id);
  await logAudit({
    user,
    action: "update",
    entity: "settings",
    entityId: "notifications",
    // os endereços ficam na auditoria: dá para ver quem incluiu um destinatário e quando
    summary: `Aviso de novo lead por e-mail: ${parsed.data.notifyOnLead ? "ligado" : "desligado"} (${leadEmails.length === 0 ? "todos os usuários ativos" : `destinatários: ${leadEmails.join(", ")}`})`,
  });
  refresh();
  return actionOk("Notificações salvas.");
}

// ------------------------------------------------------------- regras dos alertas
const whole = (max: number, label: string) =>
  z
    .string()
    .trim()
    .transform((v) => (v === "" ? 0 : Number(v)))
    .refine((v) => Number.isInteger(v) && v >= 0 && v <= max, `${label}: informe um número inteiro de 0 a ${max}.`);

const alertSchema = z.object({
  draftHours: whole(720, "Rascunho parado"),
  sentDays: whole(90, "Sem resposta"),
  dueDays: whole(30, "Antes do vencimento"),
  inactiveDays: whole(730, "Cliente parado"),
  staleDays: whole(90, "Sem retorno"),
  suggestProject: f.checkbox(),
  suggestReview: f.checkbox(),
});

/** Regras dos alertas de acompanhamento (sugestões internas; nada é enviado ao cliente). 0 desliga a regra. */
export async function saveAlertRulesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = parseForm(alertSchema, formData);
  if (!parsed.ok) return parsed.state;
  await saveSetting("alerts", parsed.data, user.id);
  await logAudit({ user, action: "update", entity: "settings", entityId: "alerts", summary: "Alterou as regras dos alertas de acompanhamento" });
  refresh();
  return actionOk("Regras dos alertas salvas.");
}
