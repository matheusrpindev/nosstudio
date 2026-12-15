import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CommentList, MaterialLink, ReviewStatusBadge, VersionFacts, VersionHistory } from "@/components/area/review-thread";
import { Alert } from "@/components/ui/alert";
import { Card, CardHeader } from "@/components/ui/card";
import { ActionForm, Field, FieldRow, SubmitButton } from "@/components/ui/form";
import { Checkbox, Input, RadioCards, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { requireClientUser } from "@/lib/auth";
import { REVIEW_KIND_LABELS } from "@/lib/domain";
import { canComment, canDecide, REVIEW_LIMITS, toClientReview } from "@/lib/reviews";
import { requireProjectAccess } from "@/server/access";
import { getReviewContext, getReviewThread } from "@/server/reviews";
import { getSiteContentForEdit } from "@/server/site/content";
import { commentReviewAction, decideReviewAction } from "../../actions";

export const metadata: Metadata = { title: "Aprovação" };
export const instant = false;

export default async function ClienteReviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireClientUser();
  const itemId = Number((await params).id);
  // o projeto vem do BANCO; material de projeto alheio responde 404, igual a material que não existe
  const context = await getReviewContext({ itemId });
  if (!context) notFound();
  const user = await requireProjectAccess("cliente", context.projectId);
  const thread = await getReviewThread(itemId);
  if (!thread) notFound();
  const review = toClientReview(thread, user.id, (await getSiteContentForEdit("general")).brandName);
  const [current, ...previous] = review.versions;
  if (!current) notFound();
  const isVideo = review.kind === "video";

  return (
    <>
      <PageHeader
        title={review.title}
        description={`${REVIEW_KIND_LABELS[review.kind]} · versão ${current.number}`}
        back={{ href: `/cliente/projetos/${review.projectId}`, label: "Projeto" }}
        badge={<ReviewStatusBadge status={current.status} />}
      />
      <div className="space-y-6">
        <Card as="section" aria-labelledby="material-titulo">
          <CardHeader id="material-titulo" title={`Versão ${current.number}`} />
          <div className="space-y-4">
            <VersionFacts version={current} viewer="cliente" />
            {current.note ? <p className="text-texto text-[0.9375rem] leading-relaxed whitespace-pre-line">{current.note}</p> : null}
            <MaterialLink url={current.url} />
          </div>
        </Card>

        {canDecide(current) ? (
          <Card as="section" aria-labelledby="decisao-titulo">
            <CardHeader
              id="decisao-titulo"
              title="Sua decisão"
              description={current.status === "ajustes" ? "Você já pediu ajustes nesta versão. Pode complementar o pedido ou aprovar como está." : "Aprove o material ou conte o que precisa mudar."}
            />
            <ActionForm action={decideReviewAction} hidden={{ versionId: current.id }} className="space-y-5">
              <Field name="decision" label="O que você decide?" group required>
                <RadioCards
                  name="decision"
                  required
                  options={[
                    { value: "aprovado", label: "Aprovar", description: "Está pronto do jeito que está." },
                    { value: "ajustes", label: "Pedir ajustes", description: "Precisa mudar alguma coisa." },
                  ]}
                />
              </Field>
              <Field name="body" label="O que precisa ser ajustado?" hint="Obrigatório para pedir ajustes. Se for vídeo, diga o momento (ex.: 0:42).">
                <Textarea maxLength={REVIEW_LIMITS.comment} rows={3} />
              </Field>
              <Field name="confirm" label="Responsável pela aprovação" hideLabel group>
                <Checkbox name="confirm" label="Confirmo que sou a pessoa responsável por aprovar este material." hint="Seu nome, a data e a hora ficam registrados junto da decisão." />
              </Field>
              <SubmitButton pendingLabel="Enviando…">Registrar decisão</SubmitButton>
            </ActionForm>
          </Card>
        ) : current.status === "aprovado" ? (
          <Alert tone="sucesso" title="Material aprovado">
            Esta versão foi aprovada. Se precisar de algo, fale com a equipe.
          </Alert>
        ) : null}

        <Card as="section" aria-labelledby="comentarios-titulo">
          <CardHeader id="comentarios-titulo" title="Comentários" />
          <div className="space-y-5">
            <CommentList comments={current.comments} empty="Nenhum comentário nesta versão." />
            {canComment(current) ? (
              <ActionForm action={commentReviewAction} hidden={{ versionId: current.id, ...(isVideo ? {} : { videoTime: "" }) }} resetOnSuccess className="border-borda space-y-4 border-t pt-5">
                <FieldRow cols={isVideo ? 3 : 2}>
                  <Field name="body" label="Novo comentário" required className={isVideo ? "sm:col-span-2" : "sm:col-span-2"}>
                    <Textarea maxLength={REVIEW_LIMITS.comment} rows={2} required />
                  </Field>
                  {isVideo ? (
                    <Field name="videoTime" label="Tempo do vídeo" optional hint="Ex.: 1:23">
                      <Input inputMode="numeric" maxLength={12} placeholder="0:00" />
                    </Field>
                  ) : null}
                </FieldRow>
                <SubmitButton variant="secondary" pendingLabel="Enviando…">
                  Comentar
                </SubmitButton>
              </ActionForm>
            ) : null}
          </div>
        </Card>

        {previous.length > 0 ? (
          <section aria-labelledby="historico-titulo" className="space-y-3">
            <h2 id="historico-titulo" className="text-texto text-lg font-extrabold tracking-tight">
              Versões anteriores
            </h2>
            <VersionHistory versions={previous} viewer="cliente" />
          </section>
        ) : null}
      </div>
    </>
  );
}
