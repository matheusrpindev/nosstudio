"use client";

import { ActionForm, Field, FieldRow, FormActions, SubmitButton } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { StringListField } from "@/components/ui/list-fields";
import { Switch } from "@/components/ui/switch";
import type { Settings } from "@/lib/settings";
import { saveAlertRulesAction, saveNotificationsAction } from "./actions";

export function NotificationsForm({ defaults }: { defaults: { notifyOnLead: boolean; leadEmails: string[] } }) {
  return (
    <ActionForm action={saveNotificationsAction}>
      <Switch name="notifyOnLead" label="Avisar por e-mail a cada novo lead" hint="Vale para pedidos que chegam pelo formulário do site." defaultChecked={defaults.notifyOnLead} />
      <StringListField
        name="leadEmails"
        label="Quem recebe o aviso"
        hint="Deixe a lista vazia para avisar todos os usuários ativos do painel."
        defaultValue={defaults.leadEmails}
        placeholder="nome@dominio.com.br"
        addLabel="Adicionar e-mail"
        emptyLabel="Nenhum e-mail na lista: o aviso vai para todos os usuários ativos."
        max={10}
        maxLength={160}
      />
      <FormActions>
        <SubmitButton pendingLabel="Salvando…">Salvar</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}

const days = { type: "number", inputMode: "numeric", min: 0, step: 1 } as const;

/** Regras dos alertas de acompanhamento. Em cada prazo, 0 desliga a regra. */
export function AlertRulesForm({ defaults }: { defaults: Settings["alerts"] }) {
  return (
    <ActionForm action={saveAlertRulesAction} className="space-y-4">
      <FieldRow>
        <Field name="draftHours" label="Orçamento parado em rascunho" hint="Horas sem alteração até sugerir um lembrete." required>
          <Input {...days} max={720} defaultValue={defaults.draftHours} />
        </Field>
        <Field name="sentDays" label="Orçamento enviado sem resposta" hint="Dias depois do envio." required>
          <Input {...days} max={90} defaultValue={defaults.sentDays} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field name="dueDays" label="Antes de um vencimento" hint="Dias antes da validade do orçamento, de um recebimento ou de um prazo de entrega." required>
          <Input {...days} max={30} defaultValue={defaults.dueDays} />
        </Field>
        <Field name="staleDays" label="Oportunidade sem retorno" hint="Dias sem contato registrado numa negociação em aberto." required>
          <Input {...days} max={90} defaultValue={defaults.staleDays} />
        </Field>
      </FieldRow>
      <Field name="inactiveDays" label="Cliente sem trabalho ativo" hint="Dias desde o último trabalho até sugerir uma retomada." required>
        <Input {...days} max={730} defaultValue={defaults.inactiveDays} />
      </Field>
      <Switch name="suggestProject" label="Sugerir criar o projeto" hint="Quando a proposta é aceita ou a negociação é ganha e ainda não há projeto." defaultChecked={defaults.suggestProject} />
      <Switch name="suggestReview" label="Sugerir pedir a avaliação" hint="Quando um projeto é entregue e o cliente ainda não avaliou (por 30 dias)." defaultChecked={defaults.suggestReview} />
      <FormActions>
        <SubmitButton pendingLabel="Salvando…">Salvar regras</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}
