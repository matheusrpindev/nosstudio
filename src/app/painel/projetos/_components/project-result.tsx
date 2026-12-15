import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/card";
import { Money } from "@/components/ui/text";
import { formatHours, formatRatio } from "@/lib/project-result";
import type { ProjectResultView } from "@/server/projects/result";

/**
 * "Resultado real" do projeto: previsto no orçamento × realizado. DADO INTERNO — a página só monta este cartão
 * para quem passa em `canSeeProjectResult` (e nem consulta os números para os demais).
 */
export function ProjectResultCard({ view }: { view: ProjectResultView }) {
  const { real, planned } = view;
  const rows: { label: string; hint?: string; planned: number | null; real: number; negative?: boolean }[] = [
    { label: "Receita contratada", hint: real.revenueSource === "orcamento" ? "total do orçamento aceito" : "soma das receitas lançadas", planned: planned?.priceCents ?? null, real: real.revenueCents },
    {
      label: "Horas da equipe",
      hint: `${formatHours(real.laborMinutes)} pelo custo interno${real.uncostedMinutes > 0 ? ` · ${formatHours(real.uncostedMinutes)} sem custo por hora` : ""}`,
      planned: null,
      real: real.laborCents,
      negative: true,
    },
    { label: "Freelancers", hint: "lançamentos de pagamento de freelancers", planned: null, real: real.freelancersCents, negative: true },
    { label: "Despesas", hint: "demais despesas lançadas no projeto", planned: null, real: real.expensesCents, negative: true },
    { label: "Impostos", hint: real.taxSource === "lancado" ? "lançados no projeto" : real.taxSource === "estimado" ? "estimados pelo % do orçamento" : "nenhum lançado nem estimado", planned: planned?.taxCents ?? null, real: real.taxCents, negative: true },
    { label: "Rateio de despesas fixas", hint: "definido no orçamento", planned: planned?.overheadCents ?? null, real: real.overheadCents, negative: true },
  ];
  const directPlanned = planned?.directCostCents ?? null;

  return (
    <Card as="section" aria-labelledby="resultado-titulo">
      <CardHeader
        id="resultado-titulo"
        title="Resultado real"
        description={
          planned ? (
            <>
              Previsto no orçamento{" "}
              <Link href={`/painel/orcamentos/${planned.proposalId}`} className="link">
                {planned.label}
              </Link>{" "}
              × o que aconteceu. Só administradores e sócios veem.
            </>
          ) : (
            "Este projeto não nasceu de um orçamento: não há previsão para comparar. Só administradores e sócios veem."
          )
        }
      />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[22rem] text-sm">
          <thead>
            <tr className="text-texto-suave border-borda border-b text-left text-[0.8125rem]">
              <th scope="col" className="py-2 pr-3 font-semibold">
                Conta
              </th>
              <th scope="col" className="py-2 pr-3 text-right font-semibold">
                Previsto
              </th>
              <th scope="col" className="py-2 text-right font-semibold">
                Real
              </th>
            </tr>
          </thead>
          <tbody className="divide-borda divide-y">
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  <span className="text-texto block font-semibold">{row.label}</span>
                  {row.hint ? <span className="text-texto-suave block text-[0.8125rem]">{row.hint}</span> : null}
                </th>
                <td className="text-texto-suave py-2 pr-3 text-right tabular-nums">{row.planned === null ? "—" : <Money cents={row.planned} />}</td>
                <td className="text-texto py-2 text-right tabular-nums">
                  {row.negative && row.real > 0 ? "− " : ""}
                  <Money cents={row.real} />
                </td>
              </tr>
            ))}
            {directPlanned !== null ? (
              <tr>
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  <span className="text-texto block font-semibold">Custos de execução previstos</span>
                  <span className="text-texto-suave block text-[0.8125rem]">comparar com horas + freelancers + despesas</span>
                </th>
                <td className="text-texto-suave py-2 pr-3 text-right tabular-nums">
                  <Money cents={directPlanned} />
                </td>
                <td className="text-texto py-2 text-right tabular-nums">
                  <Money cents={real.laborCents + real.freelancersCents + real.expensesCents} />
                </td>
              </tr>
            ) : null}
          </tbody>
          <tfoot>
            <tr className="border-borda-forte border-t-2">
              <th scope="row" className="text-texto py-2.5 pr-3 text-left font-bold">
                Resultado
              </th>
              <td className="text-texto-suave py-2.5 pr-3 text-right font-semibold tabular-nums">{planned ? <Money cents={planned.profitCents} /> : "—"}</td>
              <td className="py-2.5 text-right font-bold tabular-nums">
                <Money cents={real.resultCents} colored />
              </td>
            </tr>
            <tr>
              <th scope="row" className="text-texto py-1 pr-3 text-left font-bold">
                Margem
                <span className="text-texto-suave block text-[0.8125rem] font-normal">resultado ÷ receita</span>
              </th>
              <td className="text-texto-suave py-1 pr-3 text-right font-semibold tabular-nums">{planned ? formatRatio(planned.netMarginPercent === null ? null : planned.netMarginPercent / 100) : "—"}</td>
              <td className="text-texto py-1 text-right font-bold tabular-nums">{real.margin === null ? "— (sem receita)" : formatRatio(real.margin)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <dl className="border-borda mt-4 grid grid-cols-2 gap-3 border-t pt-4 text-sm">
        <div>
          <dt className="text-texto-suave text-[0.8125rem]">Recebido</dt>
          <dd className="text-texto font-semibold tabular-nums">
            <Money cents={real.receivedCents} />
          </dd>
        </div>
        <div>
          <dt className="text-texto-suave text-[0.8125rem]">A receber</dt>
          <dd className="text-texto font-semibold tabular-nums">
            <Money cents={real.toReceiveCents} />
          </dd>
        </div>
      </dl>
    </Card>
  );
}
