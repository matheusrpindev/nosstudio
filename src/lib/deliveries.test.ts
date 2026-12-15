import { describe, expect, it } from "vitest";
import type { Delivery } from "@/db/schema";
import { DELIVERY_TEMPLATES } from "@/lib/domain";
import {
  canChangeDeliveryStatus,
  deliveryBlocksSchema,
  deliveryItemsSchema,
  deliveryPublishBlockers,
  deliveryWhatsAppMessage,
  duplicateStructure,
  effectiveDeliveryStatus,
  isDeliveryLive,
  templateStructure,
  toPublicDelivery,
} from "./deliveries";

let n = 0;
const newId = () => `linha${String(++n).padStart(4, "0")}`;

const delivery = (over: Partial<Delivery> = {}): Delivery => ({
  id: 9,
  token: "segredo-do-link-0123456789",
  clientId: 3,
  projectId: 4,
  template: "video",
  status: "publicado",
  name: "NOME INTERNO",
  title: "Seu Reels está pronto!",
  greeting: "Oi!",
  coverMediaId: null,
  blocks: [
    { id: "b1aaaa", kind: "sobre", title: "Sobre o vídeo", text: "Texto do vídeo." },
    { id: "b2aaaa", kind: "orientacoes", title: "Como publicar", text: "   " },
  ],
  items: [
    { id: "i1aaaa", kind: "baixar", label: "Baixar capa", url: "drive.google.com/capa", text: "" },
    { id: "i2aaaa", kind: "video", label: "Assistir ao vídeo", url: "https://youtu.be/abc", text: "" },
    { id: "i3aaaa", kind: "copiar", label: "Copiar legenda", url: "", text: "Legenda pronta" },
    { id: "i4aaaa", kind: "pasta", label: "Abrir pasta completa", url: "", text: "" },
    { id: "i5aaaa", kind: "link", label: "Perigoso", url: "javascript:alert(1)", text: "" },
  ],
  signature: "Pedro e Laura",
  expiresAt: null,
  internalNotes: "NOTA INTERNA",
  publishedAt: new Date(0),
  viewCount: 7,
  lastViewedAt: new Date(0),
  clicks: { i1aaaa: { count: 2, lastAt: 1 } },
  feedbackRating: 5,
  feedbackText: "TEXTO DA AVALIACAO",
  feedbackAllowTestimonial: true,
  feedbackAllowPortfolio: false,
  feedbackAt: new Date(0),
  createdBy: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...over,
});

