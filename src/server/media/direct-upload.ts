/**
 * Envio direto ao armazenamento externo (R2): o navegador manda o arquivo para uma URL assinada e temporária e
 * depois pede ao servidor que o processe. O servidor nunca aceita uma chave temporária "solta": ela vem com um
 * comprovante (HMAC com APP_SECRET) que a amarra à conta que pediu o envio e a um prazo.
 */
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { TEMP_KEY_RE } from "./storage";

/** Tempo para o navegador concluir o envio ao bucket. */
export const DIRECT_UPLOAD_TTL_SECONDS = 15 * 60;
/** Folga para pedir o processamento depois do fim do prazo de envio. */
const COMPLETE_GRACE_MS = 5 * 60 * 1000;

function mac(tempKey: string, userId: number, expires: number): string {
  return createHmac("sha256", env.appSecret).update(`direct-upload|${tempKey}|${userId}|${expires}`).digest("base64url");
}

export function signDirectUpload(tempKey: string, userId: number, now = Date.now()): { expires: number; token: string } {
  const expires = now + DIRECT_UPLOAD_TTL_SECONDS * 1000;
  return { expires, token: mac(tempKey, userId, expires) };
}

export function verifyDirectUpload(input: { tempKey: string; expires: number; token: string }, userId: number, now = Date.now()): boolean {
  if (!TEMP_KEY_RE.test(input.tempKey) || !Number.isSafeInteger(input.expires)) return false;
  if (now > input.expires + COMPLETE_GRACE_MS) return false;
  const expected = Buffer.from(mac(input.tempKey, userId, input.expires));
  const given = Buffer.from(input.token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
