import { BellRing, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { isAdminRole, requirePanelUser } from "@/lib/auth";
import { ALERT_KIND_LABELS, ALERT_KINDS, type Alert } from "@/lib/alerts";
import { listAlertsFor } from "@/server/alerts";
import { dismissAlertAction } from "./actions";

export const metadata: Metadata = { title: "Alertas" };
export const instant = false;

export default async function AlertsPage() {
  const user = await requirePanelUser();
  // só os alertas dos módulos que a pessoa vê por inteiro (os demais nem entram na lista)
  const alerts = await listAlertsFor(user);
  const groups = ALERT_KINDS.map((kind) => ({ kind, items: alerts.filter((alert) => alert.kind === kind) })).filter((group) => group.items.length > 0);

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Alertas"
        description={
          <>
            Sugestões de acompanhamento calculadas a partir dos orçamentos, recebimentos, projetos e negociações. Nada aqui é enviado ao cliente.
            {isAdminRole(user.role) ? (
              <>
                {" "}
                As regras ficam em{" "}
                <Link href="/painel/config/notificacoes" className="link">
                  Configurações › Notificações
                </Link>
                .
              </>
            ) : null}
          </>
        }
      />
      {groups.length === 0 ? (
        <EmptyState icon={<BellRing />} title="Nenhum alerta agora" description="Quando um orçamento ficar sem resposta, um prazo se aproximar ou uma negociação fechar sem projeto, o aviso aparece aqui." />
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <Card key={group.kind} as="section" aria-labelledby={`alerta-${group.kind}`}>
              <CardHeader id={`alerta-${group.kind}`} title={`${ALERT_KIND_LABELS[group.kind]} (${group.items.length})`} />
              <ul className="divide-borda divide-y">
                {group.items.map((alert) => (
                  <AlertRow key={alert.key} alert={alert} />
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function AlertRow({ alert }: { alert: Alert }) {
  return (
    <li className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <Link href={alert.href} className="link block text-[0.9375rem] font-semibold break-words">
          {alert.title}
        </Link>
        <p className="text-texto-suave mt-0.5 text-sm break-words">{alert.detail}</p>
      </div>
      <ActionForm action={dismissAlertAction} hidden={{ key: alert.key }} className="shrink-0">
        <SubmitButton variant="ghost" size="sm" className="min-h-11 sm:min-h-9" icon={<X />} pendingLabel="…" aria-label={`Dispensar o alerta: ${alert.title}`}>
          Dispensar
        </SubmitButton>
      </ActionForm>
    </li>
  );
}
