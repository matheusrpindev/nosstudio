/**
 * Tarefa agendada do Netlify: a cada 5 minutos chama /api/cron/lembretes do próprio site (lembretes da agenda e
 * limpeza periódica). O código do site não roda aqui — esta função só faz a chamada, com o segredo CRON_SECRET.
 * Agendamento: https://docs.netlify.com/build/functions/scheduled-functions/
 */
export default async function lembretes(): Promise<Response> {
  const base = (process.env.URL || process.env.SITE_URL || "").replace(/\/+$/, "");
  const secret = process.env.CRON_SECRET || "";
  if (!base || !secret) {
    console.warn("[lembretes] URL do site ou CRON_SECRET ausente: nada a fazer.");
    return new Response(null, { status: 204 });
  }
  const response = await fetch(`${base}/api/cron/lembretes`, { method: "POST", headers: { Authorization: `Bearer ${secret}` } });
  if (!response.ok) console.error(`[lembretes] o site respondeu ${response.status}`);
  return new Response(null, { status: 204 });
}

export const config = { schedule: "*/5 * * * *" };
