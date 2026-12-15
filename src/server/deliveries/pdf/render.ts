import "server-only";
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import type { DeliveryPdfData } from "@/lib/deliveries";
import { DeliveryDocument } from "./document";

/** Gera o PDF da entrega a partir da visão pública (`toDeliveryPdfData`). */
export function renderDeliveryPdf(delivery: DeliveryPdfData, brandName: string): Promise<Buffer> {
  return renderToBuffer(createElement(DeliveryDocument, { delivery, brandName }) as Parameters<typeof renderToBuffer>[0]);
}
