import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { env } from "@/lib/env";
import { runScheduledTick } from "@/server/notifications/timer";

/**
 * POST /api/cron/lembretes — uma passada dos lembretes da agenda (e, a cada 6 horas, a limpeza de dados vencidos),
 * chamada por uma tarefa agendada da hospedagem (Netlify: netlify/functions/lembretes.mts, a cada 5 minutos).
 * Em servidor próprio (Docker) quem faz isto é o temporizador interno e esta rota não precisa ser usada.
 *
 * Só responde a quem traz `Authorization: Bearer <CRON_SECRET>`; sem CRON_SECRET configurado, fica desligada (404).
 */
export async function POST(request: Request) {
  await connection();
  const secret = env.cronSecret;
  if (!secret || secret.length < 32) return new Response(null, { status: 404 });
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return new Response(null, { status: 401 });

  const result = await runScheduledTick();
  return Response.json({ result }, { status: result === "erro" ? 500 : 200, headers: { "Cache-Control": "no-store" } });
}
