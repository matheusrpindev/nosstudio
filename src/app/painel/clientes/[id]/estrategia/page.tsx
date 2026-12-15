import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ActionForm, Field, FormActions, SubmitButton } from "@/components/ui/form";
import { Checkbox, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { STRATEGY_FIELD_HINTS, STRATEGY_FIELD_LABELS, STRATEGY_FIELDS } from "@/lib/domain";
import { normalizeStrategy, normalizeStrategyShare, STRATEGY_TEXT_MAX } from "@/lib/strategy";
import { getClient } from "@/server/clients/admin";
import { updateClientStrategyAction } from "../../actions";

export const metadata: Metadata = { title: "Estratégia do cliente" };
export const instant = false;

export default async function ClientStrategyPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("clientes", "editar");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const client = await getClient(id);
  if (!client) notFound();
  const strategy = normalizeStrategy(client.strategy);
  const shared = new Set(normalizeStrategyShare(client.strategyShare, strategy));

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={`Estratégia de ${client.name}`}
        description="O que orienta o trabalho para este cliente. Fica no painel; a equipe escalada nos projetos dele vê apenas os campos que você marcar."
        back={{ href: `/painel/clientes/${client.id}`, label: "Voltar ao cliente" }}
      />
      <ActionForm action={updateClientStrategyAction} hidden={{ id: client.id }} className="space-y-4">
        {STRATEGY_FIELDS.map((field) => (
          <Card key={field} className="space-y-3">
            <Field name={field} label={STRATEGY_FIELD_LABELS[field]} hint={STRATEGY_FIELD_HINTS[field]} optional>
              <Textarea defaultValue={strategy[field] ?? ""} maxLength={STRATEGY_TEXT_MAX} rows={2} />
            </Field>
            <Checkbox name={`share_${field}`} label="Mostrar à equipe escalada" defaultChecked={shared.has(field)} />
          </Card>
        ))}
        <p className="hint">Campo em branco nunca é mostrado. O cliente não vê esta página.</p>
        <FormActions>
          <SubmitButton pendingLabel="Salvando…">Salvar estratégia</SubmitButton>
          <ButtonLink href={`/painel/clientes/${client.id}`} variant="ghost">
            Cancelar
          </ButtonLink>
        </FormActions>
      </ActionForm>
    </div>
  );
}
