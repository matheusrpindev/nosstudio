/**
 * ALERTAS DE ACOMPANHAMENTO — regras puras (sem banco), cobertas por `alerts.test.ts`.
 *
 * Um alerta é uma SUGESTÃO para a equipe ("retome este orçamento", "crie o projeto", "peça a avaliação"); nada
 * é enviado ao cliente automaticamente. Os alertas não ficam guardados: são recalculados a partir dos dados, então
 *  - não existe alerta duplicado (cada um tem uma `key` estável: tipo + registro [+ data do prazo]);
 *  - alerta obsoleto some sozinho (o orçamento foi respondido, o projeto foi criado…) — e o aviso não lido dele é
 *    apagado por `syncAlerts` (`src/server/alerts`).
 * As regras (prazos, liga/desliga) vêm de Configurações › Alertas (`settings.alerts`).
 */
import { addDays, diffDays, formatDate, todayISO, type ISODate } from "@/lib/dates";
import type { Settings } from "@/lib/settings";
import type { Module } from "@/lib/permissions";

export const ALERT_KINDS = [
  "orcamento_rascunho",
  "orcamento_sem_resposta",
  "orcamento_vencendo",
  "parcela_vencendo",
  "parcela_atrasada",
  "entrega_vencendo",
  "entrega_atrasada",
  "criar_projeto",
  "pedir_avaliacao",
  "retomar_cliente",
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export const ALERT_KIND_LABELS: Record<AlertKind, string> = {
  orcamento_rascunho: "Orçamentos parados em rascunho",
  orcamento_sem_resposta: "Orçamentos enviados sem resposta",
  orcamento_vencendo: "Orçamentos perto de vencer",
  parcela_vencendo: "Recebimentos perto do vencimento",
  parcela_atrasada: "Recebimentos atrasados",
  entrega_vencendo: "Entregas perto do prazo",
  entrega_atrasada: "Entregas atrasadas",
  criar_projeto: "Negociações fechadas sem projeto",
  pedir_avaliacao: "Projetos entregues sem avaliação",
  retomar_cliente: "Clientes para retomar",
};

/** Módulo que a pessoa precisa VER (inteiro) para receber cada tipo de alerta. */
export const ALERT_MODULE: Record<AlertKind, Module> = {
  orcamento_rascunho: "propostas",
  orcamento_sem_resposta: "propostas",
  orcamento_vencendo: "propostas",
  parcela_vencendo: "financeiro",
  parcela_atrasada: "financeiro",
  entrega_vencendo: "projetos",
  entrega_atrasada: "projetos",
  criar_projeto: "clientes",
  pedir_avaliacao: "projetos",
  retomar_cliente: "clientes",
};

export type Alert = {
  key: string;
  kind: AlertKind;
  title: string;
  detail: string;
  /** Caminho interno do painel. */
  href: string;
  /** Responsável pelo registro (recebe o aviso no sino); sem responsável, vai para os administradores. */
  ownerId: number | null;
};

export type AlertRules = Settings["alerts"];

export type AlertData = {
  drafts: { id: number; number: string; title: string; clientName: string; updatedAt: Date; ownerId: number | null }[];
  sent: { id: number; number: string; title: string; clientName: string; sentAt: Date | null; validUntil: ISODate | null; ownerId: number | null }[];
  receivables: { id: number; description: string; clientName: string | null; dueDate: ISODate }[];
  openProjects: { id: number; title: string; deliveryDeadline: ISODate | null; ownerId: number | null }[];
  /** Oportunidades em "Assinatura"/"Ganho" sem projeto. */
  wonWithoutProject: { id: number; title: string; clientName: string; clientId: number; ownerId: number | null }[];
  /** Projetos entregues (com a data) e se já existe avaliação do cliente em alguma entrega dele. */
  delivered: { id: number; title: string; deliveredAt: ISODate; ownerId: number | null; hasFeedback: boolean }[];
  /** Clientes que já tiveram trabalho e hoje não têm projeto nem negociação em aberto, com o dia do último movimento. */
  idleClients: { id: number; name: string; lastWorkDay: ISODate; ownerId: number | null }[];
};

/** Janela em que ainda faz sentido pedir a avaliação de um projeto entregue. */
export const REVIEW_WINDOW_DAYS = 30;

const days = (count: number) => `${count} ${count === 1 ? "dia" : "dias"}`;
const dueText = (date: ISODate, today: ISODate) => {
  const diff = diffDays(today, date);
  return diff === 0 ? "vence hoje" : diff === 1 ? "vence amanhã" : `vence em ${days(diff)} (${formatDate(date)})`;
};

/** Todos os alertas que valem AGORA. Regra com prazo 0 (ou desligada) não gera nada. */
export function buildAlerts(data: AlertData, rules: AlertRules, now: Date): Alert[] {
  const today = todayISO(now);
  const alerts: Alert[] = [];
  const proposalName = (p: { number: string; title: string; clientName: string }) => `${p.number} — ${p.title}${p.clientName ? ` (${p.clientName})` : ""}`;

  if (rules.draftHours > 0) {
    const limit = now.getTime() - rules.draftHours * 3_600_000;
    for (const p of data.drafts) {
      if (p.updatedAt.getTime() > limit) continue;
      const idle = Math.max(1, Math.floor((now.getTime() - p.updatedAt.getTime()) / 86_400_000));
      alerts.push({ key: `orcamento_rascunho:${p.id}`, kind: "orcamento_rascunho", title: `Orçamento em rascunho: ${proposalName(p)}`, detail: `Sem alterações há ${days(idle)}. Finalize e envie, ou exclua o rascunho.`, href: `/painel/orcamentos/${p.id}`, ownerId: p.ownerId });
    }
  }

  for (const p of data.sent) {
    const expired = p.validUntil !== null && p.validUntil < today;
    if (rules.sentDays > 0 && p.sentAt && !expired) {
      const sentDay = todayISO(p.sentAt);
      const waiting = diffDays(sentDay, today);
      if (waiting >= rules.sentDays) {
        alerts.push({ key: `orcamento_sem_resposta:${p.id}`, kind: "orcamento_sem_resposta", title: `Sem resposta: ${proposalName(p)}`, detail: `Enviado há ${days(waiting)}. Vale um contato para saber como está a decisão.`, href: `/painel/orcamentos/${p.id}`, ownerId: p.ownerId });
      }
    }
    if (rules.dueDays > 0 && p.validUntil && !expired && p.validUntil <= addDays(today, rules.dueDays)) {
      alerts.push({ key: `orcamento_vencendo:${p.id}:${p.validUntil}`, kind: "orcamento_vencendo", title: `Validade acabando: ${proposalName(p)}`, detail: `O orçamento ${dueText(p.validUntil, today)}.`, href: `/painel/orcamentos/${p.id}`, ownerId: p.ownerId });
    }
  }

  for (const r of data.receivables) {
    const who = r.clientName ? ` (${r.clientName})` : "";
    if (r.dueDate < today) {
      alerts.push({ key: `parcela_atrasada:${r.id}:${r.dueDate}`, kind: "parcela_atrasada", title: `Recebimento atrasado: ${r.description}${who}`, detail: `Venceu em ${formatDate(r.dueDate)} e ainda não foi marcado como recebido.`, href: `/painel/financeiro/${r.id}`, ownerId: null });
    } else if (rules.dueDays > 0 && r.dueDate <= addDays(today, rules.dueDays)) {
      alerts.push({ key: `parcela_vencendo:${r.id}:${r.dueDate}`, kind: "parcela_vencendo", title: `Recebimento próximo: ${r.description}${who}`, detail: `A parcela ${dueText(r.dueDate, today)}.`, href: `/painel/financeiro/${r.id}`, ownerId: null });
    }
  }

  for (const p of data.openProjects) {
    if (!p.deliveryDeadline) continue;
    if (p.deliveryDeadline < today) {
      alerts.push({ key: `entrega_atrasada:${p.id}:${p.deliveryDeadline}`, kind: "entrega_atrasada", title: `Entrega atrasada: ${p.title}`, detail: `O prazo era ${formatDate(p.deliveryDeadline)}.`, href: `/painel/projetos/${p.id}`, ownerId: p.ownerId });
    } else if (rules.dueDays > 0 && p.deliveryDeadline <= addDays(today, rules.dueDays)) {
      alerts.push({ key: `entrega_vencendo:${p.id}:${p.deliveryDeadline}`, kind: "entrega_vencendo", title: `Entrega próxima: ${p.title}`, detail: `O prazo de entrega ${dueText(p.deliveryDeadline, today)}.`, href: `/painel/projetos/${p.id}`, ownerId: p.ownerId });
    }
  }

  if (rules.suggestProject) {
    for (const o of data.wonWithoutProject) {
      alerts.push({ key: `criar_projeto:${o.id}`, kind: "criar_projeto", title: `Criar o projeto: ${o.title} (${o.clientName})`, detail: "Negociação fechada e ainda sem projeto para acompanhar a produção.", href: `/painel/oportunidades/${o.id}`, ownerId: o.ownerId });
    }
  }

  if (rules.suggestReview) {
    for (const p of data.delivered) {
      if (p.hasFeedback || p.deliveredAt > today || p.deliveredAt < addDays(today, -REVIEW_WINDOW_DAYS)) continue;
      alerts.push({ key: `pedir_avaliacao:${p.id}`, kind: "pedir_avaliacao", title: `Pedir avaliação: ${p.title}`, detail: `Entregue em ${formatDate(p.deliveredAt)}. Envie a página de entrega ao cliente — a avaliação fica nela.`, href: `/painel/projetos/${p.id}`, ownerId: p.ownerId });
    }
  }

  if (rules.inactiveDays > 0) {
    const limit = addDays(today, -rules.inactiveDays);
    for (const c of data.idleClients) {
      if (c.lastWorkDay > limit) continue;
      alerts.push({ key: `retomar_cliente:${c.id}:${c.lastWorkDay}`, kind: "retomar_cliente", title: `Retomar contato: ${c.name}`, detail: `Sem trabalho ativo desde ${formatDate(c.lastWorkDay)}. Vale propor algo novo.`, href: `/painel/clientes/${c.id}`, ownerId: c.ownerId });
    }
  }
  return alerts;
}

/** O que mudou entre o que já foi avisado e o que vale agora. */
export function diffAlerts(current: readonly Alert[], knownKeys: ReadonlySet<string>): { fresh: Alert[]; obsolete: string[] } {
  const now = new Set(current.map((alert) => alert.key));
  return { fresh: current.filter((alert) => !knownKeys.has(alert.key)), obsolete: [...knownKeys].filter((key) => !now.has(key)) };
}
