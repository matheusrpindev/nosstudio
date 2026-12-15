import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ActionForm, Field, FieldRow, FormActions, SubmitButton, type FormAction } from "@/components/ui/form";
import { DateInput, Input, Select, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/masked-inputs";
import { CONTACT_SOURCE_LABELS, SERVICE_INTEREST_LABELS } from "@/lib/domain";
import type { OpportunityDetail } from "@/server/opportunities";
import type { Option } from "@/server/options";
import { StageFields } from "./stage-fields";

/** Cadastro e edição de uma oportunidade (com `opportunity` ele edita; o cliente não muda depois de criada). */
export function OpportunityForm({
  action,
  opportunity,
  clients,
  owners,
  defaults,
  cancelHref,
  submitLabel,
  showNotes,
}: {
  action: FormAction;
  opportunity?: OpportunityDetail;
  clients: Option[];
  owners: Option[];
  defaults?: { clientId?: number; ownerId?: number };
  cancelHref: string;
  submitLabel: string;
  showNotes: boolean;
}) {
  const ownerOptions = opportunity?.ownerId && !owners.some((o) => o.value === opportunity.ownerId) ? [...owners, { value: opportunity.ownerId, label: `${opportunity.ownerName ?? "Usuário removido"} (inativo)` }] : owners;
  return (
    <ActionForm action={action} hidden={opportunity ? { id: opportunity.id } : undefined} className="space-y-4">
      <Card as="section" aria-labelledby="negociacao-titulo" className="space-y-5">
        <CardHeader id="negociacao-titulo" title="A negociação" />
        {opportunity ? (
          <p className="text-texto-suave text-sm">
            Cliente: <strong className="text-texto">{opportunity.clientName}</strong>
          </p>
        ) : (
          <Field name="clientId" label="Cliente" hint="Não está na lista? Cadastre o cliente primeiro." required>
            <Select options={clients} placeholder="Selecione o cliente" defaultValue={defaults?.clientId ?? ""} />
          </Field>
        )}
        <Field name="title" label="O que está sendo negociado" hint="Ex.: Vídeo institucional 2027, Pacote mensal de conteúdo." required>
          <Input autoComplete="off" maxLength={160} defaultValue={opportunity?.title} />
        </Field>
        <FieldRow>
          <Field name="serviceInterest" label="Serviço" required>
            <Select options={SERVICE_INTEREST_LABELS} defaultValue={opportunity?.serviceInterest ?? "outro"} />
          </Field>
          <Field name="source" label="Por onde chegou" required>
            <Select options={CONTACT_SOURCE_LABELS} defaultValue={opportunity?.source ?? "outro"} />
          </Field>
        </FieldRow>
        <FieldRow>
          <Field name="ownerId" label="Responsável" hint="Quem conduz esta negociação." optional>
            <Select options={ownerOptions} placeholder="Sem responsável" defaultValue={opportunity?.ownerId ?? defaults?.ownerId ?? ""} />
          </Field>
          <Field name="valueCents" label="Valor estimado" hint="Passa a acompanhar o total do orçamento quando ele for enviado." optional>
            <MoneyInput defaultValue={opportunity?.valueCents ? opportunity.valueCents : undefined} />
          </Field>
        </FieldRow>
      </Card>

      <Card as="section" aria-labelledby="andamento-titulo" className="space-y-5">
        <CardHeader id="andamento-titulo" title="Andamento" />
        <StageFields defaultStage={opportunity?.stage ?? "novo_contato"} defaultLostReason={opportunity?.lostReason} />
        <FieldRow>
          <Field name="nextAction" label="Próxima ação" hint="O que precisa acontecer agora. Ex.: ligar para confirmar o briefing." optional>
            <Input autoComplete="off" maxLength={300} defaultValue={opportunity?.nextAction} />
          </Field>
          <Field name="nextActionDate" label="Data da próxima ação" optional>
            <DateInput defaultValue={opportunity?.nextActionDate ?? undefined} />
          </Field>
        </FieldRow>
        {showNotes ? (
          <Field name="notes" label="Observações internas" hint="Só os sócios veem isto." optional>
            <Textarea rows={3} maxLength={5000} defaultValue={opportunity?.notes} />
          </Field>
        ) : null}
      </Card>

      <FormActions>
        <SubmitButton pendingLabel="Salvando…">{submitLabel}</SubmitButton>
        <ButtonLink href={cancelHref} variant="ghost">
          Cancelar
        </ButtonLink>
      </FormActions>
    </ActionForm>
  );
}
