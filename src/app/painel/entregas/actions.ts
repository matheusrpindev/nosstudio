"use server";

/**
 * Server Actions das Entregas. Permissão: módulo `projetos` (a entrega é a apresentação de um projeto ao
 * cliente) — criar/editar = `editar`; publicar, revogar e trocar o link = `compartilhar`; excluir = `excluir`.
 */
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { flashToast } from "@/components/ui/flash";
import { actionError, actionOk, type ActionState } from "@/lib/action-state";
import { logAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { canChangeDeliveryStatus, deliveryBlocksSchema, deliveryItemsSchema, deliveryPublishBlockers, effectiveDeliveryStatus } from "@/lib/deliveries";
import { DELIVERY_STATUS_LABELS } from "@/lib/domain";
import { f, jsonField, parseForm } from "@/server/action";
import { createDelivery, deleteDelivery, findDeliveryLinkErrors, getDelivery, rotateDeliveryToken, setDeliveryStatus, updateDelivery } from "@/server/deliveries/admin";
import { getMediaById, releaseMedia } from "@/server/media";
import { deliveryCreateSchema, deliveryStatusSchema, deliveryUpdateSchema } from "./schemas";

const idSchema = z.object({ id: f.id("Entrega inválida.") });

function formValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) if (typeof value === "string") values[key] = value;
  return values;
}

export async function createDeliveryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("projetos", "editar");
  const parsed = parseForm(deliveryCreateSchema, formData);
  if (!parsed.ok) return parsed.state;
  const fieldErrors = await findDeliveryLinkErrors(parsed.data);
  if (Object.keys(fieldErrors).length > 0) return actionError("Confira os campos destacados.", { fieldErrors, values: formValues(formData) });

  const delivery = await createDelivery({ ...parsed.data, createdBy: user.id });
  await logAudit({ user, action: "create", entity: "delivery", entityId: delivery.id, summary: "Criou uma entrega (rascunho)" });
  await flashToast("Entrega criada em rascunho. Preencha e publique quando estiver pronta.");
  redirect(`/painel/entregas/${delivery.id}`);
}

export async function updateDeliveryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("projetos", "editar");
  const id = parseForm(idSchema, formData);
  if (!id.ok) return id.state;
  const parsed = parseForm(deliveryUpdateSchema, formData);
  if (!parsed.ok) return parsed.state;
  const blocks = deliveryBlocksSchema.safeParse(jsonField(formData, "blocks") ?? []);
  const items = deliveryItemsSchema.safeParse(jsonField(formData, "items") ?? []);
  const values = formValues(formData);
  if (!blocks.success) return actionError(blocks.error.issues[0]?.message ?? "Confira os blocos de texto.", { values });
  if (!items.success) return actionError(items.error.issues[0]?.message ?? "Confira os materiais.", { values });

  const fieldErrors = await findDeliveryLinkErrors(parsed.data);
  if (parsed.data.coverMediaId) {
    const cover = await getMediaById(parsed.data.coverMediaId);
    if (!cover || cover.visibility !== "public" || !cover.mime.startsWith("image/")) fieldErrors.coverMediaId = "Imagem inválida. Envie a capa de novo.";
  }
  if (Object.keys(fieldErrors).length > 0) return actionError("Confira os campos destacados.", { fieldErrors, values });

  const result = await updateDelivery(id.data.id, { ...parsed.data, blocks: blocks.data, items: items.data });
  if (!result) return actionError("Esta entrega não existe mais.");
  // capa trocada/removida: o arquivo antigo é apagado se nada mais o usar
  if (result.before.coverMediaId !== result.after.coverMediaId) await releaseMedia([result.before.coverMediaId]);
  await logAudit({ user, action: "update", entity: "delivery", entityId: id.data.id, summary: "Editou uma entrega" });
  refresh();
  return actionOk("Entrega salva.");
}

export async function updateDeliveryStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("projetos", "editar");
  const parsed = parseForm(deliveryStatusSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { id, status } = parsed.data;
  // liberar ou cortar o acesso do cliente é "compartilhar"; os passos internos são só "editar"
  if (status === "publicado" || status === "revogado") await requirePermission("projetos", "compartilhar");
  if (status === "expirado") return actionError("Para expirar uma entrega, mude a validade dela.");

  const delivery = await getDelivery(id);
  if (!delivery) return actionError("Esta entrega não existe mais.");
  const today = todayISO();
  if (!canChangeDeliveryStatus(effectiveDeliveryStatus(delivery, today), status)) {
    return actionError(`Não dá para passar de “${DELIVERY_STATUS_LABELS[effectiveDeliveryStatus(delivery, today)]}” para “${DELIVERY_STATUS_LABELS[status]}”.`);
  }
  if (status === "publicado") {
    const blockers = deliveryPublishBlockers(delivery, today);
    if (blockers.length > 0) return actionError(`Antes de publicar: ${blockers.join(" ")}`);
  }
  await setDeliveryStatus(id, status);
  await logAudit({ user, action: "status", entity: "delivery", entityId: id, summary: `Status da entrega: ${DELIVERY_STATUS_LABELS[status]}` });
  refresh();
  return actionOk(status === "publicado" ? "Entrega publicada. O link já abre para o cliente." : status === "revogado" ? "Link revogado. A página não abre mais." : "Status atualizado.");
}

/** Gera outro endereço para a entrega; o anterior para de abrir na hora. */
export async function rotateDeliveryLinkAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("projetos", "compartilhar");
  const parsed = parseForm(idSchema, formData);
  if (!parsed.ok) return parsed.state;
  const delivery = await rotateDeliveryToken(parsed.data.id);
  if (!delivery) return actionError("Esta entrega não existe mais.");
  await logAudit({ user, action: "update", entity: "delivery", entityId: delivery.id, summary: "Trocou o link de uma entrega" });
  refresh();
  return actionOk("Link trocado. O endereço antigo não abre mais.");
}

export async function deleteDeliveryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("projetos", "excluir");
  const parsed = parseForm(idSchema, formData);
  if (!parsed.ok) return parsed.state;
  const deleted = await deleteDelivery(parsed.data.id);
  if (deleted) {
    await releaseMedia([deleted.coverMediaId]);
    await logAudit({ user, action: "delete", entity: "delivery", entityId: deleted.id, summary: "Excluiu uma entrega" });
  }
  await flashToast("Entrega excluída.");
  redirect("/painel/entregas");
}
