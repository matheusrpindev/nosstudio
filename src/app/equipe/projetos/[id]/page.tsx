import { ExternalLink, FolderUp } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CommentList, MaterialLink, ReviewStatusBadge, toStaffVersions, VersionFacts, VersionHistory } from "@/components/area/review-thread";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { DescriptionList } from "@/components/ui/description-list";
import { ActionForm, Field, FieldRow, SubmitButton } from "@/components/ui/form";
import { DateInput, Input, Select, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { formatDate, formatDateTime, todayISO } from "@/lib/dates";
import { PROJECT_STAGE_LABELS, REVIEW_KIND_LABELS, SERVICE_INTEREST_LABELS } from "@/lib/domain";
import { safeUrl } from "@/lib/format";
import { canComment, formatDuration, REVIEW_LIMITS } from "@/lib/reviews";
import { requireProjectAccess } from "@/server/access";
import { getTeamProjectDetail, TEAM_STAGES } from "@/server/team";
import { commentProjectAction, deleteTimeAction, logTimeAction, registerUploadAction, teamReviewNoteAction, teamStageAction } from "../../actions";
import { TaskToggle } from "../../task-toggle";

export const metadata: Metadata = { title: "Projeto" };
export const instant = false;

export default async function EquipeProjectPage({ params }: { params: Promise<{ id: string }> }) {
  // quem não está escalado neste projeto recebe 404 — a mesma resposta de um projeto que não existe
  const id = Number((await params).id);
  const user = await requireProjectAccess("equipe", id);
  const detail = await getTeamProjectDetail(user, id);
  if (!detail) notFound();
  const { project } = detail;
  const today = todayISO();
  const references = safeUrl(project.referencesUrl);
  const canMoveStage = project.membership.canEdit && TEAM_STAGES.includes(project.stage);

  return (
    <>
      <PageHeader
        title={project.title}
        description={SERVICE_INTEREST_LABELS[project.serviceType]}
        back={{ href: "/equipe", label: "Meu trabalho" }}
        badge={<Badge tone={project.stage === "entregue" ? "sucesso" : "roxo"}>{PROJECT_STAGE_LABELS[project.stage]}</Badge>}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="space-y-6">
          <Card as="section" aria-labelledby="dados-titulo">
            <CardHeader id="dados-titulo" title="Dados do trabalho" />
            <DescriptionList
              hideEmpty
              layout="grid"
              items={[
                { label: "Sua função", value: project.membership.role },
                { label: "Local", value: project.location },
                { label: "Data", value: project.eventDate ? formatDate(project.eventDate) : "" },
                { label: "Prazo de gravação", value: project.shootDeadline ? formatDate(project.shootDeadline) : "" },
                { label: "Prazo de entrega", value: project.deliveryDeadline ? formatDate(project.deliveryDeadline) : "" },
              ]}
            />
          </Card>

          <Card as="section" aria-labelledby="orientacoes-titulo">
            <CardHeader id="orientacoes-titulo" title="Orientações" />
            {project.teamBrief ? (
              <p className="text-texto text-[0.9375rem] leading-relaxed whitespace-pre-line break-words">{project.teamBrief}</p>
            ) : (
              <p className="text-texto-suave text-sm">A gestão ainda não escreveu orientações para este projeto.</p>
            )}
            {references ? (
              <p className="mt-4">
                <ButtonLink href={references} external variant="secondary" icon={<ExternalLink />}>
                  Abrir referências
                </ButtonLink>
              </p>
            ) : null}
          </Card>

          {project.clientStrategy.length > 0 ? (
            <Card as="section" aria-labelledby="estrategia-titulo">
              <CardHeader id="estrategia-titulo" title="Sobre o cliente" description="O que a gestão liberou do briefing para orientar o seu trabalho." />
              <dl className="space-y-3">
                {project.clientStrategy.map((entry) => (
                  <div key={entry.field}>
                    <dt className="text-texto-suave text-[0.8125rem] font-semibold">{entry.label}</dt>
                    <dd className="text-texto mt-0.5 text-[0.9375rem] leading-relaxed break-words whitespace-pre-line">{entry.text}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          ) : null}

          {project.checklist.length > 0 ? (
            <Card as="section" aria-labelledby="captacao-titulo">
              <CardHeader id="captacao-titulo" title="Lista de captação" description="O que precisa ser feito neste projeto." />
              <ul className="space-y-2">
                {project.checklist.map((item) => (
                  <li key={item.id} className="flex items-start gap-2.5 text-[0.9375rem] leading-relaxed">
                    <span aria-hidden="true" className={item.done ? "bg-primaria mt-1.5 size-2.5 shrink-0 rounded-full" : "border-borda-forte mt-1.5 size-2.5 shrink-0 rounded-full border"} />
                    <span className={item.done ? "text-texto-suave line-through" : "text-texto"}>
                      {item.text}
                      <span className="sr-only">{item.done ? " (feito)" : " (a fazer)"}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <Card as="section" flush aria-labelledby="tarefas-titulo">
            <div className="px-4 pt-4 sm:px-5 sm:pt-5">
              <CardHeader id="tarefas-titulo" title="Minhas tarefas neste projeto" />
            </div>
            {detail.tasks.length === 0 ? (
              <p className="text-texto-suave px-4 pb-5 text-sm sm:px-5">Nenhuma tarefa sua neste projeto.</p>
            ) : (
              <ul className="divide-borda border-borda divide-y border-t">
                {detail.tasks.map((task) => (
                  <li key={task.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                    <span className="min-w-0 flex-1">
                      <span className={task.done ? "text-texto-suave block font-semibold break-words line-through" : "text-texto block font-semibold break-words"}>{task.title}</span>
                      {task.dueDate ? (
                        <span className="mt-1 block">
                          <Badge tone={!task.done && task.dueDate < today ? "perigo" : "neutral"}>Prazo: {formatDate(task.dueDate)}</Badge>
                        </span>
                      ) : null}
                      {task.description ? <span className="text-texto-suave mt-1.5 block text-sm leading-relaxed whitespace-pre-line break-words">{task.description}</span> : null}
                    </span>
                    <TaskToggle taskId={task.id} done={task.done} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {project.membership.canUpload ? (
            <Card as="section" aria-labelledby="envios-titulo">
              <CardHeader id="envios-titulo" title="Enviar arquivos" description="1. Abra a pasta e suba os arquivos. 2. Cole aqui o link da pasta ou do envio. 3. Marque o envio como concluído — a gestão recebe a tarefa de conferir." />
              <div className="space-y-5">
                {detail.uploadUrl ? (
                  <ButtonLink href={detail.uploadUrl} external icon={<FolderUp />}>
                    Abrir a pasta de envio
                  </ButtonLink>
                ) : (
                  <Alert tone="alerta" title="Pasta de envio ainda não definida">
                    Peça à gestão o link da pasta deste projeto. Se você já subiu os arquivos em outro lugar, registre o link abaixo.
                  </Alert>
                )}
                <ActionForm action={registerUploadAction} hidden={{ projectId: project.id }} resetOnSuccess className="space-y-4">
                  <Field name="url" label="Link dos arquivos enviados" required hint="O link completo, começando com https://">
                    <Input type="url" inputMode="url" maxLength={REVIEW_LIMITS.url} placeholder="https://drive.google.com/…" required />
                  </Field>
                  <Field name="note" label="Observações" optional hint="Ex.: cartão A e B, faltou o áudio da cerimônia.">
                    <Textarea maxLength={REVIEW_LIMITS.note} rows={2} />
                  </Field>
                  <SubmitButton pendingLabel="Registrando…">Envio concluído</SubmitButton>
                </ActionForm>
                {detail.myUploads.length > 0 ? (
                  <div>
                    <h3 className="text-texto mb-2 text-sm font-bold">Seus envios</h3>
                    <ul className="divide-borda border-borda divide-y border-t">
                      {detail.myUploads.map((upload) => (
                        <li key={upload.id} className="py-3 text-sm">
                          <span className="text-texto-suave block text-xs font-semibold">{formatDateTime(upload.createdAt)}</span>
                          {safeUrl(upload.url) ? (
                            <a href={safeUrl(upload.url)} target="_blank" rel="noopener noreferrer" className="link font-semibold break-all">
                              {upload.url}
                            </a>
                          ) : null}
                          {upload.note ? <span className="text-texto mt-1 block whitespace-pre-line break-words">{upload.note}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}

          {detail.reviews.length > 0 ? (
            <Card as="section" aria-labelledby="aprovacoes-titulo">
              <CardHeader id="aprovacoes-titulo" title="Aprovações do cliente" description="O que o cliente escreveu aparece em cinza; nota interna (amarelo) fica só entre a equipe." />
              <div className="space-y-6">
                {detail.reviews.map((thread) => {
                  const [current, ...previous] = toStaffVersions(thread, user.id, { hideClientNames: true });
                  if (!current) return null;
                  return (
                    <article key={thread.item.id} className="border-borda space-y-3 border-t pt-5 first:border-t-0 first:pt-0">
                      <h3 className="flex flex-wrap items-center gap-2">
                        <span className="text-texto font-bold break-words">{thread.item.title}</span>
                        <span className="text-texto-suave text-[0.8125rem]">
                          {REVIEW_KIND_LABELS[thread.item.kind]} · versão {current.number}
                        </span>
                        <ReviewStatusBadge status={current.status} />
                      </h3>
                      <VersionFacts version={current} viewer="nos" />
                      {project.membership.canDownload ? <MaterialLink url={current.url} /> : null}
                      <CommentList comments={current.comments} empty="Sem comentários nesta versão." />
                      {canComment(current) ? (
                        <ActionForm action={teamReviewNoteAction} hidden={{ versionId: current.id, videoTime: "" }} resetOnSuccess className="flex flex-col gap-2 sm:flex-row sm:items-end">
                          <Field name="body" label="Nota interna" className="flex-1">
                            <Input maxLength={REVIEW_LIMITS.comment} placeholder="Só a equipe vê" required />
                          </Field>
                          <SubmitButton variant="secondary" pendingLabel="Salvando…">
                            Anotar
                          </SubmitButton>
                        </ActionForm>
                      ) : null}
                      <VersionHistory versions={project.membership.canDownload ? previous : previous.map((version) => ({ ...version, url: "" }))} viewer="nos" />
                    </article>
                  );
                })}
              </div>
            </Card>
          ) : null}

          <Card as="section" aria-labelledby="comentarios-titulo">
            <CardHeader id="comentarios-titulo" title="Comentários internos" description="Conversa entre a equipe e a gestão. O cliente não vê." />
            <div className="space-y-4">
              {detail.comments.length === 0 ? (
                <p className="text-texto-suave text-sm">Nenhum comentário ainda.</p>
              ) : (
                <ol className="space-y-3">
                  {detail.comments.map((comment) => (
                    <li key={comment.id} className={comment.userId === user.id ? "border-detalhe-medio bg-detalhe-suave rounded-cartao border px-4 py-3" : "border-borda bg-superficie-alta rounded-cartao border px-4 py-3"}>
                      <p className="text-texto-suave flex flex-wrap gap-x-2 text-xs font-semibold">
                        <span className="text-texto">{comment.userId === user.id ? "Você" : comment.userName}</span>
                        <span>{formatDateTime(comment.createdAt)}</span>
                      </p>
                      <p className="text-texto mt-1.5 text-[0.9375rem] leading-relaxed whitespace-pre-line break-words">{comment.body}</p>
                    </li>
                  ))}
                </ol>
              )}
              <ActionForm action={commentProjectAction} hidden={{ projectId: project.id }} resetOnSuccess className="space-y-3">
                <Field name="body" label="Novo comentário" required>
                  <Textarea maxLength={2000} rows={2} required />
                </Field>
                <SubmitButton variant="secondary" pendingLabel="Enviando…">
                  Comentar
                </SubmitButton>
              </ActionForm>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          {canMoveStage ? (
            <Card as="section" aria-labelledby="etapa-titulo">
              <CardHeader id="etapa-titulo" title="Etapa" />
              <ActionForm action={teamStageAction} hidden={{ projectId: project.id }} className="space-y-3">
                <Field name="stage" label="Etapa atual" required>
                  <Select options={TEAM_STAGES.map((stage) => ({ value: stage, label: PROJECT_STAGE_LABELS[stage] }))} defaultValue={project.stage} />
                </Field>
                <SubmitButton variant="secondary" block pendingLabel="Salvando…">
                  Atualizar etapa
                </SubmitButton>
              </ActionForm>
            </Card>
          ) : null}

          <Card as="section" aria-labelledby="horas-titulo">
            <CardHeader id="horas-titulo" title="Minhas horas" description={detail.myMinutes > 0 ? `Total neste projeto: ${formatDuration(detail.myMinutes)}` : "Registre o tempo que você trabalhou."} />
            <ActionForm action={logTimeAction} hidden={{ projectId: project.id }} resetOnSuccess className="space-y-3">
              <FieldRow>
                <Field name="date" label="Dia" required>
                  <DateInput defaultValue={today} max={today} required />
                </Field>
                <Field name="duration" label="Tempo" required hint="1,5 · 1h30 · 45min">
                  <Input maxLength={12} placeholder="1h30" required />
                </Field>
              </FieldRow>
              <Field name="note" label="O que foi feito" optional>
                <Input maxLength={300} />
              </Field>
              <SubmitButton variant="secondary" block pendingLabel="Salvando…">
                Registrar horas
              </SubmitButton>
            </ActionForm>
            {detail.myTime.length > 0 ? (
              <ul className="divide-borda border-borda mt-4 divide-y border-t">
                {detail.myTime.map((entry) => (
                  <li key={entry.id} className="flex items-center gap-2 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="text-texto font-semibold tabular-nums">
                        {formatDate(entry.date)} · {formatDuration(entry.minutes)}
                      </span>
                      {entry.note ? <span className="text-texto-suave block break-words">{entry.note}</span> : null}
                    </span>
                    <ActionForm action={deleteTimeAction} hidden={{ entryId: entry.id }}>
                      <SubmitButton variant="danger-ghost" size="sm" pendingLabel="…">
                        Apagar
                      </SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </div>
      </div>
    </>
  );
}
