import { z } from "zod";
import { createMedia, MediaError, toMediaValue } from "@/server/media";
import { verifyDirectUpload } from "@/server/media/direct-upload";
import { storage } from "@/server/media/storage";
import { authorize, json } from "../../guard";
import { auditUpload, failureMessage, sizeError, uploadKind } from "../../shared";

const schema = z.object({
  tempKey: z.string().max(40),
  expires: z.number().int(),
  token: z.string().max(100),
  name: z.string().max(300),
  visibility: z.enum(["public", "private"]),
  kind: z.enum(["image", "video"]).optional(),
  alt: z.string().max(1000).optional(),
});

/**
 * Passo 2 do envio direto: confere o comprovante do passo 1, lê o arquivo temporário do bucket e passa pelo MESMO
 * pipeline do envio comum (`createMedia`: tipo conferido pelos bytes, imagem reencodada, nome aleatório). O
 * temporário é apagado em qualquer desfecho (os esquecidos somem pela regra de ciclo de vida do bucket).
 */
export async function POST(request: Request) {
  const user = await authorize(request);
  if (user instanceof Response) return user;
  const direct = storage.direct;
  if (!direct) return json({ error: "Envio direto indisponível." }, 404);

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Requisição inválida." }, 400);
  const input = parsed.data;
  if (!verifyDirectUpload(input, user.id)) return json({ error: "O envio expirou. Escolha o arquivo de novo." }, 400);

  const kind = uploadKind(input.visibility, input.kind);
  try {
    const size = await direct.size(input.tempKey);
    if (size === null) return json({ error: "O arquivo não chegou ao armazenamento. Tente de novo." }, 400);
    if (size === 0) return json({ error: "Selecione um arquivo para enviar." }, 400);
    const tooBig = sizeError(kind, input.visibility, size);
    if (tooBig) return json({ error: tooBig }, 413);

    const row = await createMedia({
      buffer: await direct.read(input.tempKey),
      originalName: input.name,
      visibility: input.visibility,
      kind,
      alt: input.alt ?? "",
      userId: user.id,
    });
    await auditUpload(user, row, kind);
    return json({ media: toMediaValue(row) }, 201);
  } catch (error) {
    if (error instanceof MediaError) return json({ error: error.message }, error.status);
    console.error("[media] falha ao concluir envio direto", error);
    return json({ error: failureMessage(error, "Não foi possível salvar o arquivo") }, 500);
  } finally {
    await direct.discard(input.tempKey).catch(() => undefined);
  }
}
