import { z } from "zod";
import { signDirectUpload, DIRECT_UPLOAD_TTL_SECONDS } from "@/server/media/direct-upload";
import { storage } from "@/server/media/storage";
import { authorize, json } from "../guard";
import { failureMessage, sizeError, uploadKind } from "../shared";

const schema = z.object({
  size: z.number().int().positive(),
  visibility: z.enum(["public", "private"]),
  kind: z.enum(["image", "video"]).optional(),
});

/**
 * Passo 1 do envio direto: reserva uma chave temporária no armazenamento externo e devolve a URL assinada para o
 * navegador enviar o arquivo (PUT). Sem armazenamento externo responde `{ direct: false }` e o painel usa o envio
 * por multipart (POST /painel/api/media). Passo 2: ./complete.
 */
export async function POST(request: Request) {
  const user = await authorize(request);
  if (user instanceof Response) return user;
  if (!storage.direct) return json({ direct: false });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Requisição inválida." }, 400);
  const tooBig = sizeError(uploadKind(parsed.data.visibility, parsed.data.kind), parsed.data.visibility, parsed.data.size);
  if (tooBig) return json({ error: tooBig }, 413);

  try {
    const { tempKey, url } = await storage.direct.create(DIRECT_UPLOAD_TTL_SECONDS);
    return json({ direct: true, url, tempKey, ...signDirectUpload(tempKey, user.id) });
  } catch (error) {
    console.error("[media] falha ao preparar envio direto", error);
    return json({ error: failureMessage(error, "Não foi possível preparar o envio") }, 500);
  }
}
