/**
 * Área da Equipe — o que funcionário e freelancer leem e fazem nos projetos em que estão escalados.
 * A visão do projeto sai de `toTeamProjectView` (sem orçamento, margens, notas da administração nem cliente).
 * Funções de LEITURA recortam pela própria pessoa; as de GRAVAÇÃO supõem que quem chama já passou por
 * `requireProjectAccess("equipe", projectId do BANCO, ação)`.
 */
import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { projectComments, projectMembers, projects, projectUploads, tasks, timeEntries, users, type ProjectComment, type ProjectUpload, type Task, type TimeEntry } from "@/db/schema";
import type { ProjectStage } from "@/lib/domain";
import { safeUrl } from "@/lib/format";
import { isAdminRole } from "@/lib/permissions";
import type { ReviewThread } from "@/lib/reviews";
import { getTeamProjectView, type AccessUser, type TeamProjectView } from "@/server/access";
import { createNotifications } from "@/server/notifications";
import { listReviewThreads } from "@/server/reviews";

type Actor = { id: number; name: string };

export type MyTask = Pick<Task, "id" | "title" | "description" | "dueDate" | "priority" | "done"> & { projectId: number; projectTitle: string };

/** Tarefas DA PESSOA, só de projetos em que ela é membro: abertas primeiro, por prazo (sem prazo no fim). */
export async function listMyTasks(user: AccessUser): Promise<MyTask[]> {
  if (user.role === "cliente") return [];
  return db
    .select({ id: tasks.id, title: tasks.title, description: tasks.description, dueDate: tasks.dueDate, priority: tasks.priority, done: tasks.done, projectId: projects.id, projectTitle: projects.title })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(projectMembers, and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, user.id), eq(projectMembers.canView, true)))
    .where(eq(tasks.ownerId, user.id))
    .orderBy(asc(tasks.done), sql`${tasks.dueDate} is null`, asc(tasks.dueDate), asc(tasks.id))
    .limit(200);
}

/** Marca/desmarca uma tarefa DA PRÓPRIA pessoa num projeto em que ela está. Devolve se algo mudou. */
export async function setMyTaskDone(user: AccessUser, taskId: number, done: boolean, now: Date = new Date()): Promise<boolean> {
  if (!Number.isInteger(taskId) || taskId <= 0) return false;
  const mine = (await listMyTasks(user)).some((task) => task.id === taskId);
  if (!mine) return false;
  await db.update(tasks).set({ done, doneAt: done ? now : null, updatedAt: now }).where(and(eq(tasks.id, taskId), eq(tasks.ownerId, user.id)));
  return true;
}

export type TeamProjectDetail = {
  project: TeamProjectView;
  /** Pasta de envio dos brutos — só para quem pode enviar. */
  uploadUrl: string;
  tasks: MyTask[];
  myUploads: ProjectUpload[];
  myTime: TimeEntry[];
  myMinutes: number;
  comments: ProjectComment[];
  /** Materiais em aprovação, com os pedidos de ajuste do cliente e as notas internas da equipe. */
  reviews: ReviewThread[];
};

/** O projeto como a pessoa escalada vê — `null` se ela não for membro (vira 404). */
export async function getTeamProjectDetail(user: AccessUser, projectId: number): Promise<TeamProjectDetail | null> {
  const project = await getTeamProjectView(user, projectId);
  if (!project) return null;
  const [[row], myTasks, myUploads, myTime, comments, reviews] = await Promise.all([
    db.select({ uploadUrl: projects.uploadUrl }).from(projects).where(eq(projects.id, projectId)),
    listMyTasks(user),
    db.select().from(projectUploads).where(and(eq(projectUploads.projectId, projectId), eq(projectUploads.userId, user.id))).orderBy(desc(projectUploads.id)),
    db.select().from(timeEntries).where(and(eq(timeEntries.projectId, projectId), eq(timeEntries.userId, user.id))).orderBy(desc(timeEntries.date), desc(timeEntries.id)).limit(50),
    db.select().from(projectComments).where(eq(projectComments.projectId, projectId)).orderBy(asc(projectComments.id)).limit(200),
    listReviewThreads([projectId]),
  ]);
  return {
    project,
    uploadUrl: project.membership.canUpload ? safeUrl(row?.uploadUrl ?? "") : "",
    tasks: myTasks.filter((task) => task.projectId === projectId),
    myUploads,
    myTime,
    myMinutes: myTime.reduce((total, entry) => total + entry.minutes, 0),
    comments,
    reviews,
  };
}

