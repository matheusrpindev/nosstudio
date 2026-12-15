/** Tons dos status de entrega (os rótulos vêm de `src/lib/domain.ts`). */
import type { BadgeTone } from "@/components/ui/badge";
import type { DeliveryStatus } from "@/lib/domain";

export const DELIVERY_STATUS_TONES: Record<DeliveryStatus, BadgeTone> = {
  rascunho: "neutral",
  revisao: "alerta",
  aprovado: "roxo",
  publicado: "sucesso",
  expirado: "alerta",
  revogado: "perigo",
};

/** Texto do botão que leva a cada status. */
export const DELIVERY_STATUS_ACTIONS: Record<DeliveryStatus, string> = {
  rascunho: "Voltar para rascunho",
  revisao: "Enviar para revisão interna",
  aprovado: "Aprovar",
  publicado: "Publicar (liberar o link)",
  expirado: "",
  revogado: "Revogar o link",
};
