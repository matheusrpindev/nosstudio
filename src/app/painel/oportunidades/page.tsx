import { Handshake, Plus, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Board, type BoardColumn } from "@/components/ui/board";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { DataList, type DataListColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterBar } from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { parsePage, type PageSearchParams } from "@/components/ui/search-params";
import { DateText, Money } from "@/components/ui/text";
import { canEverywhere, requirePermission } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { todayISO } from "@/lib/dates";
import { CONTACT_SOURCE_LABELS, OPPORTUNITY_OPEN_STAGES, OPPORTUNITY_STAGE_LABELS, SERVICE_INTEREST_LABELS } from "@/lib/domain";
import { OPPORTUNITY_PENDING_LABELS } from "@/lib/opportunities";
import { BOARD_LIMIT, OPPORTUNITY_SITUATION_LABELS, listOpportunities, listOpportunitiesForBoard, opportunityTotals, type OpportunityListItem } from "@/server/opportunities";
import { getUserOptions } from "@/server/options";
import { getSetting } from "@/server/settings";
import { moveOpportunityAction } from "./actions";
import { isFunnelView, opportunityFiltersFromParams, opportunityFiltersToQuery } from "./filters";
import { OPPORTUNITY_STAGE_TONES } from "./ui";

export const metadata: Metadata = { title: "Oportunidades" };
export const instant = false;

/** Selos do que falta na negociação (sem responsável, sem próxima ação, atrasada, sem retorno). */
function Pendings({ item }: { item: Pick<OpportunityListItem, "pendings"> }) {
  if (item.pendings.length === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {item.pendings.map((pending) => (
        <Badge key={pending} tone={pending === "acao_atrasada" ? "perigo" : "alerta"}>
          {OPPORTUNITY_PENDING_LABELS[pending]}
        </Badge>
      ))}
    </span>
  );
}

const columns: DataListColumn<OpportunityListItem>[] = [
  {
    key: "negociacao",
    header: "Negociação",
    primary: true,
    cell: (item) => (
      <>
        <span className="block break-words">{item.title}</span>
        <span className="text-texto-suave block text-[0.8125rem] font-normal break-words">{item.clientName}</span>
        <Pendings item={item} />
      </>
    ),
  },
  { key: "etapa", header: "Etapa", hideLabelOnMobile: true, cell: (item) => <StatusBadge value={item.stage} labels={OPPORTUNITY_STAGE_LABELS} tones={OPPORTUNITY_STAGE_TONES} /> },
  { key: "valor", header: "Valor", align: "right", cell: (item) => (item.valueCents > 0 ? <Money cents={item.valueCents} /> : <span className="text-texto-suave">—</span>) },
  { key: "responsavel", header: "Responsável", hideOnMobile: true, cell: (item) => item.ownerName ?? <span className="text-texto-suave">—</span> },
  {
    key: "proxima",
    header: "Próxima ação",
    cell: (item) =>
      item.nextAction || item.nextActionDate ? (
        <>
          <span className="block break-words">{item.nextAction || "Sem descrição"}</span>
          {item.nextActionDate ? <DateText value={item.nextActionDate} format="relative" className="text-texto-suave text-[0.8125rem]" /> : null}
        </>
      ) : (
        <span className="text-texto-suave">—</span>
      ),
  },
  { key: "servico", header: "Serviço", hideOnMobile: true, cell: (item) => SERVICE_INTEREST_LABELS[item.serviceInterest] },
];

