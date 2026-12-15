import { Trash2 } from "lucide-react";
import { CommentList, MaterialLink, ReviewStatusBadge, toStaffVersions, VersionFacts, VersionHistory } from "@/components/area/review-thread";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ActionForm, Field, FieldRow, SubmitButton } from "@/components/ui/form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import type { Project } from "@/db/schema";
import { formatDateTime } from "@/lib/dates";
import { CLIENT_SHARE_KEYS, CLIENT_SHARE_LABELS, REVIEW_KIND_LABELS } from "@/lib/domain";
import { safeUrl } from "@/lib/format";
import { canComment, formatDuration, REVIEW_LIMITS, type ReviewThread } from "@/lib/reviews";
import { readClientShare } from "@/server/client-area";
import type { ProjectActivity } from "@/server/team";
import { addReviewVersionAction, createReviewItemAction, deleteReviewItemAction, panelProjectCommentAction, panelReviewCommentAction, updateProjectAreasAction } from "../area-actions";

const disclosure = "text-detalhe flex min-h-11 cursor-pointer items-center text-sm font-semibold";

/** Aprovações por versão: o que foi enviado ao cliente, o que ele respondeu e as notas internas. */
export function ProjectReviews({ projectId, threads, viewerId, canEdit, canDelete, hasClient }: { projectId: number; threads: ReviewThread[]; viewerId: number; canEdit: boolean; canDelete: boolean; hasClient: boolean }) {
  return (
    <Card as="section" aria-labelledby="aprovacoes-titulo">
      {/* âncora dos avisos do sino */}
      <span id="aprovacoes" className="block scroll-mt-24" />
      <CardHeader
        id="aprovacoes-titulo"
        title="Aprovações do cliente"
        description={hasClient ? "O cliente vê, comenta e aprova na Área do Cliente. Trocar o material abre uma nova versão; o histórico fica." : "Este projeto não tem cliente vinculado: ninguém de fora enxerga estes materiais."}
      />
      <div className="space-y-6">
        {threads.length === 0 ? <p className="text-texto-suave text-sm">Nenhum material enviado para aprovação.</p> : null}
        {threads.map((thread) => {
          const [current, ...previous] = toStaffVersions(thread, viewerId);
          if (!current) return null;
          const isVideo = thread.item.kind === "video";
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
              {current.note ? <p className="text-texto text-sm leading-relaxed whitespace-pre-line break-words">{current.note}</p> : null}
              <MaterialLink url={current.url} />
              <CommentList comments={current.comments} empty="Sem comentários nesta versão." />
              {canEdit && canComment(current) ? (
                <ActionForm action={panelReviewCommentAction} hidden={{ versionId: current.id, ...(isVideo ? {} : { videoTime: "" }) }} resetOnSuccess className="space-y-3">
                  <FieldRow cols={3}>
                    <Field name="body" label="Responder ou anotar" className={isVideo ? "sm:col-span-2" : "sm:col-span-3"}>
                      <Textarea maxLength={REVIEW_LIMITS.comment} rows={2} required />
                    </Field>
                    {isVideo ? (
                      <Field name="videoTime" label="Tempo do vídeo" optional hint="Ex.: 1:23">
                        <Input inputMode="numeric" maxLength={12} placeholder="0:00" />
                      </Field>
                    ) : null}
                  </FieldRow>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <Checkbox name="internal" label="Nota interna (o cliente não vê)" />
                    <SubmitButton variant="secondary" size="sm" pendingLabel="Enviando…">
                      Publicar
                    </SubmitButton>
                  </div>
                </ActionForm>
              ) : null}
              {canEdit ? (
                <details>
                  <summary className={disclosure}>Trocar o material (nova versão)</summary>
                  <ActionForm action={addReviewVersionAction} hidden={{ itemId: thread.item.id }} resetOnSuccess className="mt-2 space-y-3">
                    <Field name="url" label="Link da nova versão" required hint="O link completo, começando com https://">
                      <Input type="url" inputMode="url" maxLength={REVIEW_LIMITS.url} placeholder="https://…" required />
                    </Field>
                    <Field name="note" label="O que mudou" optional>
                      <Textarea maxLength={REVIEW_LIMITS.note} rows={2} />
                    </Field>
                    <SubmitButton variant="secondary" size="sm" pendingLabel="Liberando…">
                      Liberar nova versão
                    </SubmitButton>
                  </ActionForm>
                </details>
              ) : null}
              <VersionHistory versions={previous} viewer="nos" />
              {canDelete ? (
                <ConfirmDialog
                  trigger={
                    <Button variant="danger-ghost" size="sm" icon={<Trash2 />} className="-ml-2">
                      Excluir material
                    </Button>
                  }
                  title="Excluir este material?"
                  description={
                    <>
                      <strong className="text-texto">{thread.item.title}</strong> sai da Área do Cliente e todo o histórico de versões, comentários e aprovações é apagado. Não dá para desfazer.
                    </>
                  }
                  confirmLabel="Excluir material"
                  action={deleteReviewItemAction}
                  hidden={{ itemId: thread.item.id }}
                />
              ) : null}
            </article>
          );
        })}
        {canEdit ? (
          <details className="border-borda border-t pt-3" open={threads.length === 0}>
            <summary className={disclosure}>Enviar material para aprovação</summary>
            <ActionForm action={createReviewItemAction} hidden={{ projectId }} resetOnSuccess className="mt-2 space-y-3">
              <FieldRow>
                <Field name="title" label="Nome do material" required hint="Ex.: Vídeo principal, Reels 1, Arte do convite.">
                  <Input maxLength={REVIEW_LIMITS.title} required />
                </Field>
                <Field name="kind" label="Tipo" required>
                  <Select options={REVIEW_KIND_LABELS} defaultValue="video" />
                </Field>
              </FieldRow>
              <Field name="url" label="Link do material" required hint="Link de visualização (Drive, Vimeo, galeria…), começando com https://">
                <Input type="url" inputMode="url" maxLength={REVIEW_LIMITS.url} placeholder="https://…" required />
              </Field>
              <Field name="note" label="Recado para o cliente" optional>
                <Textarea maxLength={REVIEW_LIMITS.note} rows={2} />
              </Field>
              <SubmitButton pendingLabel="Enviando…">Enviar para aprovação</SubmitButton>
            </ActionForm>
          </details>
        ) : null}
      </div>
    </Card>
  );
}

