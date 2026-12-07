import { afterEach, describe, expect, it, vi } from "vitest";
import { R2Storage, TEMP_KEY_RE } from "./storage";

const config = { accountId: "0123456789abcdef0123456789abcdef", accessKeyId: "AKIDEXEMPLO", secretAccessKey: "segredo-de-teste", bucket: "nos-media" };
const KEY = "pub/2026/12/0123456789abcdef01234567.webp";

afterEach(() => vi.unstubAllGlobals());

function captureFetch(status = 200, headers: Record<string, string> = {}) {
  const calls: (Request & { rawInput: unknown; rawBody: unknown })[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      calls.push(Object.assign(request, { rawInput: input, rawBody: init?.body }));
      return new Response(status === 200 && request.method === "GET" ? "conteudo" : null, { status, headers });
    }),
  );
  return calls;
}

describe("R2Storage", () => {
  it("grava com PUT assinado no endpoint da conta", async () => {
    const calls = captureFetch();
    await new R2Storage(config).put(KEY, Buffer.from("abc"));
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("PUT");
    expect(calls[0].url).toBe(`https://${config.accountId}.r2.cloudflarestorage.com/nos-media/${KEY}`);
    expect(calls[0].headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXEMPLO\/\d{8}\/auto\/s3\/aws4_request/);
  });

  it("gravação vai como URL + bytes, nunca como objeto Request (o fetch do Next tiraria o Content-Length → 411 no R2)", async () => {
    const calls = captureFetch();
    await new R2Storage(config).put(KEY, Buffer.from("abc"));
    expect(typeof calls[0].rawInput).toBe("string");
    expect(calls[0].rawBody).toBeInstanceOf(Uint8Array);
    expect((calls[0].rawBody as Uint8Array).byteLength).toBe(3);
  });

  it("recusa chave fora do formato antes de qualquer requisição", async () => {
    const calls = captureFetch();
    await expect(new R2Storage(config).put("../segredo.txt", Buffer.from("x"))).rejects.toThrow(/inválida/);
    await expect(new R2Storage(config).direct.read("pub/../x")).rejects.toThrow(/inválida/);
    expect(calls).toHaveLength(0);
  });

  it("stat lê tamanho e data do HEAD; 404 vira null", async () => {
    captureFetch(200, { "content-length": "1234", "last-modified": "Wed, 02 Dec 2026 10:00:00 GMT" });
    expect(await new R2Storage(config).stat(KEY)).toEqual({ size: 1234, mtimeMs: Date.parse("2026-12-02T10:00:00Z") });
    captureFetch(404);
    expect(await new R2Storage(config).stat(KEY)).toBeNull();
  });

  it("erro do armazenamento vira exceção (sem engolir falhas de gravação)", async () => {
    captureFetch(403);
    await expect(new R2Storage(config).put(KEY, Buffer.from("x"))).rejects.toThrow(/403/);
  });

  it("URL de leitura assinada: prazo, tipo e nome do download", async () => {
    const url = new URL(
      await new R2Storage(config).signedGetUrl(KEY, { expiresInSeconds: 300, contentType: "application/pdf", disposition: 'attachment; filename="a.pdf"' }),
    );
    expect(url.pathname).toBe(`/nos-media/${KEY}`);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[a-f0-9]{64}$/);
    expect(url.searchParams.get("response-content-type")).toBe("application/pdf");
    expect(url.searchParams.get("response-content-disposition")).toBe('attachment; filename="a.pdf"');
  });

  it("envio direto: chave tmp/ aleatória e URL de PUT assinada", async () => {
    const storage = new R2Storage(config);
    const first = await storage.direct.create(900);
    const second = await storage.direct.create(900);
    expect(first.tempKey).toMatch(TEMP_KEY_RE);
    expect(first.tempKey).not.toBe(second.tempKey);
    const url = new URL(first.url);
    expect(url.pathname).toBe(`/nos-media/${first.tempKey}`);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
  });

  it("endpoint alternativo (testes com servidor S3 local)", async () => {
    const calls = captureFetch();
    await new R2Storage({ ...config, endpoint: "http://127.0.0.1:9000" }).delete(KEY);
    expect(calls[0].url).toBe(`http://127.0.0.1:9000/nos-media/${KEY}`);
    expect(calls[0].method).toBe("DELETE");
  });
});
