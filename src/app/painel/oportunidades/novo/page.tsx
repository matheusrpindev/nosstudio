import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { paramId, type PageSearchParams } from "@/components/ui/search-params";
import { requirePermission } from "@/lib/auth";
import { seesInternalNotes } from "@/lib/permissions";
import { getClientOptions, getUserOptions } from "@/server/options";
import { createOpportunityAction } from "../actions";
import { OpportunityForm } from "../opportunity-form";

export const metadata: Metadata = { title: "Nova oportunidade" };
export const instant = false;

export default async function NewOpportunityPage({ searchParams }: { searchParams: PageSearchParams }) {
  const user = await requirePermission("clientes", "editar");
  const params = await searchParams;
  const [clients, owners] = await Promise.all([getClientOptions(), getUserOptions()]);
  const clientId = paramId(params.cliente);
  const back = clientId && clients.some((option) => option.value === clientId) ? `/painel/clientes/${clientId}` : "/painel/oportunidades";

  return (
    <div className="max-w-3xl">
      <PageHeader title="Nova oportunidade" description="Uma negociação com um cliente. O mesmo cliente pode ter várias ao mesmo tempo, cada uma com responsável e próxima ação." back={{ href: back, label: "Voltar" }} />
      <OpportunityForm
        action={createOpportunityAction}
        clients={clients}
        owners={owners}
        defaults={{ clientId: clients.some((option) => option.value === clientId) ? clientId : undefined, ownerId: user.id }}
        cancelHref={back}
        submitLabel="Criar oportunidade"
        showNotes={seesInternalNotes(user)}
      />
    </div>
  );
}
