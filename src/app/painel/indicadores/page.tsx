import type { Metadata } from "next";
import { Card, CardHeader, StatCard } from "@/components/ui/card";
import { FilterBar } from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { paramId, paramOneOf, type PageSearchParams } from "@/components/ui/search-params";
import { Money } from "@/components/ui/text";
import { canEverywhere, requirePermission } from "@/lib/auth";
import { formatDate, formatMonth, todayISO } from "@/lib/dates";
import { CONTACT_SOURCE_LABELS, CONTACT_SOURCES, SERVICE_INTEREST_LABELS, SERVICE_INTERESTS } from "@/lib/domain";
import { formatBRL } from "@/lib/format";
import { PERIOD_PRESET_LABELS, PERIOD_PRESETS, resolvePeriod } from "@/lib/indicators";
import { formatRatio } from "@/lib/project-result";
import { getIndicators } from "@/server/indicators";
import { getUserOptions } from "@/server/options";
import { getSetting } from "@/server/settings";

export const metadata: Metadata = { title: "Indicadores" };
export const instant = false;

export default async function IndicatorsPage({ searchParams }: { searchParams: PageSearchParams }) {
  const user = await requirePermission("clientes", "ver");
  const params = await searchParams;
  const today = todayISO();
  const preset = paramOneOf(PERIOD_PRESETS, params.periodo) ?? "ano";
  const period = resolvePeriod(preset, today);
  const filters = { source: paramOneOf(CONTACT_SOURCES, params.origem), service: paramOneOf(SERVICE_INTERESTS, params.servico), owner: paramId(params.responsavel) };
  // faturamento é do Financeiro: quem não vê o módulo não tem os números consultados
  const seesFinance = canEverywhere(user, "financeiro", "ver");
  const [owners, alerts] = await Promise.all([getUserOptions(), getSetting("alerts")]);
  const data = await getIndicators(period, filters, today, alerts.staleDays, { finance: seesFinance });
  const o = data.opportunities;
  const filtered = Boolean(filters.source || filters.service || filters.owner);
  const closed = o.won + o.lost;
  const query = new URLSearchParams();
  if (filters.owner) query.set("responsavel", String(filters.owner));
  if (filters.service) query.set("servico", filters.service);
  if (filters.source) query.set("origem", filters.source);
  const link = (extra: Record<string, string>) => {
    const q = new URLSearchParams(query);
    for (const [key, value] of Object.entries(extra)) q.set(key, value);
    const text = q.toString();
    return `/painel/oportunidades${text ? `?${text}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Indicadores"
        description={`Resumo comercial de ${preset === "tudo" ? "todo o período" : `${formatDate(period.from)} a ${formatDate(period.to)}`}. Clientes ativos, valor em aberto e pendências mostram a situação de hoje.`}
      />
      <FilterBar
        search={false}
        filters={[
          { name: "periodo", label: "Período", options: PERIOD_PRESET_LABELS, allLabel: "Este ano" },
          { name: "origem", label: "Origem", options: CONTACT_SOURCE_LABELS, allLabel: "Todas as origens" },
          { name: "servico", label: "Serviço", options: SERVICE_INTEREST_LABELS, allLabel: "Todos os serviços" },
          { name: "responsavel", label: "Responsável", options: owners, allLabel: "Todos os responsáveis" },
        ]}
      />

      <h2 className="text-texto mt-2 mb-3 text-base font-bold">Clientes</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Clientes ativos" value={String(data.clients.active)} caption="com projeto em andamento hoje" />
        <StatCard label="Clientes novos" value={String(data.clients.fresh)} caption="cadastrados no período" />
        <StatCard label="Clientes recorrentes" value={String(data.clients.recurring)} caption="mais de uma negociação ganha, ao menos uma no período" />
      </div>

      <h2 className="text-texto mt-6 mb-3 text-base font-bold">Negociações</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Valor em aberto" size="md" value={formatBRL(o.openValueCents)} caption={`${o.openCount} ${o.openCount === 1 ? "negociação em aberto" : "negociações em aberto"} hoje`} href={link({ vista: "funil" })} />
        <StatCard label="Ticket médio" size="md" value={o.averageTicketCents === null ? "—" : formatBRL(o.averageTicketCents)} caption={o.won === 0 ? "nenhuma negociação ganha no período" : `${o.won} ${o.won === 1 ? "ganho" : "ganhos"} · ${formatBRL(o.wonValueCents)} no total`} />
        <StatCard
          label="Conversão"
          value={formatRatio(o.conversion)}
          caption={closed === 0 ? "nenhuma negociação encerrada no período" : `${o.won} ${o.won === 1 ? "ganho" : "ganhos"} em ${closed} ${closed === 1 ? "encerrada" : "encerradas"} (ganhos ÷ ganhos + perdas)`}
        />
        <StatCard label="Pendências" value={String(o.pendingCount)} caption="em aberto sem responsável, sem próxima ação, atrasadas ou sem retorno" href={o.pendingCount > 0 ? link({}) : undefined} tone={o.pendingCount > 0 ? "destaque" : "padrao"} />
      </div>
      <p className="text-texto-suave mt-2 text-sm">
        {o.opened} {o.opened === 1 ? "negociação aberta" : "negociações abertas"} no período · {o.lost} {o.lost === 1 ? "perdida" : "perdidas"}.
      </p>

      {data.billing ? (
        <Card as="section" aria-labelledby="faturamento-titulo" className="mt-6">
          <CardHeader
            id="faturamento-titulo"
            title={`Faturamento de ${data.billing.year}`}
            description={`Receitas lançadas no Financeiro: recebido pelo mês do recebimento, a receber pelo mês do vencimento.${filtered ? " Os filtros de origem, serviço e responsável não se aplicam ao faturamento." : ""}`}
          />
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <StatCard label="Recebido no ano" size="md" value={formatBRL(data.billing.receivedCents)} />
            <StatCard label="A receber no ano" size="md" value={formatBRL(data.billing.toReceiveCents)} />
            <StatCard label="Total do ano" size="md" value={formatBRL(data.billing.receivedCents + data.billing.toReceiveCents)} caption="recebido + a receber" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[20rem] text-sm">
              <thead>
                <tr className="text-texto-suave border-borda border-b text-left text-[0.8125rem]">
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Mês
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold">
                    Recebido
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold">
                    A receber
                  </th>
                </tr>
              </thead>
              <tbody className="divide-borda divide-y">
                {data.billing.months.map((month) => (
                  <tr key={month.month}>
                    <th scope="row" className="text-texto py-2 pr-3 text-left font-normal first-letter:uppercase">
                      {formatMonth(`${month.month}-01`).replace(/ de \d{4}$/, "")}
                    </th>
                    <td className="py-2 pr-3 text-right">{month.receivedCents > 0 ? <Money cents={month.receivedCents} /> : <span className="text-texto-suave">—</span>}</td>
                    <td className="py-2 text-right">{month.toReceiveCents > 0 ? <Money cents={month.toReceiveCents} /> : <span className="text-texto-suave">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </>
  );
}
