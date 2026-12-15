import { FilePlus2, FolderPlus, Pencil, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { DescriptionList } from "@/components/ui/description-list";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ActionForm, Field, FieldRow, SubmitButton } from "@/components/ui/form";
import { DateInput, Input, Select, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { DateText, Money } from "@/components/ui/text";
import { canEverywhere, requirePermission } from "@/lib/auth";
import { nowLocal, todayISO } from "@/lib/dates";
import { CONTACT_SOURCE_LABELS, INTERACTION_KIND_LABELS, OPPORTUNITY_STAGE_LABELS, PROPOSAL_STATUS_LABELS, SERVICE_INTEREST_LABELS, isOpenOpportunity } from "@/lib/domain";
import { OPPORTUNITY_PENDING_LABELS } from "@/lib/opportunities";
import { seesInternalNotes } from "@/lib/permissions";
import { getOpportunity, listOpportunityHistory, listOpportunityProposals } from "@/server/opportunities";
import { getSetting } from "@/server/settings";
import { INTERACTION_TONES, PROPOSAL_STATUS_TONES } from "../../clientes/ui";
import { addOpportunityInteractionAction, deleteOpportunityAction, updateOpportunityStageAction } from "../actions";
import { StageFields } from "../stage-fields";
import { OPPORTUNITY_STAGE_TONES } from "../ui";

export const metadata: Metadata = { title: "Oportunidade" };
export const instant = false;

const MANUAL_KINDS = Object.fromEntries(Object.entries(INTERACTION_KIND_LABELS).filter(([kind]) => kind !== "status"));

export default async function OpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("clientes", "ver");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const today = todayISO();
  const opportunity = await getOpportunity(id, today, (await getSetting("alerts")).staleDays);
  if (!opportunity) notFound();

  // cada bloco só para quem vê o módulo dele (e nem é consultado para quem não vê)
  const sees = { proposals: canEverywhere(user, "propostas", "ver"), projects: canEverywhere(user, "projetos", "ver") };
  const may = {
    edit: canEverywhere(user, "clientes", "editar"),
    remove: canEverywhere(user, "clientes", "excluir"),
    newProposal: canEverywhere(user, "propostas", "editar"),
    newProject: canEverywhere(user, "projetos", "editar"),
    notes: seesInternalNotes(user),
  };
  const [history, proposals] = await Promise.all([listOpportunityHistory(id), sees.proposals ? listOpportunityProposals(id) : []]);
  const open = isOpenOpportunity(opportunity.stage);
  const accepted = proposals.find((proposal) => proposal.status === "aceita" && !proposal.projectId);
  const suggestProject = may.newProject && !opportunity.projectId && (opportunity.stage === "ganho" || opportunity.stage === "assinatura");
  const projectHref = accepted ? `/painel/projetos/novo?proposta=${accepted.id}` : `/painel/projetos/novo?cliente=${opportunity.clientId}&oportunidade=${opportunity.id}`;

  return (
    <>
      <PageHeader
        title={opportunity.title}
        badge={<StatusBadge value={opportunity.stage} labels={OPPORTUNITY_STAGE_LABELS} tones={OPPORTUNITY_STAGE_TONES} />}
        description={
          <>
            <Link href={`/painel/clientes/${opportunity.clientId}`} className="link">
              {opportunity.clientName}
            </Link>
            {opportunity.ownerName ? ` · Responsável: ${opportunity.ownerName}` : " · Sem responsável"}
            {" · "}Aberta em <DateText value={opportunity.createdAt} format="date" />
          </>
        }
        back={{ href: "/painel/oportunidades", label: "Oportunidades" }}
        actions={
          <>
            {may.newProposal && open ? (
              <ButtonLink href={`/painel/orcamentos/novo?cliente=${opportunity.clientId}&oportunidade=${opportunity.id}`} icon={<FilePlus2 />}>
                Novo orçamento
              </ButtonLink>
            ) : null}
            {suggestProject ? (
              <ButtonLink href={projectHref} variant={open ? "secondary" : "primary"} icon={<FolderPlus />}>
                Criar projeto
              </ButtonLink>
            ) : null}
            {may.edit ? (
              <ButtonLink href={`/painel/oportunidades/${opportunity.id}/editar`} variant="secondary" icon={<Pencil />}>
                Editar
              </ButtonLink>
            ) : null}
            {may.remove ? (
              <ConfirmDialog
                trigger={
                  <Button variant="danger-ghost" icon={<Trash2 />}>
                    Excluir
                  </Button>
                }
                title="Excluir esta oportunidade?"
                description="A negociação sai do funil e dos indicadores. Os orçamentos dela continuam existindo (sem oportunidade) e o histórico de contatos fica na ficha do cliente."
                confirmLabel="Excluir oportunidade"
                action={deleteOpportunityAction}
                hidden={{ id: opportunity.id }}
              />
            ) : null}
          </>
        }
      />

      {opportunity.pendings.length > 0 ? (
        <Alert tone="alerta" className="mb-4">
          Falta nesta negociação: {opportunity.pendings.map((pending) => OPPORTUNITY_PENDING_LABELS[pending].toLowerCase()).join(", ")}.
        </Alert>
      ) : null}
      {suggestProject ? (
        <Alert tone="info" className="mb-4">
          {opportunity.stage === "ganho" ? "Negociação ganha e ainda sem projeto." : "Proposta aceita."} Crie o projeto para começar a produção — a etapa operacional passa a ser acompanhada nele.
        </Alert>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr] lg:items-start">
        <div className="space-y-4">
          <Card as="section" aria-labelledby="resumo-titulo">
            <CardHeader id="resumo-titulo" title="Resumo" />
            <DescriptionList
              hideEmpty
              items={[
                { label: "Valor estimado", value: opportunity.valueCents > 0 ? <Money cents={opportunity.valueCents} /> : "Não informado" },
                { label: "Serviço", value: SERVICE_INTEREST_LABELS[opportunity.serviceInterest] },
                { label: "Por onde chegou", value: CONTACT_SOURCE_LABELS[opportunity.source] },
                {
                  label: "Próxima ação",
                  value:
                    opportunity.nextAction || opportunity.nextActionDate ? (
                      <>
                        {opportunity.nextAction || "Sem descrição"}
                        {opportunity.nextActionDate ? (
                          <>
                            {" · "}
                            <DateText value={opportunity.nextActionDate} format="relative" className="font-semibold" />
                          </>
                        ) : null}
                      </>
                    ) : open ? (
                      "Nenhuma definida"
                    ) : null,
                },
                { label: "Último contato", value: opportunity.lastContactAt ? <DateText value={opportunity.lastContactAt} format="datetime" /> : open ? "Nenhum registrado" : null },
                { label: "Encerrada em", value: opportunity.closedAt ? <DateText value={opportunity.closedAt} /> : null },
                { label: "Motivo da perda", value: opportunity.lostReason || null, wide: true },
                {
                  label: "Projeto",
                  value:
                    sees.projects && opportunity.projectId ? (
                      <Link href={`/painel/projetos/${opportunity.projectId}`} className="link">
                        {opportunity.projectTitle ?? "Abrir projeto"}
                      </Link>
                    ) : null,
                },
                { label: "Observações internas", value: may.notes && opportunity.notes.trim() ? <span className="whitespace-pre-line">{opportunity.notes}</span> : null, wide: true },
              ]}
            />
          </Card>

          {sees.proposals ? (
            <Card as="section" aria-labelledby="orcamentos-titulo">
              <CardHeader id="orcamentos-titulo" title="Orçamentos desta negociação" description="Rascunho não conta como proposta enviada: a etapa só anda quando o orçamento é marcado como enviado." />
              {proposals.length === 0 ? (
                <p className="text-texto-suave text-sm">Nenhum orçamento ainda.</p>
              ) : (
                <ul className="divide-borda divide-y">
                  {proposals.map((proposal) => (
                    <li key={proposal.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0">
                      <Link href={`/painel/orcamentos/${proposal.id}`} className="link min-w-0 break-words">
                        {proposal.number}
                        {proposal.version > 1 ? ` v${proposal.version}` : ""} — {proposal.title}
                      </Link>
                      <span className="flex items-center gap-2">
                        {proposal.status === "enviada" && proposal.validUntil ? (
                          <span className="text-texto-suave text-[0.8125rem]">
                            válido até <DateText value={proposal.validUntil} />
                          </span>
                        ) : null}
                        <StatusBadge value={proposal.status} labels={PROPOSAL_STATUS_LABELS} tones={PROPOSAL_STATUS_TONES} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          <Card as="section" aria-labelledby="linha-titulo">
            <CardHeader id="linha-titulo" title="Histórico da negociação" description="Também aparece na ficha do cliente." />
            {history.length === 0 ? (
              <EmptyState variant="plain" title="Nenhum registro" />
            ) : (
              <ol className="border-borda relative ml-2 space-y-5 border-l-2 pl-5">
                {history.map((item) => (
                  <li key={item.id} className="relative">
                    <span aria-hidden="true" className="bg-detalhe ring-superficie absolute top-1.5 -left-[1.8rem] size-2.5 rounded-full ring-4" />
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Badge tone={INTERACTION_TONES[item.kind]}>{INTERACTION_KIND_LABELS[item.kind]}</Badge>
                      <span className="text-texto-suave text-[0.8125rem]">
                        <DateText value={item.occurredAt} format="datetime" />
                        {item.userName ? ` · ${item.userName}` : ""}
                      </span>
                    </div>
                    <p className="text-texto mt-1.5 text-[0.9375rem] leading-relaxed break-words whitespace-pre-line">{item.content}</p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        {may.edit ? (
          <div className="space-y-4">
            <Card as="section" aria-labelledby="etapa-titulo">
              <CardHeader id="etapa-titulo" title="Etapa" description="Cada mudança entra no histórico." />
              <ActionForm action={updateOpportunityStageAction} hidden={{ id: opportunity.id }} className="space-y-4">
                <StageFields defaultStage={opportunity.stage} defaultLostReason={opportunity.lostReason} />
                <SubmitButton variant="secondary" pendingLabel="Salvando…">
                  Salvar etapa
                </SubmitButton>
              </ActionForm>
            </Card>

            <Card as="section" aria-labelledby="contato-titulo">
              <CardHeader id="contato-titulo" title="Registrar contato" description="Anote a conversa e já deixe a próxima ação combinada." />
              <ActionForm action={addOpportunityInteractionAction} hidden={{ id: opportunity.id }} resetOnSuccess className="space-y-4">
                <FieldRow>
                  <Field name="kind" label="Tipo" required>
                    <Select options={MANUAL_KINDS} defaultValue="nota" />
                  </Field>
                  <Field name="occurredAt" label="Quando" required>
                    <Input type="datetime-local" defaultValue={nowLocal()} />
                  </Field>
                </FieldRow>
                <Field name="content" label="O que aconteceu" required>
                  <Textarea rows={3} maxLength={4000} placeholder="Ex.: Pediu para rever o prazo; retorno na sexta." />
                </Field>
                <FieldRow>
                  <Field name="nextAction" label="Próxima ação" hint="Em branco, mantém a atual." optional>
                    <Input autoComplete="off" maxLength={300} />
                  </Field>
                  <Field name="nextActionDate" label="Data" optional>
                    <DateInput />
                  </Field>
                </FieldRow>
                <SubmitButton pendingLabel="Registrando…">Registrar contato</SubmitButton>
              </ActionForm>
            </Card>
          </div>
        ) : null}
      </div>
    </>
  );
}
