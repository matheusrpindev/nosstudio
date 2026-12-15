"use server";

/**
 * Ações da Área da Equipe. Toda ação começa por `requireTeamUser()` e depois confere, com
 * `requireProjectAccess("equipe", projeto, ação)`, se a pessoa está escalada NAQUELE projeto com aquela permissão.
 * Quando o formulário aponta um registro (tarefa, versão, lançamento), o projeto é lido do banco.
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { actionError, actionOk, type ActionState } from "@/lib/action-state";
import { logAudit } from "@/lib/audit";
import { requireTeamUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { PROJECT_STAGE_LABELS, type ProjectStage } from "@/lib/domain";
import { parseDuration, parseVideoTime, reviewCommentSchema, reviewVersionSchema } from "@/lib/reviews";
import { getTeamProjectView, requireProjectAccess } from "@/server/access";
import { f, parseForm } from "@/server/action";
import { setProjectStage } from "@/server/projects/admin";
import { addReviewComment, getReviewContext } from "@/server/reviews";
import { addProjectComment, deleteMyTime, logTime, registerUpload, setMyTaskDone, TEAM_STAGES } from "@/server/team";

const projectId = f.id("Projeto inválido.");

const taskSchema = z.object({ taskId: f.id("Tarefa inválida."), done: z.enum(["0", "1"]) });

/** Concluir/reabrir uma tarefa da própria pessoa (a consulta já recorta por dono + projeto em que ela está). */
export async function toggleMyTaskAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireTeamUser();
  const parsed = parseForm(taskSchema, formData);
  if (!parsed.ok) return parsed.state;
  const changed = await setMyTaskDone(user, parsed.data.taskId, parsed.data.done === "1");
  if (!changed) return actionError("Esta tarefa não está mais com você.");
  refresh();
  return actionOk(parsed.data.done === "1" ? "Tarefa concluída." : "Tarefa reaberta.");
}

const uploadSchema = reviewVersionSchema.extend({ projectId });

/** "Envio concluído": registra o link e abre a tarefa de conferência para a gestão. */
export async function registerUploadAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireTeamUser();
  const parsed = parseForm(uploadSchema, formData);
  if (!parsed.ok) return parsed.state;
  const user = await requireProjectAccess("equipe", parsed.data.projectId, "enviar");
  await registerUpload(parsed.data.projectId, { url: parsed.data.url, note: parsed.data.note }, user);
  await logAudit({ user, action: "create", entity: "project_upload", entityId: parsed.data.projectId, summary: "Marcou envio de arquivos como concluído" });
  refresh();
  return actionOk("Envio registrado. A gestão foi avisada para conferir os arquivos.");
}

const timeSchema = z.object({ projectId, date: f.date("Informe o dia."), duration: z.string().trim().min(1, "Informe o tempo.").max(12), note: f.optionalText(300) });

export async function logTimeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireTeamUser();
  const parsed = parseForm(timeSchema, formData);
  if (!parsed.ok) return parsed.state;
  const user = await requireProjectAccess("equipe", parsed.data.projectId);
  const minutes = parseDuration(parsed.data.duration);
  if (minutes === null) return actionError("Confira o tempo.", { fieldErrors: { duration: "Use horas, como 1,5 ou 1h30." } });
  if (parsed.data.date > todayISO()) return actionError("Confira o dia.", { fieldErrors: { date: "O dia não pode estar no futuro." } });
  await logTime(parsed.data.projectId, user.id, { date: parsed.data.date, minutes, note: parsed.data.note ?? "" });
  refresh();
  return actionOk("Horas registradas.");
}

export async function deleteTimeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireTeamUser();
  const parsed = parseForm(z.object({ entryId: f.id("Lançamento inválido.") }), formData);
  if (!parsed.ok) return parsed.state;
  if ((await deleteMyTime(user.id, parsed.data.entryId)) === null) return actionError("Este lançamento não existe mais.");
  refresh();
  return actionOk("Lançamento apagado.");
}

const commentSchema = z.object({ projectId, body: f.text(2000, "Escreva o comentário.") });

/** Comentário interno do projeto (equipe + gestão; o cliente nunca vê). */
export async function commentProjectAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireTeamUser();
  const parsed = parseForm(commentSchema, formData);
  if (!parsed.ok) return parsed.state;
  const user = await requireProjectAccess("equipe", parsed.data.projectId);
  await addProjectComment(parsed.data.projectId, parsed.data.body, user);
  refresh();
  return actionOk("Comentário publicado.");
}

const stageSchema = z.object({ projectId, stage: z.enum(TEAM_STAGES as [ProjectStage, ...ProjectStage[]], { error: "Selecione a etapa." }) });

/** Atualizar a etapa — só quem tem "editar" no projeto, e só entre as etapas de produção. */
export async function teamStageAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireTeamUser();
  const parsed = parseForm(stageSchema, formData);
  if (!parsed.ok) return parsed.state;
  const user = await requireProjectAccess("equipe", parsed.data.projectId, "editar");
  // projeto já entregue ou cancelado só volta a andar pela gestão
  const current = await getTeamProjectView(user, parsed.data.projectId);
  if (!current || !TEAM_STAGES.includes(current.stage)) return actionError("Este projeto já foi encerrado. Fale com a gestão para reabrir.");
  const project = await setProjectStage(parsed.data.projectId, parsed.data.stage, todayISO());
  if (!project) return actionError("Este projeto não existe mais.");
  await logAudit({ user, action: "status", entity: "project", entityId: project.id, summary: `Etapa do projeto: ${PROJECT_STAGE_LABELS[project.stage]}` });
  refresh();
  return actionOk("Etapa atualizada.");
}

const noteSchema = reviewCommentSchema.extend({ versionId: f.id("Material inválido.") });

/** Nota interna numa versão em aprovação (a equipe conversa sobre os ajustes; o cliente não vê). */
export async function teamReviewNoteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireTeamUser();
  const parsed = parseForm(noteSchema, formData);
  if (!parsed.ok) return parsed.state;
  const videoSeconds = parseVideoTime(parsed.data.videoTime);
  if (videoSeconds === undefined) return actionError("Confira o tempo do vídeo.", { fieldErrors: { videoTime: "Use minutos e segundos, como 1:23." } });
  const context = await getReviewContext({ versionId: parsed.data.versionId });
  if (!context?.version) return actionError("Este material não existe mais.");
  const user = await requireProjectAccess("equipe", context.projectId);
  const result = await addReviewComment(context.version, { body: parsed.data.body, videoSeconds, internal: true }, user, "nos");
  if (!result.ok) return actionError("Esta versão já foi encerrada.");
  refresh();
  return actionOk("Nota interna registrada.");
}
