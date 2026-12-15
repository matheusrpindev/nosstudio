import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { seesInternalNotes } from "@/lib/permissions";
import { getOpportunity } from "@/server/opportunities";
import { getUserOptions } from "@/server/options";
import { getSetting } from "@/server/settings";
import { updateOpportunityAction } from "../../actions";
import { OpportunityForm } from "../../opportunity-form";

export const metadata: Metadata = { title: "Editar oportunidade" };
export const instant = false;

export default async function EditOpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("clientes", "editar");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const [opportunity, owners] = await Promise.all([getOpportunity(id, todayISO(), (await getSetting("alerts")).staleDays), getUserOptions()]);
  if (!opportunity) notFound();

  return (
    <div className="max-w-3xl">
      <PageHeader title="Editar oportunidade" description={opportunity.title} back={{ href: `/painel/oportunidades/${id}`, label: "Oportunidade" }} />
      <OpportunityForm action={updateOpportunityAction} opportunity={opportunity} clients={[]} owners={owners} cancelHref={`/painel/oportunidades/${id}`} submitLabel="Salvar alterações" showNotes={seesInternalNotes(user)} />
    </div>
  );
}
