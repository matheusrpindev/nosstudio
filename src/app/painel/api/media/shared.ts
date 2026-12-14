import { logAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth";
import type { Media } from "@/db/schema";
import { FILE_MAX_BYTES, IMAGE_MAX_BYTES, VIDEO_MAX_BYTES } from "@/server/media/process";
import { StorageError } from "@/server/media/storage";

/** Regras comuns aos dois jeitos de enviar (multipart pelo servidor ou direto ao armazenamento). */
export type UploadKind = "image" | "video";

/** Só arquivo público pode ser vídeo; arquivo público sem `kind: "video"` é sempre imagem. */
export function uploadKind(visibility: "public" | "private", kind: unknown): UploadKind {
  return visibility === "public" && kind === "video" ? "video" : "image";
}

/** Mensagem de "grande demais" (ou null quando cabe). Arquivo público que não é vídeo é sempre imagem. */
export function sizeError(kind: UploadKind, visibility: "public" | "private", size: number): string | null {
  if (kind === "video") return size > VIDEO_MAX_BYTES ? "Vídeo grande demais (máximo de 30 MB)." : null;
  if (visibility === "public") return size > IMAGE_MAX_BYTES ? "Imagem grande demais (máximo de 40 MB). Exporte uma cópia menor e envie de novo." : null;
  return size > FILE_MAX_BYTES ? "Arquivo grande demais (máximo de 25 MB)." : null;
}

export async function auditUpload(user: CurrentUser, row: Media, kind: UploadKind) {
  await logAudit({
    user,
    action: "upload",
    entity: "media",
    entityId: row.id,
    summary: `Enviou um arquivo ${row.visibility === "public" ? (kind === "video" ? "público (vídeo)" : "público (imagem)") : "privado"}`,
  });
}

/**
 * Mensagem para uma falha inesperada no envio: diz EM QUE PARTE falhou (armazenamento, disco ou processamento) com
 * um código curto, sem expor detalhe interno — o erro completo fica no registro do servidor (`console.error`).
 */
export function failureMessage(error: unknown, what: string): string {
  return `${what}: ${failureReason(error)}. Tente de novo; se continuar, avise quem cuida do site.`;
}

function failureReason(error: unknown): string {
  if (error instanceof StorageError) {
    return error.status === 401 || error.status === 403
      ? `o armazenamento de arquivos recusou as chaves de acesso (código ${error.status})`
      : `o armazenamento de arquivos respondeu com erro (código ${error.status})`;
  }
  const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : "";
  if (["EROFS", "EACCES", "EPERM", "ENOSPC", "ENOENT"].includes(code)) return `o servidor não conseguiu gravar o arquivo em disco (código ${code})`;
  const name = error instanceof Error ? error.name : "desconhecido";
  return `erro interno ao processar (código ${code || name})`;
}