export default async function OpportunitiesPage({ searchParams }: { searchParams: PageSearchParams }) {
  const user = await requirePermission("clientes", "ver");
  const params = await searchParams;
  const funnel = isFunnelView(params.vista);
  const filters = opportunityFiltersFromParams(params);
  const today = todayISO();
  const [owners, alerts, totals] = await Promise.all([getUserOptions(), getSetting("alerts"), opportunityTotals()]);
  const filtered = Boolean(filters.stage || filters.owner || filters.service || filters.source || filters.situation || filters.client || filters.q);
  const query = opportunityFiltersToQuery(filters);
  const canEdit = canEverywhere(user, "clientes", "editar");
  const newHref = `/painel/oportunidades/novo${filters.client ? `?cliente=${filters.client}` : ""}`;

  const toggle = (
    <div role="group" aria-label="Modo de visualização" className="mb-4 inline-flex gap-1 rounded-campo bg-superficie p-1 shadow-sm ring-1 ring-borda">
      {[
        { label: "Lista", href: `/painel/oportunidades${query}`, active: !funnel },
        { label: "Funil", href: `/painel/oportunidades${opportunityFiltersToQuery({ ...filters, stage: undefined }, { vista: "funil" })}`, active: funnel },
      ].map((item) => (
        <Link key={item.label} href={item.href} aria-current={item.active ? "page" : undefined} className={cn(buttonClasses({ variant: item.active ? "primary" : "ghost" }), "min-w-24")}>
          {item.label}
        </Link>
      ))}
    </div>
  );

  const header = (
    <PageHeader
      title="Oportunidades"
      description={
        <>
          Cada negociação com responsável, próxima ação e desfecho. {totals.open === 0 ? "Nenhuma em aberto." : `${totals.open} em aberto`}
          {totals.openValueCents > 0 ? (
            <>
              {" · "}
              <Money cents={totals.openValueCents} /> em negociação.
            </>
          ) : totals.open > 0 ? (
            "."
          ) : null}
        </>
      }
      actions={
        canEdit ? (
          <ButtonLink href={newHref} icon={<Plus />}>
            Nova oportunidade
          </ButtonLink>
        ) : null
      }
    />
  );

  const filterBar = (
    <FilterBar
      preserve={["vista", "cliente"]}
      search={{ placeholder: "Negociação ou cliente", label: "Buscar oportunidades" }}
      filters={[
        ...(funnel ? [] : [{ name: "etapa", label: "Etapa", options: OPPORTUNITY_STAGE_LABELS, allLabel: "Todas as etapas" }]),
        { name: "situacao", label: "Pendência e prazo", options: OPPORTUNITY_SITUATION_LABELS, allLabel: "Qualquer situação" },
        { name: "responsavel", label: "Responsável", options: owners, allLabel: "Todos os responsáveis" },
        { name: "servico", label: "Serviço", options: SERVICE_INTEREST_LABELS, allLabel: "Todos os serviços" },
        { name: "origem", label: "Origem", options: CONTACT_SOURCE_LABELS, allLabel: "Todas as origens" },
      ]}
    />
  );
  const emptyAction = canEdit ? (
    <ButtonLink href={newHref} icon={<Plus />}>
      Nova oportunidade
    </ButtonLink>
  ) : undefined;

  if (funnel) {
    const { rows, truncated } = await listOpportunitiesForBoard(filters, today, alerts.staleDays);
    const boardColumns: BoardColumn[] = [
      ...OPPORTUNITY_OPEN_STAGES.map((stage) => ({ id: stage, title: OPPORTUNITY_STAGE_LABELS[stage], tone: OPPORTUNITY_STAGE_TONES[stage] })),
      { id: "ganho", title: OPPORTUNITY_STAGE_LABELS.ganho, tone: "sucesso" },
      { id: "perdido", title: OPPORTUNITY_STAGE_LABELS.perdido, tone: "perigo" },
    ];
    return (
      <>
        {header}
        {toggle}
        {filterBar}
        {truncated ? <Alert tone="alerta" className="mb-4">Mostrando as {BOARD_LIMIT} oportunidades mais próximas. Use a busca ou os filtros para ver as demais.</Alert> : null}
        {rows.length === 0 && !filtered ? (
          <EmptyState icon={<Handshake />} title="Nenhuma oportunidade no funil" description="Abra uma oportunidade para um cliente — ou converta um lead, que já nasce com a dele." action={emptyAction} />
        ) : (
          <>
            <p className="text-texto-suave mb-3 text-sm">
              Arraste o cartão para outra etapa — ou use &ldquo;Mover para…&rdquo; no celular. Ganhas e perdidas ficam aqui por 30 dias; para marcar como perdida, abra a oportunidade e informe o motivo.
            </p>
            <Board
              label="Funil de oportunidades"
              columns={boardColumns}
              emptyLabel="Nenhuma oportunidade nesta etapa."
              onMove={moveOpportunityAction}
              cards={rows.map((item) => ({ id: item.id, columnId: item.stage, label: `${item.title} — ${item.clientName}`, content: <FunnelCard item={item} /> }))}
            />
          </>
        )}
      </>
    );
  }

  const { rows, total, page, pageSize } = await listOpportunities({ ...filters, page: parsePage(params.pagina) }, today, alerts.staleDays);
  return (
    <>
      {header}
      {toggle}
      {filterBar}
      <DataList
        caption="Oportunidades"
        columns={columns}
        rows={rows}
        rowKey={(item) => item.id}
        href={(item) => `/painel/oportunidades/${item.id}`}
        highlight={(item) => item.pendings.length > 0}
        highlightLabel="Com pendência"
        empty={
          filtered ? (
            <EmptyState variant="plain" icon={<SearchX />} title="Nenhuma oportunidade com esses filtros" description="Tente outro termo ou limpe os filtros." action={<ButtonLink href="/painel/oportunidades" variant="secondary">Limpar filtros</ButtonLink>} />
          ) : (
            <EmptyState variant="plain" icon={<Handshake />} title="Nenhuma oportunidade ainda" description="Abra uma oportunidade para um cliente — ou converta um lead, que já nasce com a dele." action={emptyAction} />
          )
        }
      />
      <Pagination page={page} pageSize={pageSize} total={total} noun={total === 1 ? "oportunidade" : "oportunidades"} />
    </>
  );
}

function FunnelCard({ item }: { item: OpportunityListItem }) {
  return (
    <div className="min-w-0 space-y-1">
      <Link href={`/painel/oportunidades/${item.id}`} className="text-texto hover:text-detalhe block text-[0.9375rem] leading-snug font-bold break-words">
        {item.title}
      </Link>
      <p className="text-texto-suave text-[0.8125rem] break-words">{item.clientName}</p>
      {item.valueCents > 0 ? (
        <p className="text-texto text-[0.8125rem] font-semibold">
          <Money cents={item.valueCents} />
        </p>
      ) : null}
      {item.nextAction || item.nextActionDate ? (
        <p className="text-texto text-[0.8125rem] break-words">
          {item.nextAction}
          {item.nextActionDate ? (
            <>
              {item.nextAction ? " · " : ""}
              <DateText value={item.nextActionDate} format="relative" className="font-semibold" />
            </>
          ) : null}
        </p>
      ) : null}
      {item.ownerName ? <p className="text-texto-suave text-xs">{item.ownerName}</p> : null}
      <Pendings item={item} />
    </div>
  );
}
