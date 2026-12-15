"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { actionError, actionOk, type ActionState } from "@/lib/action-state";
import { logAudit } from "@/lib/audit";
import { requirePanelUser } from "@/lib/auth";
import { parseForm } from "@/server/action";
import { dismissAlert } from "@/server/alerts";

const schema = z.object({ key: z.string().trim().min(3).max(120) });

/**
 * Dispensa um alerta. Qualquer conta do painel pode dispensar os alertas QUE ELA VÊ: `dismissAlert` confere, com os
 * dados do banco, que a chave existe agora e que o módulo dela é visível para a pessoa.
 */
export async function dismissAlertAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePanelUser();
  const parsed = parseForm(schema, formData);
  if (!parsed.ok) return actionError("Alerta inválido.");
  const done = await dismissAlert(user, parsed.data.key);
  if (!done) return actionError("Este alerta não existe mais.");
  await logAudit({ user, action: "update", entity: "alert", entityId: parsed.data.key, summary: "Dispensou um alerta de acompanhamento" });
  refresh();
  return actionOk("Alerta dispensado.");
}
