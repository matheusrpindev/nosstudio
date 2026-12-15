"use server";

/**
 * Sinais da página pública de uma entrega: visualização, clique num material e avaliação. Ações PÚBLICAS (quem
 * tem o link chama): validam tudo com zod, só valem para entrega no ar e têm um teto por entrega. Não gravam IP,
 * navegador nem identificador de quem abriu — só totais (ver `src/server/deliveries/public.ts`).
 */
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { todayISO } from "@/lib/dates";
import { deliveryFeedbackSchema } from "@/lib/deliveries";
import { registerDeliveryClick, registerDeliveryView, saveDeliveryFeedback } from "@/server/deliveries/public";

const SESSION_COOKIES = ["__Host-nos_session", "nos_session"];
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{20,60}$/);
const signalSchema = z.object({ token: tokenSchema, kind: z.enum(["visita", "clique"]), itemId: z.string().regex(/^[A-Za-z0-9_-]{4,40}$/).optional() });

/** Teto por entrega (não por pessoa): contém um laço de requisições sem guardar nada de quem acessa. */
const allow = async (token: string, what: string, limit: number) =>
  (await consumeRateLimit(`entrega:${what}:${createHash("sha256").update(token).digest("hex").slice(0, 32)}`, { limit, windowMs: 5 * 60 * 1000 })).ok;

export async function deliverySignalAction(input: { token: string; kind: "visita" | "clique"; itemId?: string }): Promise<void> {
  const parsed = signalSchema.safeParse(input);
  if (!parsed.success) return;
  try {
    // quem está logado no painel (a prévia dos sócios) não entra na conta
    const jar = await cookies();
    if (SESSION_COOKIES.some((name) => jar.has(name))) return;
    const { token, kind, itemId } = parsed.data;
    if (!(await allow(token, "sinal", 600))) return;
    const today = todayISO();
    if (kind === "visita") await registerDeliveryView(token, today);
    else if (itemId) await registerDeliveryClick(token, itemId, today);
  } catch (error) {
    // o acompanhamento nunca atrapalha a página do cliente
    console.error("[entregas] falha ao registrar sinal:", (error as Error)?.message ?? "erro desconhecido");
  }
}

export async function deliveryFeedbackAction(token: string, input: unknown): Promise<{ ok: boolean; message: string }> {
  const parsedToken = tokenSchema.safeParse(token);
  const parsed = deliveryFeedbackSchema.safeParse(input);
  if (!parsedToken.success || !parsed.success) return { ok: false, message: "Escolha uma nota de 1 a 5 e tente de novo." };
  try {
    if (!(await allow(parsedToken.data, "avaliacao", 20))) return { ok: false, message: "Muitas tentativas. Tente de novo em alguns minutos." };
    const saved = await saveDeliveryFeedback(parsedToken.data, parsed.data, todayISO());
    return saved ? { ok: true, message: "Obrigado! Sua avaliação foi enviada." } : { ok: false, message: "Esta página não está mais disponível." };
  } catch {
    return { ok: false, message: "Não foi possível enviar agora. Tente de novo." };
  }
}
