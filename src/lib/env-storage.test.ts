import { describe, expect, it } from "vitest";
import { storageOrigin } from "./env";

describe("storageOrigin", () => {
  it("monta a origem do R2 a partir do id da conta", () => {
    expect(storageOrigin({ R2_ACCOUNT_ID: "0123456789ABCDEF0123456789abcdef" })).toBe("https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
  });
  it("endpoint alternativo vence; id inválido ou ausente = sem origem", () => {
    expect(storageOrigin({ R2_ENDPOINT: "http://127.0.0.1:9000/", R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef" })).toBe("http://127.0.0.1:9000");
    expect(storageOrigin({ R2_ACCOUNT_ID: "nao-e-um-id" })).toBeNull();
    expect(storageOrigin({})).toBeNull();
  });
});
