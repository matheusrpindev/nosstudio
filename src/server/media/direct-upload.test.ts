import { describe, expect, it } from "vitest";
import { DIRECT_UPLOAD_TTL_SECONDS, signDirectUpload, verifyDirectUpload } from "./direct-upload";

const tempKey = "tmp/0123456789abcdef01234567";

describe("comprovante do envio direto", () => {
  it("vale para a mesma conta dentro do prazo", () => {
    const now = 1_800_000_000_000;
    const ticket = signDirectUpload(tempKey, 7, now);
    expect(ticket.expires).toBe(now + DIRECT_UPLOAD_TTL_SECONDS * 1000);
    expect(verifyDirectUpload({ tempKey, ...ticket }, 7, now + 60_000)).toBe(true);
  });

  it("não vale para outra conta, outra chave, comprovante alterado ou fora do prazo", () => {
    const now = 1_800_000_000_000;
    const ticket = signDirectUpload(tempKey, 7, now);
    expect(verifyDirectUpload({ tempKey, ...ticket }, 8, now)).toBe(false);
    expect(verifyDirectUpload({ tempKey: "tmp/ffffffffffffffffffffffff", ...ticket }, 7, now)).toBe(false);
    expect(verifyDirectUpload({ tempKey, expires: ticket.expires + 1, token: ticket.token }, 7, now)).toBe(false);
    expect(verifyDirectUpload({ tempKey, expires: ticket.expires, token: ticket.token.slice(0, -1) + "A" }, 7, now)).toBe(false);
    expect(verifyDirectUpload({ tempKey, ...ticket }, 7, ticket.expires + 6 * 60_000)).toBe(false);
  });

  it("só aceita chaves temporárias", () => {
    const ticket = signDirectUpload("pub/2026/12/0123456789abcdef01234567.webp", 7);
    expect(verifyDirectUpload({ tempKey: "pub/2026/12/0123456789abcdef01234567.webp", ...ticket }, 7)).toBe(false);
  });
});