describe("entregas", () => {
  it("cada modelo nasce com blocos e botões em branco (sem texto nem link)", () => {
    for (const template of DELIVERY_TEMPLATES) {
      const { blocks, items } = templateStructure(template, newId);
      expect(blocks.every((block) => block.text === "")).toBe(true);
      expect(items.every((item) => item.url === "" && item.text === "")).toBe(true);
      const ids = [...blocks, ...items].map((row) => row.id);
      expect(new Set(ids).size).toBe(ids.length);
      // a estrutura criada passa na validação do formulário
      expect(deliveryBlocksSchema.safeParse(blocks).success, template).toBe(true);
      expect(deliveryItemsSchema.safeParse(items).success, template).toBe(true);
    }
    expect(templateStructure("video", newId).items.map((item) => item.label)).toEqual(["Assistir ao vídeo", "Baixar capa", "Copiar legenda", "Abrir pasta completa"]);
  });

  it("duplicar a estrutura não leva textos, links nem ids da entrega de origem", () => {
    const source = delivery();
    const copy = duplicateStructure(source, newId);
    expect(copy.blocks.map((block) => block.title)).toEqual(source.blocks.map((block) => block.title));
    expect(copy.items.map((item) => item.label)).toEqual(source.items.map((item) => item.label));
    expect(JSON.stringify(copy)).not.toMatch(/Texto do vídeo|youtu|drive|Legenda pronta|b1aaaa|i1aaaa/);
  });

  it("a página pública recebe só o que é do cliente", () => {
    const page = toPublicDelivery(delivery(), null);
    const json = JSON.stringify(page);
    expect(json).not.toMatch(/NOME INTERNO|NOTA INTERNA|TEXTO DA AVALIACAO|segredo-do-link|viewCount|clicks|clientId|projectId/);
    expect(page.feedbackSent).toBe(true);
    // o primeiro vídeo vira o botão principal e sai da lista
    expect(page.primary?.label).toBe("Assistir ao vídeo");
    // material sem link, com link perigoso e bloco sem texto ficam de fora; link sem https:// é completado
    expect(page.items.map((item) => item.label)).toEqual(["Baixar capa", "Copiar legenda"]);
    expect(page.items[0].url).toBe("https://drive.google.com/capa");
    expect(page.items[1]).toMatchObject({ url: "", text: "Legenda pronta" });
    expect(page.blocks.map((block) => block.title)).toEqual(["Sobre o vídeo"]);
  });

  it("o formulário recusa link que não é http(s) e limpa o campo que não vale para o tipo", () => {
    expect(deliveryItemsSchema.safeParse([{ id: "abcd1234", kind: "link", label: "x", url: "javascript:alert(1)", text: "" }]).success).toBe(false);
    const parsed = deliveryItemsSchema.parse([{ id: "abcd1234", kind: "copiar", label: "Copiar", url: "https://x.example", text: "legenda" }]);
    expect(parsed[0]).toMatchObject({ url: "", text: "legenda" });
    expect(deliveryBlocksSchema.safeParse([{ id: "mesmo123", kind: "livre", title: "", text: "" }, { id: "mesmo123", kind: "livre", title: "", text: "" }]).success).toBe(false);
  });

  it("publicada só vale dentro da validade", () => {
    expect(isDeliveryLive({ status: "publicado", expiresAt: null }, "2026-12-15")).toBe(true);
    expect(isDeliveryLive({ status: "publicado", expiresAt: "2026-12-15" }, "2026-12-15")).toBe(true);
    expect(isDeliveryLive({ status: "publicado", expiresAt: "2026-12-14" }, "2026-12-15")).toBe(false);
    expect(effectiveDeliveryStatus({ status: "publicado", expiresAt: "2026-12-14" }, "2026-12-15")).toBe("expirado");
    for (const status of ["rascunho", "revisao", "aprovado", "revogado"] as const) expect(isDeliveryLive({ status, expiresAt: null }, "2026-12-15")).toBe(false);
  });

  it("o caminho dos status: só publica o que foi aprovado; publicado só pode ser revogado", () => {
    expect(canChangeDeliveryStatus("rascunho", "publicado")).toBe(false);
    expect(canChangeDeliveryStatus("revisao", "publicado")).toBe(false);
    expect(canChangeDeliveryStatus("aprovado", "publicado")).toBe(true);
    expect(canChangeDeliveryStatus("publicado", "rascunho")).toBe(false);
    expect(canChangeDeliveryStatus("publicado", "revogado")).toBe(true);
    expect(canChangeDeliveryStatus("expirado", "revogado")).toBe(true);
    expect(canChangeDeliveryStatus("revogado", "rascunho")).toBe(true);
  });

  it("diz o que falta para publicar", () => {
    expect(deliveryPublishBlockers(delivery(), "2026-12-15")).toEqual([]);
    const empty = delivery({ clientId: null, title: " ", blocks: [], items: [], expiresAt: "2026-12-01" });
    expect(deliveryPublishBlockers(empty, "2026-12-15")).toHaveLength(4);
  });

  it("monta a mensagem do WhatsApp com o link", () => {
    const message = deliveryWhatsAppMessage({ title: "Seu Reels está pronto!", greeting: "" }, "https://site.example/entrega/abc");
    expect(message).toContain("Seu Reels está pronto!");
    expect(message).toContain("https://site.example/entrega/abc");
  });
});
