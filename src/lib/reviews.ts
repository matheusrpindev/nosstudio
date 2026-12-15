/**
 * Aprovação por versão — regras puras (servem no cliente e no servidor).
 *
 * Um MATERIAL (`review_items`) tem VERSÕES numeradas (`review_versions`). Só a versão mais nova fica aberta para
 * decisão; ao liberar outra, a anterior vira "substituída" e continua no histórico. O cliente comenta (com o
 * momento do vídeo, se quiser), pede ajustes ou aprova; a decisão guarda quem foi e quando.
 *
 * REGRA DE OURO: a Área do Cliente recebe SÓ o que sai de `toClientReview` — comentário interno da equipe e os
 * nomes de quem trabalhou nunca vão.
 */
import "@/lib/zod-setup";
import { z } from "zod";
import type { ReviewComment, ReviewItem, ReviewVersion } from "@/db/schema";
import { REVIEW_KINDS, type ReviewKind, type ReviewStatus } from "@/lib/domain";
import { safeUrl } from "@/lib/format";

export const REVIEW_LIMITS = { title: 160, url: 600, note: 2000, comment: 2000 } as const;

const link = z
  .string()
  .trim()
  .max(REVIEW_LIMITS.url)
  .refine((value) => safeUrl(value) !== "" && /^https:\/\//i.test(value), "Cole o link completo, começando com https://");

export const reviewItemSchema = z.object({
  title: z.string().trim().min(1, "Dê um nome ao material.").max(REVIEW_LIMITS.title),
  kind: z.enum(REVIEW_KINDS),
  url: link,
  note: z.string().trim().max(REVIEW_LIMITS.note),
});
export const reviewVersionSchema = z.object({ url: link, note: z.string().trim().max(REVIEW_LIMITS.note) });

/** "1:23", "01:02:03" ou "83" → segundos. Vazio → null. Inválido → undefined. */
export function parseVideoTime(value: string): number | null | undefined {
  const text = value.trim();
  if (!text) return null;
  if (!/^\d{1,3}(:\d{1,2}){0,2}$/.test(text)) return undefined;
  const parts = text.split(":").map(Number);
  if (parts.slice(1).some((part) => part > 59)) return undefined;
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  return seconds <= 24 * 3600 ? seconds : undefined;
}

/** Segundos → "1:23" ou "1:02:03". */
export function formatVideoTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export const reviewCommentSchema = z.object({
  body: z.string().trim().min(1, "Escreva o comentário.").max(REVIEW_LIMITS.comment),
  videoTime: z.string().trim().max(12),
});

/** A versão aceita decisão do cliente? Só a mais nova, e só enquanto aguarda ou tem ajustes pedidos. */
export function canDecide(version: Pick<ReviewVersion, "status">): boolean {
  return version.status === "aguardando" || version.status === "ajustes";
}

/** A versão aceita comentário? Qualquer uma que não foi substituída nem aprovada. */
export const canComment = canDecide;

export type ReviewThread = { item: ReviewItem; versions: (ReviewVersion & { comments: ReviewComment[] })[] };

/** Situação do material = a da versão mais nova. */
export function currentVersion<T extends { number: number }>(versions: readonly T[]): T | null {
  return versions.reduce<T | null>((latest, version) => (latest === null || version.number > latest.number ? version : latest), null);
}

export type ClientReviewComment = { id: number; mine: boolean; side: "cliente" | "nos"; author: string; body: string; videoSeconds: number | null; at: number };
export type ClientReviewVersion = {
  id: number;
  number: number;
  url: string;
  note: string;
  status: ReviewStatus;
  releasedAt: number;
  decidedByName: string;
  decidedAt: number | null;
  comments: ClientReviewComment[];
};
export type ClientReview = { id: number; projectId: number; title: string; kind: ReviewKind; status: ReviewStatus; versions: ClientReviewVersion[] };

/**
 * ÚNICA porta de saída para a Área do Cliente. Comentários internos ficam de fora; quem escreveu pela NÓS aparece
 * como `brandName` (sem o nome da pessoa); a versão mais nova vem primeiro.
 */
export function toClientReview(thread: ReviewThread, viewerId: number, brandName: string): ClientReview {
  const versions = [...thread.versions]
    .sort((a, b) => b.number - a.number)
    .map((version) => ({
      id: version.id,
      number: version.number,
      url: safeUrl(version.url),
      note: version.note,
      status: version.status,
      releasedAt: version.createdAt.getTime(),
      decidedByName: version.decidedByName,
      decidedAt: version.decidedAt ? version.decidedAt.getTime() : null,
      comments: version.comments
        .filter((comment) => !comment.internal)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((comment) => ({
          id: comment.id,
          mine: comment.authorId === viewerId,
          side: comment.side,
          author: comment.side === "cliente" ? comment.authorName : brandName,
          body: comment.body,
          videoSeconds: comment.videoSeconds,
          at: comment.createdAt.getTime(),
        })),
    }));
  return { id: thread.item.id, projectId: thread.item.projectId, title: thread.item.title, kind: thread.item.kind, status: versions[0]?.status ?? "aguardando", versions };
}

/** Horas: "1,5", "1.5", "1h30", "90min", "1:30" → minutos. Inválido → null. */
export function parseDuration(value: string): number | null {
  const text = value.trim().toLowerCase().replace(/\s+/g, "");
  if (!text) return null;
  let minutes: number;
  let match: RegExpExecArray | null;
  if ((match = /^(\d{1,2}):(\d{2})$/.exec(text))) minutes = Number(match[1]) * 60 + Number(match[2]);
  else if ((match = /^(\d{1,2})h(\d{1,2})?(?:m|min)?$/.exec(text))) minutes = Number(match[1]) * 60 + Number(match[2] ?? 0);
  else if ((match = /^(\d{1,4})(?:m|min)$/.exec(text))) minutes = Number(match[1]);
  else if ((match = /^\d{1,2}(?:[.,]\d{1,2})?$/.exec(text))) minutes = Math.round(Number(text.replace(",", ".")) * 60);
  else return null;
  return minutes > 0 && minutes <= 24 * 60 ? minutes : null;
}

/** Minutos → "1h30" / "45min". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}min`;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
}
