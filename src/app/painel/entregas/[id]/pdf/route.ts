import { logAudit } from "@/lib/audit";
import { authorizePermission } from "@/lib/auth";
import { deliveryPath, deliveryPdfFileName, toDeliveryPdfData, toPublicDelivery } from "@/lib/deliveries";
import { env } from "@/lib/env";
import { getDelivery } from "@/server/deliveries/admin";
import { renderDeliveryPdf } from "@/server/deliveries/pdf/render";
import { getSiteContentForEdit } from "@/server/site/content";

/**
 * PDF clicável da entrega (um cartão com o botão para a página). Exige "ver" em Projetos no módulo inteiro — o
 * mesmo de quem enxerga o link na tela da entrega. O PDF sai da visão pública e só aponta para `/entrega/<token>`:
 * nada de nome interno, notas, contadores ou link direto de arquivo.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await authorizePermission("projetos", "ver");
  if (user instanceof Response) return user;

  const id = Number((await context.params).id);
  const delivery = Number.isInteger(id) && id > 0 ? await getDelivery(id) : null;
  if (!delivery) return new Response("Entrega não encontrada", { status: 404 });

  const general = await getSiteContentForEdit("general");
  const data = toDeliveryPdfData(toPublicDelivery(delivery, null), `${env.siteUrl}${deliveryPath(delivery.token)}`, delivery.expiresAt);
  const pdf = await renderDeliveryPdf(data, general.brandName);
  await logAudit({ user, action: "pdf", entity: "delivery", entityId: id, summary: `Gerou o PDF da entrega "${delivery.name}"` });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(pdf.length),
      "Content-Disposition": `attachment; filename="${deliveryPdfFileName(delivery.name)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
