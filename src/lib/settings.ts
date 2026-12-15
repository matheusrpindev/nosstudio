/**
 * Configurações INTERNAS do painel (tabela `settings`). Nunca aparecem no site público.
 * Arquivo puro; leitura/gravação no servidor em src/server/settings.ts.
 */
import "@/lib/zod-setup";
import { z } from "zod";

const proposal = z.object({
  /** Validade padrão de uma proposta nova, em dias. */
  validityDays: z.number().int().min(1).max(365),
  /** Entrada padrão (%). */
  entryPercent: z.number().min(0).max(100),
  /** Apresentação breve da NÓS (página 2 do PDF). */
  aboutText: z.string().trim().max(3000),
  /** Condições de pagamento padrão (texto livre). */
  paymentNotes: z.string().trim().max(3000),
  /** Observações e condições comerciais padrão. */
  conditions: z.string().trim().max(6000),
  /** Premissas do cálculo interno. */
  taxPercent: z.number().min(0).max(100),
  targetMarginPercent: z.number().min(0).max(100),
});

const finance = z.object({
  /** Reserva de caixa atual, definida manualmente pelos sócios (centavos). */
  cashReserveCents: z.number().int().min(0),
  /** Meta de reserva (centavos). 0 = sem meta. */
  cashReserveGoalCents: z.number().int().min(0),
  note: z.string().trim().max(1000),
});

const notifications = z.object({
  /** Avisar por e-mail quando chegar um lead pelo site (requer SMTP configurado). */
  notifyOnLead: z.boolean(),
  /** Destinatários do aviso. Vazio = todos os usuários ativos do painel. */
  leadEmails: z.array(z.string().trim().toLowerCase().max(160)).max(10),
});

/**
 * Regras dos ALERTAS de acompanhamento (briefing 14/12, p. 6). São só sugestões para a equipe: nada é enviado ao
 * cliente automaticamente. Cada regra pode ser desligada (0 = desligada nos campos de prazo).
 */
const alerts = z.object({
  /** Orçamento parado em rascunho há mais de N horas. */
  draftHours: z.number().int().min(0).max(720),
  /** Orçamento enviado há mais de N dias sem resposta. */
  sentDays: z.number().int().min(0).max(90),
  /** Avisar N dias antes de um vencimento (validade do orçamento, parcela a receber, prazo de entrega). */
  dueDays: z.number().int().min(0).max(30),
  /** Cliente sem trabalho ativo há N dias: sugerir retomada. */
  inactiveDays: z.number().int().min(0).max(730),
  /** Oportunidade em aberto sem contato registrado há N dias ("falta de retorno"). */
  staleDays: z.number().int().min(0).max(90),
  /** Contrato assinado / negociação ganha sem projeto: sugerir criar o projeto. */
  suggestProject: z.boolean(),
  /** Projeto entregue sem avaliação do cliente: sugerir pedir a avaliação. */
  suggestReview: z.boolean(),
});

export const settingsSchemas = { proposal, finance, notifications, alerts } as const;
export type SettingsKey = keyof typeof settingsSchemas;
export const SETTINGS_KEYS = Object.keys(settingsSchemas) as SettingsKey[];
export type Settings = { [K in SettingsKey]: z.infer<(typeof settingsSchemas)[K]> };

export const defaultSettings: Settings = {
  proposal: {
    validityDays: 15,
    entryPercent: 30,
    aboutText: [
      "A NÓS Studio nasceu da conexão entre duas pessoas: Pedro Henrique e Laura Nepomuceno. Dois olhares e uma vontade em comum: transformar criatividade, comunicação e audiovisual em histórias bem contadas.",
      "Unimos estratégia, conteúdo e produção audiovisual para aproximar pessoas, marcas e momentos. Cada projeto começa com uma conversa — e é construído junto, do primeiro contato à entrega.",
    ].join("\n\n"),
    paymentNotes: "",
    conditions: "",
    taxPercent: 0,
    targetMarginPercent: 0,
  },
  finance: { cashReserveCents: 0, cashReserveGoalCents: 0, note: "" },
  notifications: { notifyOnLead: true, leadEmails: [] },
  alerts: { draftHours: 24, sentDays: 3, dueDays: 2, inactiveDays: 90, staleDays: 7, suggestProject: true, suggestReview: true },
};

export function resolveSetting<K extends SettingsKey>(key: K, stored: unknown): Settings[K] {
  const fallback = defaultSettings[key];
  if (stored === undefined || stored === null || typeof stored !== "object") return fallback;
  const parsed = settingsSchemas[key].safeParse({ ...fallback, ...(stored as object) });
  return parsed.success ? (parsed.data as Settings[K]) : fallback;
}