/** O que a equipe registrou: envios de arquivos, horas e a conversa interna. */
export function ProjectTeamActivity({ projectId, activity, viewerId, canEdit, showHours }: { projectId: number; activity: ProjectActivity; viewerId: number; canEdit: boolean; showHours: boolean }) {
  return (
    <>
      <Card as="section" aria-labelledby="envios-titulo">
      {/* âncora dos avisos do sino */}
      <span id="envios" className="block scroll-mt-24" />
        <CardHeader id="envios-titulo" title="Envios da equipe" description="Cada “Envio concluído” na Área da Equipe abre uma tarefa de conferência para o responsável pelo projeto." />
        {activity.uploads.length === 0 ? (
          <p className="text-texto-suave text-sm">Nenhum envio registrado.</p>
        ) : (
          <ul className="divide-borda divide-y">
            {activity.uploads.map((upload) => (
              <li key={upload.id} className="py-3 text-sm first:pt-0 last:pb-0">
                <span className="text-texto-suave block text-xs font-semibold">
                  <span className="text-texto">{upload.userName}</span> · {formatDateTime(upload.createdAt)}
                </span>
                {safeUrl(upload.url) ? (
                  <a href={safeUrl(upload.url)} target="_blank" rel="noopener noreferrer" className="link font-semibold break-all">
                    {upload.url}
                  </a>
                ) : null}
                {upload.note ? <span className="text-texto mt-1 block whitespace-pre-line break-words">{upload.note}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card as="section" aria-labelledby="conversa-titulo">
        <CardHeader id="conversa-titulo" title="Comentários internos" description="Conversa com quem está escalado (aparece na Área da Equipe). O cliente não vê." />
        <div className="space-y-4">
          {activity.comments.length === 0 ? (
            <p className="text-texto-suave text-sm">Nenhum comentário ainda.</p>
          ) : (
            <ol className="space-y-3">
              {activity.comments.map((comment) => (
                <li key={comment.id} className={comment.userId === viewerId ? "border-detalhe-medio bg-detalhe-suave rounded-cartao border px-4 py-3" : "border-borda bg-superficie-alta rounded-cartao border px-4 py-3"}>
                  <p className="text-texto-suave flex flex-wrap gap-x-2 text-xs font-semibold">
                    <span className="text-texto">{comment.userId === viewerId ? "Você" : comment.userName}</span>
                    <span>{formatDateTime(comment.createdAt)}</span>
                  </p>
                  <p className="text-texto mt-1.5 text-[0.9375rem] leading-relaxed whitespace-pre-line break-words">{comment.body}</p>
                </li>
              ))}
            </ol>
          )}
          {canEdit ? (
            <ActionForm action={panelProjectCommentAction} hidden={{ projectId }} resetOnSuccess className="space-y-3">
              <Field name="body" label="Novo comentário" required>
                <Textarea maxLength={2000} rows={2} required />
              </Field>
              <SubmitButton variant="secondary" size="sm" pendingLabel="Enviando…">
                Comentar
              </SubmitButton>
            </ActionForm>
          ) : null}
        </div>
      </Card>

      {showHours ? (
        <Card as="section" aria-labelledby="horas-titulo">
          <CardHeader id="horas-titulo" title="Horas registradas" description={activity.totalMinutes > 0 ? `Total: ${formatDuration(activity.totalMinutes)}` : undefined} />
          {activity.time.length === 0 ? (
            <p className="text-texto-suave text-sm">Ninguém registrou horas neste projeto.</p>
          ) : (
            <ul className="divide-borda divide-y">
              {activity.time.map((row) => (
                <li key={row.userId} className="flex items-center justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
                  <span className="text-texto min-w-0 font-semibold break-words">{row.name}</span>
                  <span className="text-texto tabular-nums">{formatDuration(row.minutes)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
    </>
  );
}

/** Pasta de envio e orientações (Área da Equipe) + o que o cliente enxerga (Área do Cliente). */
export function ProjectAreaSettings({ project }: { project: Pick<Project, "id" | "uploadUrl" | "teamBrief" | "clientShare" | "clientId"> }) {
  const share = readClientShare(project.clientShare);
  return (
    <Card as="section" aria-labelledby="areas-titulo">
      <CardHeader id="areas-titulo" title="Equipe e cliente" description="O que este projeto mostra na Área da Equipe e na Área do Cliente." />
      <ActionForm action={updateProjectAreasAction} hidden={{ id: project.id }} className="space-y-4">
        <Field name="teamBrief" label="Orientações para a equipe" optional hint="Horários, roteiro, o que captar, contatos no local. Aparece para quem está escalado.">
          <Textarea maxLength={5000} rows={4} defaultValue={project.teamBrief} />
        </Field>
        <Field name="uploadUrl" label="Pasta de envio dos arquivos" optional hint="Pasta restrita do Drive onde a equipe sobe os brutos. Só aparece para quem tem “enviar” neste projeto.">
          <Input type="url" inputMode="url" maxLength={500} defaultValue={project.uploadUrl} placeholder="https://drive.google.com/…" />
        </Field>
        <Field name="share" label="O cliente pode ver" group hint={project.clientId ? "Aprovações e entregas publicadas aparecem sempre. O resto, só o que estiver marcado." : "Este projeto ainda não tem cliente vinculado."}>
          <div className="space-y-1">
            {CLIENT_SHARE_KEYS.map((key) => (
              <Checkbox key={key} name="share" value={key} label={CLIENT_SHARE_LABELS[key]} defaultChecked={share[key]} />
            ))}
          </div>
        </Field>
        <SubmitButton variant="secondary" pendingLabel="Salvando…">
          Salvar
        </SubmitButton>
      </ActionForm>
    </Card>
  );
}
