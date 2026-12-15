/** Tons das oportunidades (os rótulos vêm de `src/lib/domain.ts`). */
import type { BadgeTone } from "@/components/ui/badge";
import type { OpportunityStage } from "@/lib/domain";

export const OPPORTUNITY_STAGE_TONES: Record<OpportunityStage, BadgeTone> = {
  novo_contato: "lima",
  atendimento: "roxo",
  proposta_enviada: "roxo",
  negociacao: "alerta",
  assinatura: "alerta",
  ganho: "sucesso",
  perdido: "perigo",
};