/**
 * "Envio concluído": guarda o link e abre, para quem cuida do projeto, a tarefa de conferir os arquivos (mais o
 * aviso no sino). Sem responsável no projeto, a tarefa fica sem dono e o aviso vai para os administradores.
 */
export async function registerUpload(projectId: number, input: { url: string; note: string }, actor: Actor): Promise<void> {
  const [project] = await db.select({ id: projects.id, title: projects.title, ownerId: projects.ownerId, clientId: projects.clientId }).from(projects).where(eq(projects.id, projectId));
  if (!project) return;
  await db.transaction(async (tx) => {
    await tx.insert(projectUploads).values({ projectId, userId: actor.id, userName: actor.name, url: input.url, note: input.note });
    await tx.insert(tasks).values({
      title: `Conferir arquivos enviados por ${actor.name}`.slice(0, 200),
      description: `Envio concluído em "${project.title}".\n${input.url}${input.note ? `\n\n${input.note}` : ""}\n\nConferir os arquivos, selecionar o material e montar a entrega.`,
      projectId,
      clientId: project.clientId,
      ownerId: project.ownerId,
      priority: "alta",
    });
  });
  const staff = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.active, true));
  const recipients = staff.filter((person) => person.id !== actor.id && (person.id === project.ownerId || isAdminRole(person.role)));
  await createNotifications(
    recipients.map((person) => ({
      userId: person.id,
      type: "envio_equipe" as const,
      title: `${actor.name} concluiu um envio de arquivos`,
      body: project.title,
      href: `/painel/projetos/${projectId}#envios`,
    })),
  );
}

export async function logTime(projectId: number, userId: number, input: { date: string; minutes: number; note: string }): Promise<void> {
  await db.insert(timeEntries).values({ projectId, userId, date: input.date, minutes: input.minutes, note: input.note });
}

/** Apaga um lançamento de horas DA PRÓPRIA pessoa. */
export async function deleteMyTime(userId: number, entryId: number): Promise<number | null> {
  const rows = await db.delete(timeEntries).where(and(eq(timeEntries.id, entryId), eq(timeEntries.userId, userId))).returning({ projectId: timeEntries.projectId });
  return rows[0]?.projectId ?? null;
}

export async function addProjectComment(projectId: number, body: string, actor: Actor): Promise<void> {
  await db.insert(projectComments).values({ projectId, userId: actor.id, userName: actor.name, body });
}

/** Etapas que a equipe pode marcar (encerrar ou cancelar o projeto é decisão da gestão). */
export const TEAM_STAGES: readonly ProjectStage[] = ["briefing", "planejamento", "gravacao", "edicao", "revisao"];

// ------------------------------------------------------------------ painel
export type ProjectActivity = {
  uploads: ProjectUpload[];
  comments: ProjectComment[];
  /** Horas por pessoa, da que mais registrou para a que menos. */
  time: { userId: number; name: string; minutes: number }[];
  totalMinutes: number;
};

/** O que a equipe registrou num projeto — para a página do projeto no painel. */
export async function getProjectActivity(projectId: number): Promise<ProjectActivity> {
  const [uploads, comments, time] = await Promise.all([
    db.select().from(projectUploads).where(eq(projectUploads.projectId, projectId)).orderBy(desc(projectUploads.id)).limit(50),
    db.select().from(projectComments).where(eq(projectComments.projectId, projectId)).orderBy(asc(projectComments.id)).limit(200),
    db
      .select({ userId: timeEntries.userId, name: users.name, minutes: sql<number>`sum(${timeEntries.minutes})` })
      .from(timeEntries)
      .innerJoin(users, eq(users.id, timeEntries.userId))
      .where(eq(timeEntries.projectId, projectId))
      .groupBy(timeEntries.userId, users.name),
  ]);
  const sorted = time.map((row) => ({ ...row, minutes: Number(row.minutes) })).sort((a, b) => b.minutes - a.minutes);
  return { uploads, comments, time: sorted, totalMinutes: sorted.reduce((total, row) => total + row.minutes, 0) };
}

