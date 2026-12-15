import { ArrowRight, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReviewStatusBadge } from "@/components/area/review-thread";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { DescriptionList } from "@/components/ui/description-list";
import { PageHeader } from "@/components/ui/page-header";
import { formatDate, todayISO } from "@/lib/dates";
import { CONTRACT_STATUS_LABELS, PROJECT_STAGE_LABELS, REVIEW_KIND_LABELS, SERVICE_INTEREST_LABELS } from "@/lib/domain";
import { formatBRL } from "@/lib/format";
import { requireProjectAccess } from "@/server/access";
import { getClientProjectDetail } from "@/server/client-area";
import { getSiteContentForEdit } from "@/server/site/content";

export const metadata: Metadata = { title: "Projeto" };
export const instant = false;

const rowLink = "hover:bg-superficie-alta flex min-h-14 items-center gap-3 px-4 py-3 sm:px-5";

export default async function ClienteProjectPage({ params }: { params: Promise<{ id: string }> }) {
  // projeto alheio, inexistente ou id inválido: a mesma resposta (404)
  const id = Number((await params).id);
  const user = await requireProjectAccess("cliente", id);
  const today = todayISO();
  const detail = await getClientProjectDetail(user, id, today, (await getSiteContentForEdit("general")).brandName);
  if (!detail) notFound();
  const { project, share } = detail;

  return (
    <>
      <PageHeader
        title={project.title}
        description={SERVICE_INTEREST_LABELS[project.serviceType]}
        back={{ href: "/cliente", label: "Início" }}
        badge={<Badge tone={project.stage === "entregue" ? "sucesso" : "roxo"}>{PROJECT_STAGE_LABELS[project.stage]}</Badge>}
      />
      <div className="space-y-6">
        {share.schedule ? (
          <Card as="section" aria-labelledby="cronograma-titulo">
            <CardHeader id="cronograma-titulo" title="Cronograma" />
            <DescriptionList
              hideEmpty
              items={[
                { label: "Local", value: project.location },
                { label: "Data do evento ou gravação", value: project.eventDate ? formatDate(project.eventDate) : "" },
                { label: "Previsão de entrega", value: project.deliveryDeadline ? formatDate(project.deliveryDeadline) : "" },
                { label: "Entregue em", value: project.deliveredAt ? formatDate(project.deliveredAt) : "" },
              ]}
            />
          </Card>
        ) : null}

        <Card as="section" flush aria-labelledby="aprovacoes-titulo">
          <div className="px-4 pt-4 sm:px-5 sm:pt-5">
            <CardHeader id="aprovacoes-titulo" title="Aprovações" description="Materiais enviados para você conferir, comentar e aprovar." />
          </div>
          {detail.reviews.length === 0 ? (
            <p className="text-texto-suave px-4 pb-5 text-sm sm:px-5">Nenhum material enviado para aprovação ainda.</p>
          ) : (
            <ul className="divide-borda border-borda divide-y border-t">
              {detail.reviews.map((review) => (
                <li key={review.id}>
                  <Link href={`/cliente/aprovacoes/${review.id}`} className={rowLink}>
                    <span className="min-w-0 flex-1">
                      <span className="text-texto block font-semibold break-words">{review.title}</span>
                      <span className="text-texto-suave block text-[0.8125rem]">
                        {REVIEW_KIND_LABELS[review.kind]} · versão {review.versions[0]?.number ?? 1}
                      </span>
                      <span className="mt-1.5 block">
                        <ReviewStatusBadge status={review.status} />
                      </span>
                    </span>
                    <ArrowRight aria-hidden="true" className="text-texto-suave size-4 shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {detail.deliveries.length > 0 || detail.files.length > 0 ? (
          <Card as="section" flush aria-labelledby="arquivos-titulo">
            <div className="px-4 pt-4 sm:px-5 sm:pt-5">
              <CardHeader id="arquivos-titulo" title="Entregas e arquivos" />
            </div>
            <ul className="divide-borda border-borda divide-y border-t">
              {[...detail.deliveries.map((delivery) => ({ label: delivery.title, url: delivery.path })), ...detail.files].map((file) => (
                <li key={file.url}>
                  <a href={file.url} target="_blank" rel="noopener noreferrer" className={rowLink}>
                    <span className="text-texto min-w-0 flex-1 font-semibold break-words">{file.label}</span>
                    <ExternalLink aria-hidden="true" className="text-texto-suave size-4 shrink-0" />
                    <span className="sr-only">(abre em nova aba)</span>
                  </a>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {share.contracts && detail.contracts.length > 0 ? (
          <Card as="section" aria-labelledby="contratos-titulo">
            <CardHeader id="contratos-titulo" title="Contratos" />
            <ul className="divide-borda divide-y">
              {detail.contracts.map((contract, index) => (
                <li key={index} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span className="text-texto font-semibold break-words">{contract.title}</span>
                  <span className="flex items-center gap-2">
                    {contract.signedAt ? <span className="text-texto-suave text-[0.8125rem]">em {formatDate(contract.signedAt)}</span> : null}
                    <Badge tone={contract.status === "assinado" ? "sucesso" : "alerta"}>{CONTRACT_STATUS_LABELS[contract.status]}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {share.billing && detail.charges.length > 0 ? (
          <Card as="section" aria-labelledby="cobrancas-titulo">
            <CardHeader id="cobrancas-titulo" title="Cobranças" />
            <ul className="divide-borda divide-y">
              {detail.charges.map((charge, index) => (
                <li key={index} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span className="min-w-0">
                    <span className="text-texto block font-semibold break-words">{charge.description}</span>
                    {charge.dueDate ? <span className="text-texto-suave block text-[0.8125rem]">Vencimento: {formatDate(charge.dueDate)}</span> : null}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-texto font-bold tabular-nums">{formatBRL(charge.amountCents)}</span>
                    <Badge tone={charge.paid ? "sucesso" : charge.dueDate && charge.dueDate < today ? "perigo" : "alerta"}>{charge.paid ? "Pago" : charge.dueDate && charge.dueDate < today ? "Vencido" : "Em aberto"}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </>
  );
}
