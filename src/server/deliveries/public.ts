/**
 * Leitura e sinais da página pública de uma entrega (`/entrega/<token>`). Sem cache: o link precisa parar de
 * abrir no instante em que a entrega é revogada ou vence.
 *
 * Privacidade: os sinais guardam só totais (visualizações, cliques por material) e o horário do último — nada de
 * IP, navegador ou identificador de quem abriu. Um clique registra a intenção; não confirma download concluído.
 */
import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { deliveries, media } from "@/db/schema";
import { deliveryFeedbackSchema, isDeliveryLive, toPublicDelivery, type PublicDelivery } from "@/lib/deliveries";
import { toPublicImage } from "@/lib/media";
import type { z } from "zod";

const TOKEN = /^[A-Za-z0-9_-]{20,60}$/;

async function findLive(token: string, today: string) {
  if (!TOKEN.test(token)) return null;
  const [row] = await db.select().from(deliveries).where(eq(deliveries.token, token));
  return row && isDeliveryLive(row, today) ? row : null;
}

/** A entrega, se o link estiver valendo HOJE; senão `null` (a página mostra "indisponível", sem dizer o motivo). */
export async function getPublicDelivery(token: string, today: string): Promise<PublicDelivery | null> {
  const row = await findLive(token, today);
  if (!row) return null;
  const [cover] = row.coverMediaId ? await db.select().from(media).where(eq(media.id, row.coverMediaId)) : [];
  return toPublicDelivery(row, toPublicImage(cover));
}

/**
 * Prévia para quem está logado no painel: a entrega em QUALQUER status. Quem chama confere a permissão
 * (`projetos:ver`) antes — esta função não autoriza nada.
 */
export async function getDeliveryPreview(token: string): Promise<PublicDelivery | null> {
  if (!TOKEN.test(token)) return null;
  const [row] = await db.select().from(deliveries).where(eq(deliveries.token, token));
  if (!row) return null;
  const [cover] = row.coverMediaId ? await db.select().from(media).where(eq(media.id, row.coverMediaId)) : [];
  return toPublicDelivery(row, toPublicImage(cover));
}

/** A imagem é capa de alguma entrega que está no ar hoje? (libera a imagem na rota /media) */
export async function isLiveDeliveryCover(mediaId: number, today: string): Promise<boolean> {
  const rows = await db.select({ status: deliveries.status, expiresAt: deliveries.expiresAt }).from(deliveries).where(eq(deliveries.coverMediaId, mediaId));
  return rows.some((row) => isDeliveryLive(row, today));
}

export async function registerDeliveryView(token: string, today: string): Promise<boolean> {
  const row = await findLive(token, today);
  if (!row) return false;
  await db.update(deliveries).set({ viewCount: sql`${deliveries.viewCount} + 1`, lastViewedAt: new Date(), updatedAt: row.updatedAt }).where(eq(deliveries.id, row.id));
  return true;
}

export async function registerDeliveryClick(token: string, itemId: string, today: string): Promise<boolean> {
  const row = await findLive(token, today);
  if (!row || !row.items.some((item) => item.id === itemId)) return false;
  const current = row.clicks[itemId]?.count ?? 0;
  const clicks = { ...row.clicks, [itemId]: { count: current + 1, lastAt: Date.now() } };
  await db.update(deliveries).set({ clicks, updatedAt: row.updatedAt }).where(eq(deliveries.id, row.id));
  return true;
}

/** Grava a avaliação do cliente (uma por entrega; reenviar substitui). Nada é publicado: os sócios revisam antes. */
export async function saveDeliveryFeedback(token: string, input: z.infer<typeof deliveryFeedbackSchema>, today: string): Promise<boolean> {
  const row = await findLive(token, today);
  if (!row) return false;
  await db
    .update(deliveries)
    .set({
      feedbackRating: input.rating,
      feedbackText: input.text,
      // autorização de depoimento só faz sentido com texto; as duas são independentes e nascem desmarcadas
      feedbackAllowTestimonial: input.allowTestimonial && input.text.length > 0,
      feedbackAllowPortfolio: input.allowPortfolio,
      feedbackAt: new Date(),
      updatedAt: row.updatedAt,
    })
    .where(eq(deliveries.id, row.id));
  return true;
}
