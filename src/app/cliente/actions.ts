"use server";

/**
 * Ações da Área do Cliente. Toda ação começa por `requireClientUser()` e, antes de gravar, confere o projeto do
 * registro LIDO DO BANCO com `requireProjectAccess("cliente", …)` — o id que vem do formulário nunca decide acesso.
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { actionError, actionOk, type ActionState } from "@/lib/action-state";
import { logAudit } from "@/lib/audit";
import { requireClientUser } from "@/lib/auth";
import { parseVideoTime, reviewCommentSchema, REVIEW_LIMITS } from "@/lib/reviews";
import { requireProjectAccess } from "@/server/access";
import { f, parseForm } from "@/server/action";
import { addReviewComment, decideReview, getReviewContext } from "@/server/reviews";

const GONE = "Este material não está mais disponível.";
const CLOSED = "Esta versão já foi encerrada. Atualize a página para ver a situação atual.";

const commentSchema = reviewCommentSchema.extend({ versionId: f.id("Material inválido.") });

export async function commentReviewAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireClientUser();
  const parsed = parseForm(commentSchema, formData);
  if (!parsed.ok) return parsed.state;
  const videoSeconds = parseVideoTime(parsed.data.videoTime);
  if (videoSeconds === undefined) return actionError("Confira o tempo do vídeo.", { fieldErrors: { videoTime: "Use minutos e segundos, como 1:23." } });
  const context = await getReviewContext({ versionId: parsed.data.versionId });
  if (!context?.version) return actionError(GONE);
  await requireProjectAccess("cliente", context.projectId);
  const result = await addReviewComment(context.version, { body: parsed.data.body, videoSeconds, internal: false }, user, "cliente");
  if (!result.ok) return actionError(CLOSED);
  refresh();
  return actionOk("Comentário enviado.");
}

const decisionSchema = z
  .object({
    versionId: f.id("Material inválido."),
    decision: z.enum(["aprovado", "ajustes"], { error: "Escolha aprovar ou pedir ajustes." }),
    body: z.string().trim().max(REVIEW_LIMITS.comment),
    confirm: z.literal("on", { error: "Confirme que você é a pessoa responsável por esta aprovação." }),
  })
  .refine((data) => data.decision === "aprovado" || data.body.length > 0, { path: ["body"], message: "Conte o que precisa ser ajustado." });

/** Aprovar ou pedir ajustes na versão atual. Fica registrado quem decidiu e quando. */
export async function decideReviewAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireClientUser();
  const parsed = parseForm(decisionSchema, formData);
  if (!parsed.ok) return parsed.state;
  const context = await getReviewContext({ versionId: parsed.data.versionId });
  if (!context?.version) return actionError(GONE);
  await requireProjectAccess("cliente", context.projectId);
  const { decision, body } = parsed.data;
  const result = await decideReview(context.version.id, decision, user);
  if (!result.ok) return actionError(result.error === "not_current" ? "Já existe uma versão mais nova deste material. Atualize a página." : CLOSED);
  // o texto que acompanha a decisão entra no histórico da versão (a versão com ajustes pedidos segue aberta a comentários)
  if (body && decision === "ajustes") await addReviewComment({ id: context.version.id, status: "ajustes" }, { body, videoSeconds: null, internal: false }, user, "cliente");
  await logAudit({
    user,
    action: "status",
    entity: "review",
    entityId: context.itemId,
    summary: `${decision === "aprovado" ? "Cliente aprovou" : "Cliente pediu ajustes em"} "${context.title}" (versão ${context.version.number})`,
  });
  refresh();
  return actionOk(decision === "aprovado" ? "Aprovação registrada. Obrigado!" : "Pedido de ajustes enviado.");
}
