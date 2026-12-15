/**
 * ALERTAS DE ACOMPANHAMENTO — a parte de banco. As regras são puras (`src/lib/alerts.ts`).
 *
 * - `listAlertsFor(user)`: o que vale agora, só dos módulos que a pessoa vê por inteiro, sem os dispensados.
 * - `syncAlerts()`: chamado pela passada periódica (`runReminderTick`). Alerta NOVO toca o sino uma vez (para o
 *   responsável ou, sem responsável, para os administradores); alerta que deixou de valer some do controle e leva
 *   junto os avisos ainda não lidos. Nada é enviado ao cliente.
 */
import "server-only";
import { and, eq, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import { db } from "@/db";
import { alertStates, clients, deliveries, financeEntries, notifications, opportunities, projects, proposals, users } from "@/db/schema";
import { ALERT_MODULE, REVIEW_WINDOW_DAYS, buildAlerts, diffAlerts, type Alert, type AlertData } from "@/lib/alerts";
import { addDays, todayISO, type ISODate } from "@/lib/dates";
import { PROJECT_OPEN_STAGES, isOpenOpportunity } from "@/lib/domain";
import { canEverywhere, hasEnvironment, isAdminRole, type PermissionSubject } from "@/lib/permissions";
import { createNotifications } from "@/server/notifications";
import { getSetting } from "@/server/settings";

/** Negociação ganha há mais tempo que isto e ainda sem projeto deixa de sugerir "criar projeto". */
const WON_WINDOW_DAYS = 60;

export async function loadAlertData(now: Date): Promise<AlertData> {
  const today = todayISO(now);
  const [draftsAndSent, receivables, projectRows, opportunityRows, feedback, clientRows] = await Promise.all([
    db
      .select({ id: proposals.id, number: proposals.number, title: proposals.title, status: proposals.status, displayName: proposals.clientDisplayName, clientName: clients.name, updatedAt: proposals.updatedAt, sentAt: proposals.sentAt, validUntil: proposals.validUntil, ownerId: proposals.ownerId })
      .from(proposals)
      .leftJoin(clients, eq(clients.id, proposals.clientId))
      .where(and(eq(proposals.isTemplate, false), inArray(proposals.status, ["rascunho", "enviada"]))),
    db
      .select({ id: financeEntries.id, description: financeEntries.description, clientName: clients.name, dueDate: financeEntries.dueDate })
      .from(financeEntries)
      .leftJoin(clients, eq(clients.id, financeEntries.clientId))
      .where(and(eq(financeEntries.type, "receita"), isNull(financeEntries.paidAt), lte(financeEntries.dueDate, addDays(today, 31)))),
    db.select({ id: projects.id, title: projects.title, clientId: projects.clientId, stage: projects.stage, deliveryDeadline: projects.deliveryDeadline, deliveredAt: projects.deliveredAt, updatedAt: projects.updatedAt, ownerId: projects.ownerId }).from(projects),
    db
      .select({ id: opportunities.id, title: opportunities.title, clientId: opportunities.clientId, clientName: clients.name, stage: opportunities.stage, projectId: opportunities.projectId, closedAt: opportunities.closedAt, ownerId: opportunities.ownerId })
      .from(opportunities)
      .innerJoin(clients, eq(clients.id, opportunities.clientId)),
    db.select({ projectId: deliveries.projectId }).from(deliveries).where(and(isNotNull(deliveries.projectId), isNotNull(deliveries.feedbackAt))),
    db.select({ id: clients.id, name: clients.name, ownerId: clients.ownerId }).from(clients),
  ]);

  const open = new Set<string>(PROJECT_OPEN_STAGES);
  const withFeedback = new Set(feedback.map((row) => row.projectId));
  const proposalRow = (row: (typeof draftsAndSent)[number]) => ({ id: row.id, number: row.number, title: row.title, clientName: row.displayName || row.clientName || "", ownerId: row.ownerId });

  // clientes parados: já tiveram trabalho (projeto ou negociação ganha) e hoje não têm nada em aberto
  const lastWork = new Map<number, ISODate>();
  const busy = new Set<number>();
  const touch = (clientId: number | null, day: ISODate | null) => {
    if (clientId && day && day > (lastWork.get(clientId) ?? "")) lastWork.set(clientId, day);
  };
  for (const project of projectRows) {
    if (!project.clientId) continue;
    if (open.has(project.stage)) busy.add(project.clientId);
    else if (project.stage === "entregue") touch(project.clientId, project.deliveredAt ?? todayISO(project.updatedAt));
  }
  for (const opportunity of opportunityRows) {
    if (isOpenOpportunity(opportunity.stage)) busy.add(opportunity.clientId);
    else if (opportunity.stage === "ganho") touch(opportunity.clientId, opportunity.closedAt);
  }

  return {
    drafts: draftsAndSent.filter((row) => row.status === "rascunho").map((row) => ({ ...proposalRow(row), updatedAt: row.updatedAt })),
    sent: draftsAndSent.filter((row) => row.status === "enviada").map((row) => ({ ...proposalRow(row), sentAt: row.sentAt, validUntil: row.validUntil })),
    receivables,
    openProjects: projectRows.filter((project) => open.has(project.stage)).map(({ id, title, deliveryDeadline, ownerId }) => ({ id, title, deliveryDeadline, ownerId })),
    wonWithoutProject: opportunityRows
      .filter((o) => o.projectId === null && (o.stage === "assinatura" || (o.stage === "ganho" && (o.closedAt ?? today) >= addDays(today, -WON_WINDOW_DAYS))))
      .map(({ id, title, clientName, clientId, ownerId }) => ({ id, title, clientName, clientId, ownerId })),
    delivered: projectRows
      .filter((project) => project.stage === "entregue" && project.deliveredAt !== null && project.deliveredAt >= addDays(today, -REVIEW_WINDOW_DAYS))
      .map((project) => ({ id: project.id, title: project.title, deliveredAt: project.deliveredAt as ISODate, ownerId: project.ownerId, hasFeedback: withFeedback.has(project.id) })),
    idleClients: clientRows.filter((client) => lastWork.has(client.id) && !busy.has(client.id)).map((client) => ({ id: client.id, name: client.name, ownerId: client.ownerId, lastWorkDay: lastWork.get(client.id) as ISODate })),
  };
}

/** Todos os alertas válidos agora (sem filtro de pessoa). */
export async function computeAlerts(now: Date = new Date()): Promise<Alert[]> {
  const [data, rules] = await Promise.all([loadAlertData(now), getSetting("alerts")]);
  return buildAlerts(data, rules, now);
}

export const canSeeAlert = (subject: PermissionSubject, alert: Pick<Alert, "kind">): boolean => canEverywhere(subject, ALERT_MODULE[alert.kind], "ver");

/** Alertas desta pessoa: só dos módulos que ela vê por inteiro, sem os que alguém já dispensou. */
export async function listAlertsFor(subject: PermissionSubject, now: Date = new Date()): Promise<Alert[]> {
  const all = (await computeAlerts(now)).filter((alert) => canSeeAlert(subject, alert));
  if (all.length === 0) return [];
  const dismissed = await db.select({ key: alertStates.key }).from(alertStates).where(isNotNull(alertStates.dismissedAt));
  const hidden = new Set(dismissed.map((row) => row.key));
  return all.filter((alert) => !hidden.has(alert.key));
}

/** Dispensa um alerta que VALE agora e que a pessoa pode ver (chave inventada ou de outro módulo é ignorada). */
export async function dismissAlert(subject: PermissionSubject & { id: number }, key: string, now: Date = new Date()): Promise<boolean> {
  const alert = (await computeAlerts(now)).find((item) => item.key === key);
  if (!alert || !canSeeAlert(subject, alert)) return false;
  await db
    .insert(alertStates)
    .values({ key, dismissedAt: now, dismissedBy: subject.id })
    .onConflictDoUpdate({ target: alertStates.key, set: { dismissedAt: now, dismissedBy: subject.id } });
  // o aviso do sino (de quem quer que seja) perde o sentido
  await db.delete(notifications).where(and(eq(notifications.dedupeKey, key), isNull(notifications.readAt)));
  return true;
}

export type SyncResult = { fresh: number; notified: number; obsolete: number };

/**
 * Passada periódica: avisa os alertas novos (uma vez cada) e cancela os obsoletos. Idempotente — duas passadas
 * seguidas não geram aviso repetido (a linha de `alert_states` é a trava; a chave é única no banco).
 */
export async function syncAlerts(now: Date = new Date()): Promise<SyncResult> {
  const [current, known, staff] = await Promise.all([
    computeAlerts(now),
    db.select({ key: alertStates.key }).from(alertStates),
    db.select({ id: users.id, role: users.role, permissions: users.permissions }).from(users).where(eq(users.active, true)),
  ]);
  const { fresh, obsolete } = diffAlerts(current, new Set(known.map((row) => row.key)));
  const result: SyncResult = { fresh: 0, notified: 0, obsolete: obsolete.length };

  if (obsolete.length > 0) {
    for (let i = 0; i < obsolete.length; i += 200) {
      const chunk = obsolete.slice(i, i + 200);
      await db.delete(notifications).where(and(inArray(notifications.dedupeKey, chunk), isNull(notifications.readAt)));
      await db.delete(alertStates).where(inArray(alertStates.key, chunk));
    }
  }

  const panel = staff.filter((person) => hasEnvironment(person.role, "painel"));
  for (const alert of fresh) {
    // a trava vem antes do aviso: se outra passada inseriu a mesma chave, esta não avisa de novo
    const locked = await db.insert(alertStates).values({ key: alert.key, notifiedAt: now }).onConflictDoNothing().returning({ id: alertStates.id });
    if (locked.length === 0) continue;
    result.fresh += 1;
    const allowed = panel.filter((person) => canSeeAlert(person, alert));
    const owner = allowed.find((person) => person.id === alert.ownerId);
    const recipients = owner ? [owner] : allowed.filter((person) => isAdminRole(person.role));
    result.notified += await createNotifications(recipients.map((person) => ({ userId: person.id, type: "alerta" as const, title: alert.title, body: alert.detail, href: alert.href, dedupeKey: alert.key })));
  }
  return result;
}
