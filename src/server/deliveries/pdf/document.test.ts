import { describe, expect, it } from "vitest";
import type { Delivery } from "@/db/schema";
import { deliveryPdfFileName, toDeliveryPdfData, toPublicDelivery } from "@/lib/deliveries";
import { renderDeliveryPdf } from "./render";

const delivery = {
  id: 7,
  token: "tokendaentrega0000000001",
  name: "INTERNO — Reels de dezembro",
  title: "Seu Reels está pronto!",
  greeting: "Oi, tudo bem?",
  signature: "Equipe do estúdio",
  internalNotes: "NOTA-SECRETA cobrar a segunda parcela",
  expiresAt: "2027-01-31",
  feedbackAt: null,
  blocks: [
    { id: "b1", kind: "sobre", title: "Sobre o trabalho", text: "Gravamos em uma tarde.\n\n- Corte vertical\n- Legenda pronta" },
    { id: "b2", kind: "convite", title: "Convite", text: "" },
  ],
  items: [
    { id: "i1", kind: "video", label: "Assistir ao vídeo", url: "https://drive.example.com/arquivo-direto", text: "" },
    { id: "i2", kind: "copiar", label: "Copiar legenda", url: "", text: "LEGENDA-COMPLETA do post" },
  ],
} as unknown as Delivery;

const url = "https://site.example.com/entrega/tokendaentrega0000000001";

describe("PDF da entrega", () => {
  const data = toDeliveryPdfData(toPublicDelivery(delivery, null), url, delivery.expiresAt);

  it("leva só a visão pública: nomes dos materiais, nunca os links diretos, a legenda ou dados internos", () => {
    expect(data.materials).toEqual(["Assistir ao vídeo", "Copiar legenda"]);
    expect(data.blocks).toEqual([{ title: "Sobre o trabalho", text: "Gravamos em uma tarde.\n\n- Corte vertical\n- Legenda pronta" }]);
    const serialized = JSON.stringify(data);
    for (const secret of ["drive.example.com", "LEGENDA-COMPLETA", "NOTA-SECRETA", "INTERNO"]) expect(serialized).not.toContain(secret);
    expect(data.url).toBe(url);
  });

  it("renderiza um PDF cujo único endereço é o da página da entrega", async () => {
    const pdf = await renderDeliveryPdf(data, "Estúdio");
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const uris = [...pdf.toString("latin1").matchAll(/\/URI \(([^)]*)\)/g)].map((match) => match[1]);
    expect(uris.length).toBeGreaterThan(0);
    expect(new Set(uris)).toEqual(new Set([url]));
  });

  it("nome do arquivo sem acento nem espaço", () => {
    expect(deliveryPdfFileName("Reels de dezembro — Ação")).toBe("entrega-reels-de-dezembro-acao.pdf");
    expect(deliveryPdfFileName("")).toBe("entrega.pdf");
  });
});
