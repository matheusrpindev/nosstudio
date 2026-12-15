/**
 * Estratégia do cliente (briefing: público, objetivos, tom, paleta…). Fica na ficha do cliente, no painel; a equipe
 * escalada num projeto recebe SÓ os campos que a gestão liberou — e a única saída para a Área da Equipe é
 * `sharedStrategy` (campo não liberado ou vazio não vai).
 */
import { STRATEGY_FIELD_LABELS, STRATEGY_FIELDS, type StrategyField } from "@/lib/domain";

export type StrategyValues = Partial<Record<StrategyField, string>>;
export type StrategyEntry = { field: StrategyField; label: string; text: string };

export const STRATEGY_TEXT_MAX = 2000;

/** Limpa o que veio do formulário/banco: só campos conhecidos, texto aparado, vazio fora. */
export function normalizeStrategy(input: unknown): StrategyValues {
  const out: StrategyValues = {};
  if (!input || typeof input !== "object") return out;
  for (const field of STRATEGY_FIELDS) {
    const value = (input as Record<string, unknown>)[field];
    if (typeof value !== "string") continue;
    const text = value.trim().slice(0, STRATEGY_TEXT_MAX);
    if (text) out[field] = text;
  }
  return out;
}

/** Campos liberados, na ordem oficial, sem repetição e só os que têm texto. */
export function normalizeStrategyShare(share: unknown, strategy: StrategyValues): StrategyField[] {
  const wanted = new Set(Array.isArray(share) ? share : []);
  return STRATEGY_FIELDS.filter((field) => wanted.has(field) && Boolean(strategy[field]));
}

/** Tudo o que está preenchido (ficha do cliente, no painel). */
export function filledStrategy(strategy: unknown): StrategyEntry[] {
  const clean = normalizeStrategy(strategy);
  return STRATEGY_FIELDS.filter((field) => clean[field]).map((field) => ({ field, label: STRATEGY_FIELD_LABELS[field], text: clean[field]! }));
}

/** O recorte que a equipe escalada vê: só o que foi liberado. */
export function sharedStrategy(strategy: unknown, share: unknown): StrategyEntry[] {
  const clean = normalizeStrategy(strategy);
  const allowed = new Set(normalizeStrategyShare(share, clean));
  return filledStrategy(clean).filter((entry) => allowed.has(entry.field));
}
