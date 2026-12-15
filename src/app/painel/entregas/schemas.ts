import "@/lib/zod-setup";
import { z } from "zod";
import { DELIVERY_LIMITS } from "@/lib/deliveries";
import { DELIVERY_STATUSES, DELIVERY_TEMPLATES } from "@/lib/domain";
import { f } from "@/server/action";

/** "Nova entrega": cliente, projeto e modelo (ou a estrutura de outra entrega). */
export const deliveryCreateSchema = z.object({
  name: f.text(120, "Dê um nome para achar a entrega na lista."),
  clientId: f.id("Selecione o cliente."),
  projectId: f.optionalId(),
  template: z.enum(DELIVERY_TEMPLATES, { error: "Selecione o modelo." }),
  copyStructureFrom: f.optionalId(),
});

/** Edição (os blocos e os materiais chegam em JSON e são validados à parte, por `deliveryBlocksSchema`/`deliveryItemsSchema`). */
export const deliveryUpdateSchema = z.object({
  name: f.text(120, "Dê um nome para achar a entrega na lista."),
  clientId: f.id("Selecione o cliente."),
  projectId: f.optionalId(),
  title: f.optionalText(DELIVERY_LIMITS.title),
  greeting: f.optionalText(DELIVERY_LIMITS.greeting),
  coverMediaId: f.optionalId(),
  signature: f.optionalText(DELIVERY_LIMITS.signature),
  expiresAt: f.optionalDate(),
  internalNotes: f.optionalText(4000),
});

export const deliveryStatusSchema = z.object({ id: f.id("Entrega inválida."), status: z.enum(DELIVERY_STATUSES, { error: "Status inválido." }) });
