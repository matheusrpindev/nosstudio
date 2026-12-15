import { Gift, Plus, SearchX } from "lucide-react";
import type { Metadata } from "next";
import { StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { DataList, type DataListColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterBar } from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { paramId, paramOneOf, paramText, parsePage, type PageSearchParams } from "@/components/ui/search-params";
import { DateText } from "@/components/ui/text";
import { requirePermission } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { effectiveDeliveryStatus } from "@/lib/deliveries";
import { DELIVERY_STATUS_LABELS, DELIVERY_STATUSES, DELIVERY_TEMPLATE_LABELS } from "@/lib/domain";
import { canEverywhere } from "@/lib/permissions";
import { listDeliveries, type DeliveryListItem } from "@/server/deliveries/admin";
import { getClientOptions } from "@/server/options";
import { DELIVERY_STATUS_TONES } from "./ui";

export const metadata: Metadata = { title: "Entregas" };
export const instant = false;

export default async function DeliveriesPage({ searchParams }: { searchParams: PageSearchParams }) {
  const user = await requirePermission("projetos", "ver");
  const canEdit = canEverywhere(user, "projetos", "editar");
  const params = await searchParams;
  const today = todayISO();
  const clientOptions = await getClientOptions();
  const clientId = paramId(params.cliente);
  const filters = {
    status: paramOneOf(DELIVERY_STATUSES, params.status),
    clientId: clientOptions.some((o) => o.value === clientId) ? clientId : undefined,
    q: paramText(params.q),
    page: parsePage(params.pagina),
  };
  const { rows, total, page, pageSize } = await listDeliveries(filters, today);
  const filtered = Boolean(filters.status || filters.clientId || filters.q);

  const columns: DataListColumn<DeliveryListItem>[] = [
    {
      key: "nome",
      header: "Entrega",
      primary: true,
      cell: (d) => (
        <>
          <span className="block break-words">{d.name}</span>
          <span className="text-texto-suave block text-[0.8125rem] font-normal">{DELIVERY_TEMPLATE_LABELS[d.template]}</span>
        </>
      ),
    },
    { key: "cliente", header: "Cliente", cell: (d) => d.clientName ?? <span className="text-texto-suave">—</span> },
    { key: "status", header: "Status", cell: (d) => <StatusBadge value={effectiveDeliveryStatus(d, today)} labels={DELIVERY_STATUS_LABELS} tones={DELIVERY_STATUS_TONES} /> },
    { key: "visitas", header: "Visualizações", hideOnMobile: true, align: "right", cell: (d) => <span className="tabular-nums">{d.viewCount}</span> },
    { key: "validade", header: "Válida até", hideOnMobile: true, align: "right", cell: (d) => (d.expiresAt ? <DateText value={d.expiresAt} /> : <span className="text-texto-suave">Sem validade</span>) },
  ];

  return (
    <>
      <PageHeader
        title="Entregas"
        description="A página de apresentação de cada trabalho para o cliente, aberta por link: capa, materiais, orientações e agradecimento. O link só abre enquanto a entrega estiver publicada e dentro da validade."
        actions={
          canEdit ? (
            <ButtonLink href="/painel/entregas/novo" icon={<Plus />}>
              Nova entrega
            </ButtonLink>
          ) : null
        }
      />

      <FilterBar
        search={{ placeholder: "Buscar por nome ou cliente", label: "Buscar entregas" }}
        filters={[
          { name: "status", label: "Status", options: DELIVERY_STATUS_LABELS, allLabel: "Todos os status" },
          { name: "cliente", label: "Cliente", options: clientOptions.map((o) => ({ value: String(o.value), label: o.label })), allLabel: "Todos os clientes" },
        ]}
      />

      <DataList
        caption="Entregas"
        columns={columns}
        rows={rows}
        rowKey={(d) => d.id}
        href={(d) => `/painel/entregas/${d.id}`}
        empty={
          filtered ? (
            <EmptyState variant="plain" icon={<SearchX />} title="Nenhuma entrega com esses filtros" description="Tente outro termo ou limpe os filtros." action={<ButtonLink href="/painel/entregas" variant="secondary">Limpar filtros</ButtonLink>} />
          ) : (
            <EmptyState
              variant="plain"
              icon={<Gift />}
              title="Nenhuma entrega por enquanto"
              description="Crie a primeira a partir de um modelo (vídeo, fotografia, casamento, evento…). Ela nasce em rascunho e só abre para o cliente depois de publicada."
              action={canEdit ? <ButtonLink href="/painel/entregas/novo" icon={<Plus />}>Nova entrega</ButtonLink> : undefined}
            />
          )
        }
      />
      <Pagination page={page} pageSize={pageSize} total={total} noun={total === 1 ? "entrega" : "entregas"} />
    </>
  );
}
