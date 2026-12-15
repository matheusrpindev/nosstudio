/**
 * Temporizador dos lembretes: roda o despachante a cada minuto DENTRO do servidor (processo Node de longa
 * duração — `scripts/start.sh` / Docker). Registrado por `src/instrumentation.ts`.
 *
 * - nunca sobrepõe execuções (se uma passada demora mais de um minuto, a seguinte é pulada);
 * - o estado fica em `globalThis`: o recarregamento de módulos em desenvolvimento não cria um segundo relógio;
 * - `REMINDERS_TIMER=off` desliga (para quem prefere chamar `scripts/reminders.ts` pelo cron). Rodar os dois ao
 *   mesmo tempo é seguro: o índice único das entregas impede o envio em dobro.
 */
import { syncAlerts } from "@/server/alerts";
import "server-only";
import { pruneReadNotifications } from "./index";
import { pruneVisitData } from "@/server/metrics/retention";
import { dispatchAgendaReminders, pruneReminderDeliveries } from "./reminders";

const INTERVAL_MS = 60_000;
const FIRST_RUN_MS = 15_000;
const PRUNE_EVERY = 6 * 60; // a cada 6 horas

type State = { timer: ReturnType<typeof setInterval> | null; running: boolean; runs: number };
const holder = globalThis as unknown as { __nosReminders?: State };

/** Uma passada protegida: nunca derruba o servidor, nunca roda duas ao mesmo tempo. */
export async function runReminderTick(state: State = (holder.__nosReminders ??= { timer: null, running: false, runs: 0 })): Promise<"ok" | "pulada" | "erro"> {
  if (state.running) return "pulada";
  state.running = true;
  try {
    const result = await dispatchAgendaReminders();
    if (result.notifications > 0 || result.emails > 0 || result.emailFailures > 0) {
      console.info(`[lembretes] ${result.notifications} aviso(s) no painel, ${result.emails} e-mail(s) enviado(s), ${result.emailFailures} não enviado(s)`);
    }
    // alertas de acompanhamento: no começo de cada hora (e na primeira passada do processo); a passada é idempotente
    if (state.runs === 0 || new Date().getUTCMinutes() < 5) {
      const alerts = await syncAlerts();
      if (alerts.notified > 0 || alerts.obsolete > 0) console.info(`[alertas] ${alerts.fresh} novo(s), ${alerts.notified} aviso(s) no painel, ${alerts.obsolete} cancelado(s)`);
    }
    if (state.runs % PRUNE_EVERY === 0) {
      await pruneReminderDeliveries();
      await pruneReadNotifications();
      // métricas do site: sessões de visita vencidas e sais de dias anteriores (ver src/server/metrics/retention.ts)
      await pruneVisitData();
    }
    state.runs += 1;
    return "ok";
  } catch (error) {
    console.error("[lembretes] falha na passada:", (error as Error)?.message ?? "erro desconhecido");
    return "erro";
  } finally {
    state.running = false;
  }
}

/**
 * Passada chamada de fora (tarefa agendada da hospedagem, a cada 5 minutos — ver /api/cron/lembretes): os
 * lembretes sempre; a limpeza só na primeira chamada de cada bloco de 6 horas (UTC), já que não há memória
 * entre uma chamada e outra numa função sem servidor.
 */
export async function runScheduledTick(now = new Date()): Promise<"ok" | "pulada" | "erro"> {
  const firstOfBlock = now.getUTCHours() % 6 === 0 && now.getUTCMinutes() < 5;
  return runReminderTick({ timer: null, running: false, runs: firstOfBlock ? 0 : 1 });
}

/** Hospedagem "sem servidor" (Netlify/AWS Lambda): não há processo de longa duração para um relógio interno. */
function isServerless(): boolean {
  return Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY);
}

export function startReminderTimer(): boolean {
  if (process.env.REMINDERS_TIMER === "off" || isServerless()) return false;
  const state = (holder.__nosReminders ??= { timer: null, running: false, runs: 0 });
  if (state.timer) return false;
  state.timer = setInterval(() => void runReminderTick(state), INTERVAL_MS);
  // não segura o processo aberto (desligamento limpo) …
  state.timer.unref?.();
  // … e a primeira passada não espera um minuto inteiro
  setTimeout(() => void runReminderTick(state), FIRST_RUN_MS).unref?.();
  return true;
}
