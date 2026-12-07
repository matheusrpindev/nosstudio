import { describe, expect, it } from "vitest";
import { StorageError } from "@/server/media/storage";
import { failureMessage } from "./shared";

describe("failureMessage — a falha de envio diz em que parte parou", () => {
  it("chaves recusadas pelo armazenamento", () => {
    const message = failureMessage(new StorageError(403, "HEAD"), "Não foi possível salvar o arquivo");
    expect(message).toContain("Não foi possível salvar o arquivo: o armazenamento de arquivos recusou as chaves de acesso (código 403)");
  });

  it("outro erro do armazenamento leva o código", () => {
    expect(failureMessage(new StorageError(500, "PUT"), "Não foi possível salvar o arquivo")).toContain("respondeu com erro (código 500)");
  });

  it("disco sem permissão de escrita (hospedagem sem armazenamento externo)", () => {
    const error = Object.assign(new Error("EROFS: read-only file system, mkdir '/var/task/data'"), { code: "EROFS" });
    const message = failureMessage(error, "Não foi possível salvar o arquivo");
    expect(message).toContain("não conseguiu gravar o arquivo em disco (código EROFS)");
    expect(message).not.toContain("/var/task");
  });

  it("erro qualquer: só o nome, nunca o texto interno", () => {
    const message = failureMessage(new TypeError("fetch failed: https://conta.r2.exemplo/segredo"), "Não foi possível preparar o envio");
    expect(message).toContain("Não foi possível preparar o envio: erro interno ao processar (código TypeError)");
    expect(message).not.toContain("segredo");
  });
});
