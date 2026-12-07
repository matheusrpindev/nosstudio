/**
 * Armazenamento físico dos uploads. Duas implementações, escolhidas pelas variáveis de ambiente:
 * - Cloudflare R2 (`R2_*` preenchidas; obrigatório em hospedagem sem disco próprio, como o Netlify): a rota /media
 *   confere o acesso e REDIRECIONA para uma URL assinada e temporária do bucket (o arquivo não passa pelo servidor),
 *   e o painel envia arquivos direto ao bucket (`direct`), porque funções do Netlify não recebem corpos grandes.
 * - Disco local em UPLOAD_DIR (desenvolvimento, Docker): precisa ser um volume persistente em produção.
 */
import "server-only";
import { AwsClient } from "aws4fetch";
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { env, r2Configured } from "@/lib/env";

/**
 * Formato único das chaves: `<pub|priv>/<ano>/<mês>/<24 hex aleatórios>[-<largura>].<ext>`.
 * Tudo que não casar com isto é recusado antes de tocar o disco (bloqueia path traversal por construção).
 */
export const STORAGE_KEY_RE = /^(pub|priv)\/\d{4}\/(0[1-9]|1[0-2])\/[a-f0-9]{24}(-\d{2,4})?\.[a-z0-9]{2,5}$/;

export function isValidStorageKey(key: string): boolean {
  return typeof key === "string" && key.length <= 80 && STORAGE_KEY_RE.test(key);
}

/** Chave da versão principal a partir de uma chave de variante (`…-960.webp` → `….webp`). */
export function mainKeyOf(key: string): string {
  return key.replace(/-\d{2,4}(\.[a-z0-9]{2,5})$/, "$1");
}

/** Envios temporários, feitos pelo navegador direto no armazenamento: chave `tmp/<24 hex>`. */
export const TEMP_KEY_RE = /^tmp\/[a-f0-9]{24}$/;

export interface DirectUploads {
  /** Reserva uma chave temporária e devolve a URL assinada (PUT) para o navegador enviar o arquivo. */
  create(expiresInSeconds: number): Promise<{ tempKey: string; url: string }>;
  /** Tamanho do envio temporário (null = não existe). */
  size(tempKey: string): Promise<number | null>;
  read(tempKey: string): Promise<Buffer>;
  discard(tempKey: string): Promise<void>;
}

export type SignedGetOptions = {
  expiresInSeconds: number;
  contentType?: string;
  /** Valor pronto do Content-Disposition (download de arquivo privado com o nome original). */
  disposition?: string;
};

export interface MediaStorage {
  put(key: string, data: Buffer): Promise<void>;
  stat(key: string): Promise<{ size: number; mtimeMs: number } | null>;
  /** `range`: só o trecho pedido, com `end` inclusivo (respostas 206 de /media). */
  stream(key: string, range?: { start: number; end: number }): Promise<ReadableStream<Uint8Array>>;
  delete(key: string): Promise<void>;
  /** Só armazenamento externo: URL temporária para o navegador baixar direto (a rota /media redireciona). */
  signedGetUrl?(key: string, options: SignedGetOptions): Promise<string>;
  /** Só armazenamento externo: envio direto do navegador (ver /painel/api/media/upload). */
  direct?: DirectUploads;
}

class LocalDiskStorage implements MediaStorage {
  private root = path.resolve(env.uploadDir);

  private resolve(key: string): string {
    if (!isValidStorageKey(key)) throw new Error("Chave de armazenamento inválida.");
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Chave de armazenamento inválida.");
    return full;
  }

  async put(key: string, data: Buffer) {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    // "wx": nunca sobrescreve — chaves são aleatórias e únicas.
    await writeFile(full, data, { flag: "wx", mode: 0o640 });
  }

  async stat(key: string) {
    try {
      const info = await stat(this.resolve(key));
      return info.isFile() ? { size: info.size, mtimeMs: info.mtimeMs } : null;
    } catch {
      return null;
    }
  }

  async stream(key: string, range?: { start: number; end: number }) {
    return Readable.toWeb(createReadStream(this.resolve(key), range)) as ReadableStream<Uint8Array>;
  }

  async delete(key: string) {
    await rm(this.resolve(key), { force: true });
  }
}

/** Resposta de erro do armazenamento externo: guarda o código HTTP para a mensagem dizer o que houve. */
export class StorageError extends Error {
  constructor(
    public status: number,
    method: string,
  ) {
    super(`Armazenamento respondeu ${status} (${method}).`);
  }
}

