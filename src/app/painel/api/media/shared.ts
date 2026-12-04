import { logAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth";
import type { Media } from "@/db/schema";
import { FILE_MAX_BYTES, VIDEO_MAX_BYTES } from "@/server/media/process";

/** Regras comuns aos dois jeitos de enviar (multipart pelo servidor ou direto ao armazenamento). */
export type UploadKind = "image" | "video";

/** Só arquivo público pode ser vídeo; arquivo público sem `kind: "video"` é sempre imagem. */
export function uploadKind(visibility: "public" | "private", kind: unknown): UploadKind {
  return visibility === "public" && kind === "video" ? "video" : "image";
}

/** Mensagem de "grande demais" (ou null quando cabe). */
export function sizeError(kind: UploadKind, size: number): string | null {
  if (kind === "video") return size > VIDEO_MAX_BYTES ? "Vídeo grande demais (máximo de 30 MB)." : null;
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
