"use client";

import { useState } from "react";
import { Field } from "@/components/ui/form";
import { Select, Textarea } from "@/components/ui/input";
import { OPPORTUNITY_STAGE_LABELS, type OpportunityStage } from "@/lib/domain";

/** Etapa + "motivo da perda" (só aparece, e é obrigatório, em "Perdido"). Select não controlado de propósito. */
export function StageFields({ defaultStage, defaultLostReason = "" }: { defaultStage: OpportunityStage; defaultLostReason?: string }) {
  const [stage, setStage] = useState<OpportunityStage>(defaultStage);
  return (
    <>
      <Field name="stage" label="Etapa" required>
        <Select options={OPPORTUNITY_STAGE_LABELS} defaultValue={defaultStage} onChange={(event) => setStage(event.target.value as OpportunityStage)} />
      </Field>
      {stage === "perdido" ? (
        <Field name="lostReason" label="Motivo da perda" hint="Preço, prazo, escolheu outro estúdio, desistiu do projeto…" required>
          <Textarea rows={2} maxLength={500} defaultValue={defaultLostReason} />
        </Field>
      ) : null}
    </>
  );
}
