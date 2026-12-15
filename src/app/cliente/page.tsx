import { ArrowRight, CalendarClock, CheckCircle2, ExternalLink, FolderOpen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ReviewStatusBadge } from "@/components/area/review-thread";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { requireClientUser } from "@/lib/auth";
import { formatDate, formatRelativeDay, todayISO } from "@/lib/dates";
import { PROJECT_STAGE_LABELS, REVIEW_KIND_LABELS, SERVICE_INTEREST_LABELS } from "@/lib/domain";
import { getClientHome } from "@/server/client-area";
import { getSiteContentForEdit } from "@/server/site/content";

export const metadata: Metadata = { title: "Início" };
export const instant = false;

const rowLink = "hover:bg-superficie-alta flex min-h-14 items-center gap-3 px-4 py-3 sm:px-5";

/** A Área do Cliente abre no que depende do cliente: pendências e próximas entregas. */
export default async function ClienteHomePage() {
  const user = await requireClientUser();
  const today = todayISO();
  const home = await getClientHome(user, today, (await getSiteContentForEdit("general")).brandName);

  if (home.projects.length === 0) {
    return (
      <EmptyState
        icon={<FolderOpen />}
        title={`Olá, ${user.name.split(" ")[0]}`}
        description="Sua conta ainda não está ligada a nenhum projeto. Assim que a equipe liberar, ele aparece aqui."
      />
    );
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-texto text-2xl leading-tight font-extrabold tracking-tight sm:text-[1.75rem]">Olá, {user.name.split(" ")[0]}</h1>
        <p className="text-texto-suave mt-1.5 text-sm leading-relaxed sm:text-[0.9375rem]">O que está esperando você e o que vem a seguir.</p>
      </header>

      <Card as="section" flush aria-labelledby="pendencias-titulo">
        <div className="px-4 pt-4 sm:px-5 sm:pt-5">
          <CardHeader id="pendencias-titulo" title="Pendências" description="Materiais esperando a sua aprovação." />
        </div>
        {home.pending.length === 0 ? (
          <p className="text-texto-suave flex items-center gap-2 px-4 pb-5 text-sm sm:px-5">
            <CheckCircle2 aria-hidden="true" className="text-sucesso size-4 shrink-0" />
            Nada esperando você agora.
          </p>
        ) : (
          <ul className="divide-borda border-borda divide-y border-t">
            {home.pending.map((review) => (
              <li key={review.id}>
                <Link href={`/cliente/aprovacoes/${review.id}`} className={rowLink}>
                  <span className="min-w-0 flex-1">
                    <span className="text-texto block font-semibold break-words">{review.title}</span>
                    <span className="text-texto-suave block text-[0.8125rem]">
                      {REVIEW_KIND_LABELS[review.kind]} · versão {review.versions[0]?.number ?? 1} · {home.projects.find((project) => project.id === review.projectId)?.title}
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

      <Card as="section" flush aria-labelledby="proximas-titulo">
        <div className="px-4 pt-4 sm:px-5 sm:pt-5">
          <CardHeader id="proximas-titulo" title="Próximas entregas" />
        </div>
        {home.upcoming.length === 0 && home.deliveries.length === 0 ? (
          <p className="text-texto-suave px-4 pb-5 text-sm sm:px-5">Nenhuma entrega com data marcada por enquanto.</p>
        ) : (
          <ul className="divide-borda border-borda divide-y border-t">
            {home.deliveries.map((delivery) => (
              <li key={delivery.path}>
                <a href={delivery.path} target="_blank" rel="noopener noreferrer" className={rowLink}>
                  <span className="text-texto min-w-0 flex-1 font-semibold break-words">{delivery.title}</span>
                  <Badge tone="sucesso">Disponível</Badge>
                  <ExternalLink aria-hidden="true" className="text-texto-suave size-4 shrink-0" />
                  <span className="sr-only">(abre em nova aba)</span>
                </a>
              </li>
            ))}
            {home.upcoming.map((item) => (
              <li key={item.projectId}>
                <Link href={`/cliente/projetos/${item.projectId}`} className={rowLink}>
                  <CalendarClock aria-hidden="true" className="text-detalhe size-5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="text-texto block font-semibold break-words">{item.title}</span>
                    <span className="text-texto-suave block text-[0.8125rem]">
                      Previsão: {formatDate(item.deliveryDeadline)}
                      {formatRelativeDay(item.deliveryDeadline, today) !== formatDate(item.deliveryDeadline) ? ` (${formatRelativeDay(item.deliveryDeadline, today)})` : ""}
                    </span>
                  </span>
                  <ArrowRight aria-hidden="true" className="text-texto-suave size-4 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <section aria-labelledby="projetos-titulo">
        <h2 id="projetos-titulo" className="text-texto mb-3 text-lg font-extrabold tracking-tight">
          Seus projetos
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {home.projects.map((project) => (
            <li key={project.id}>
              <Link href={`/cliente/projetos/${project.id}`} className="card hover:border-detalhe block h-full p-4 sm:p-5">
                <span className="text-texto block font-bold break-words">{project.title}</span>
                <span className="text-texto-suave mt-0.5 block text-[0.8125rem]">{SERVICE_INTEREST_LABELS[project.serviceType]}</span>
                <span className="mt-3 block">
                  <Badge tone={project.stage === "entregue" ? "sucesso" : "roxo"}>{PROJECT_STAGE_LABELS[project.stage]}</Badge>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
