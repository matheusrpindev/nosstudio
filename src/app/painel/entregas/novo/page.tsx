import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ActionForm, Field, FieldRow, FormActions, SubmitButton } from "@/components/ui/form";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { paramId, type PageSearchParams } from "@/components/ui/search-params";
import { requirePermission } from "@/lib/auth";
import { DELIVERY_TEMPLATE_LABELS } from "@/lib/domain";
import { getDeliveryStructureOptions } from "@/server/deliveries/admin";
import { getClientOptions, getProjectOptions } from "@/server/options";
import { createDeliveryAction } from "../actions";

export const metadata: Metadata = { title: "Nova entrega" };
export const instant = false;

const asOptions = (list: { value: number; label: string }[]) => list.map((o) => ({ value: String(o.value), label: o.label }));

export default async function NewDeliveryPage({ searchParams }: { searchParams: PageSearchParams }) {
  await requirePermission("projetos", "editar");
  const params = await searchParams;
  const [clients, projects, structures] = await Promise.all([getClientOptions(), getProjectOptions(), getDeliveryStructureOptions()]);
  const requestedClient = paramId(params.cliente);
  const requestedProject = paramId(params.projeto);
  const clientId = clients.some((c) => c.value === requestedClient) ? requestedClient : undefined;
  const projectId = projects.some((p) => p.value === requestedProject) ? requestedProject : undefined;

  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Nova entrega"
        description="Escolha o cliente, o projeto e o modelo. A entrega nasce em rascunho, com os blocos do modelo em branco para você preencher."
        back={{ href: "/painel/entregas", label: "Entregas" }}
      />
      <ActionForm action={createDeliveryAction}>
        <Card className="space-y-5">
          <Field name="name" label="Nome interno" hint="Só aparece no painel, para achar a entrega na lista. Ex.: Reels de inauguração — dezembro" required>
            <Input autoComplete="off" maxLength={120} />
          </Field>
          <FieldRow>
            <Field name="clientId" label="Cliente" required>
              <Select options={asOptions(clients)} placeholder="Selecione" defaultValue={clientId ? String(clientId) : ""} />
            </Field>
            <Field name="projectId" label="Projeto" optional>
              <Select options={asOptions(projects)} placeholder="Sem projeto" defaultValue={projectId ? String(projectId) : ""} />
            </Field>
          </FieldRow>
          <Field name="template" label="Modelo" hint="Define os blocos e botões iniciais. Dá para acrescentar, tirar e reordenar depois." required>
            <Select options={DELIVERY_TEMPLATE_LABELS} defaultValue="video" />
          </Field>
          {structures.length > 0 ? (
            <Field
              name="copyStructureFrom"
              label="Ou copiar a estrutura de outra entrega"
              hint="Copia só os títulos dos blocos e os nomes dos botões, na mesma ordem. Textos, links, capa e dados do outro cliente não são copiados."
              optional
            >
              <Select options={asOptions(structures)} placeholder="Não copiar (usar o modelo)" defaultValue="" />
            </Field>
          ) : null}
        </Card>
        <FormActions>
          <SubmitButton pendingLabel="Criando…">Criar entrega</SubmitButton>
          <ButtonLink href="/painel/entregas" variant="ghost">
            Cancelar
          </ButtonLink>
        </FormActions>
      </ActionForm>
    </div>
  );
}