/** Cloudflare R2 pela API compatível com S3 (assinatura AWS v4 via aws4fetch, sem SDK pesado). */
export class R2Storage implements MediaStorage {
  private client: AwsClient;
  private base: string;

  constructor(config: { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string; endpoint?: string }) {
    this.client = new AwsClient({ accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey, service: "s3", region: "auto" });
    const endpoint = config.endpoint || `https://${config.accountId}.r2.cloudflarestorage.com`;
    this.base = `${endpoint}/${encodeURIComponent(config.bucket)}`;
  }

  private url(key: string, temp = false): string {
    if (temp ? !TEMP_KEY_RE.test(key) : !isValidStorageKey(key)) throw new Error("Chave de armazenamento inválida.");
    return `${this.base}/${key}`;
  }

  private async request(url: string, init: RequestInit & { allow404?: boolean } = {}): Promise<Response> {
    const { allow404, ...rest } = init;
    // Assina e chama `fetch` com URL + opções, NUNCA com um objeto `Request`: o `fetch` do Next refaz todo `Request`
    // de entrada com o corpo em fluxo, que sai sem `Content-Length`, e o R2 recusa gravação assim (411).
    const signed = await this.client.sign(url, rest);
    const send = () => fetch(signed.url, { ...rest, headers: signed.headers });
    let response = await send();
    // falha passageira do armazenamento (5xx/429): mais duas tentativas, com uma pausa curta
    for (let attempt = 1; attempt <= 2 && (response.status >= 500 || response.status === 429); attempt++) {
      await response.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
      response = await send();
    }
    if (!response.ok && !(allow404 && response.status === 404)) {
      await response.body?.cancel();
      throw new StorageError(response.status, rest.method ?? "GET");
    }
    return response;
  }

  async put(key: string, data: Buffer) {
    await this.request(this.url(key), { method: "PUT", body: new Uint8Array(data) });
  }

  private async head(url: string) {
    const response = await this.request(url, { method: "HEAD", allow404: true });
    if (response.status === 404) return null;
    const size = Number(response.headers.get("content-length"));
    const modified = Date.parse(response.headers.get("last-modified") ?? "");
    return Number.isFinite(size) ? { size, mtimeMs: Number.isFinite(modified) ? modified : 0 } : null;
  }

  stat(key: string) {
    return this.head(this.url(key));
  }

  async stream(key: string, range?: { start: number; end: number }) {
    const response = await this.request(this.url(key), range ? { headers: { Range: `bytes=${range.start}-${range.end}` } } : {});
    if (!response.body) throw new Error("Armazenamento respondeu sem conteúdo.");
    return response.body as ReadableStream<Uint8Array>;
  }

  async delete(key: string) {
    await this.request(this.url(key), { method: "DELETE", allow404: true });
  }

  private async presign(url: string, method: "GET" | "PUT", expiresInSeconds: number, params: Record<string, string> = {}) {
    const target = new URL(url);
    target.searchParams.set("X-Amz-Expires", String(Math.max(1, Math.min(604_800, Math.round(expiresInSeconds)))));
    for (const [name, value] of Object.entries(params)) target.searchParams.set(name, value);
    const signed = await this.client.sign(target.toString(), { method, aws: { signQuery: true } });
    return signed.url;
  }

  signedGetUrl(key: string, options: SignedGetOptions) {
    const params: Record<string, string> = {};
    if (options.contentType) params["response-content-type"] = options.contentType;
    if (options.disposition) params["response-content-disposition"] = options.disposition;
    return this.presign(this.url(key), "GET", options.expiresInSeconds, params);
  }

  direct: DirectUploads = {
    create: async (expiresInSeconds) => {
      const tempKey = `tmp/${randomBytes(12).toString("hex")}`;
      return { tempKey, url: await this.presign(this.url(tempKey, true), "PUT", expiresInSeconds) };
    },
    size: async (tempKey) => (await this.head(this.url(tempKey, true)))?.size ?? null,
    read: async (tempKey) => Buffer.from(await (await this.request(this.url(tempKey, true))).arrayBuffer()),
    discard: async (tempKey) => {
      await this.request(this.url(tempKey, true), { method: "DELETE", allow404: true });
    },
  };
}

export const storage: MediaStorage = r2Configured() ? new R2Storage({ ...env.r2 }) : new LocalDiskStorage();
