/**
 * Entregas ("Feito por NÓS") — regras puras, sem banco: modelos, validação, status e o que vai para a página
 * pública. Servem no servidor e no cliente.
 *
 * REGRA DE OURO: a página `/entrega/<token>` recebe SÓ o que sai de `toPublicDelivery`. Notas internas, nome
 * interno, ids, cliente/projeto vinculados, contadores e a avaliação nunca entram nesse objeto.
 */
import "@/lib/zod-setup";
import { z } from "zod";
import type { Delivery, DeliveryBlock, DeliveryItem } from "@/db/schema";
import {
  DELIVERY_BLOCK_KINDS,
  DELIVERY_ITEM_KINDS,
  DELIVERY_STATUSES,
  DELIVERY_TEMPLATES,
  type DeliveryBlockKind,
  type DeliveryItemKind,
  type DeliveryStatus,
  type DeliveryTemplate,
} from "@/lib/domain";
import { safeUrl } from "@/lib/format";
import type { PublicImage } from "@/lib/media";

export const DELIVERY_LIMITS = { blocks: 12, items: 12, title: 160, greeting: 160, text: 4000, label: 80, url: 600, signature: 120 } as const;

// ------------------------------------------------------------------ modelos
type TemplateSpec = {
  blocks: { kind: DeliveryBlockKind; title: string }[];
  items: { kind: DeliveryItemKind; label: string }[];
};

const THANKS = { kind: "agradecimento", title: "Obrigado por criar com a gente" } as const;

/**
 * Estrutura inicial de cada modelo: só títulos de bloco e rótulos de botão, SEM texto. Os textos são escritos
 * para cada cliente (nada de conteúdo copiado de outra entrega).
 */
export const DELIVERY_TEMPLATE_SPECS: Record<DeliveryTemplate, TemplateSpec> = {
  video: {
    blocks: [{ kind: "sobre", title: "Sobre o vídeo" }, { kind: "orientacoes", title: "Como publicar" }, { kind: "convite", title: "Vamos publicar juntos?" }, THANKS],
    items: [
      { kind: "video", label: "Assistir ao vídeo" },
      { kind: "baixar", label: "Baixar capa" },
      { kind: "copiar", label: "Copiar legenda" },
      { kind: "pasta", label: "Abrir pasta completa" },
    ],
  },
  fotografia: {
    blocks: [{ kind: "sobre", title: "Sobre o ensaio" }, { kind: "bastidores", title: "Bastidores" }, { kind: "orientacoes", title: "Como usar as fotos" }, THANKS],
    items: [{ kind: "pasta", label: "Abrir galeria completa" }, { kind: "baixar", label: "Baixar seleção" }],
  },
  casamento: {
    blocks: [{ kind: "sobre", title: "Sobre o grande dia" }, { kind: "bastidores", title: "Bastidores" }, { kind: "orientacoes", title: "Como guardar e compartilhar" }, THANKS],
    items: [{ kind: "video", label: "Assistir ao filme" }, { kind: "pasta", label: "Abrir galeria de fotos" }],
  },
  evento: {
    blocks: [{ kind: "sobre", title: "Sobre a cobertura" }, { kind: "bastidores", title: "Bastidores" }, { kind: "orientacoes", title: "Como usar o material" }, THANKS],
    items: [{ kind: "video", label: "Assistir ao vídeo" }, { kind: "pasta", label: "Abrir pasta completa" }],
  },
  storymaker: {
    blocks: [{ kind: "sobre", title: "Sobre a cobertura" }, { kind: "orientacoes", title: "Como publicar" }, THANKS],
    items: [{ kind: "pasta", label: "Abrir stories" }, { kind: "copiar", label: "Copiar legenda" }],
  },
  identidade_visual: {
    blocks: [{ kind: "sobre", title: "Sobre a identidade" }, { kind: "orientacoes", title: "Como usar a marca" }, THANKS],
    items: [{ kind: "baixar", label: "Baixar manual da marca" }, { kind: "pasta", label: "Abrir arquivos da marca" }],
  },
  design: {
    blocks: [{ kind: "sobre", title: "Sobre as peças" }, { kind: "orientacoes", title: "Como usar" }, THANKS],
    items: [{ kind: "pasta", label: "Abrir pasta completa" }, { kind: "copiar", label: "Copiar legenda" }],
  },
  livre: { blocks: [], items: [] },
};

/** Blocos e materiais em branco de um modelo (`newId` gera os ids estáveis de cada linha). */
export function templateStructure(template: DeliveryTemplate, newId: () => string): { blocks: DeliveryBlock[]; items: DeliveryItem[] } {
  const spec = DELIVERY_TEMPLATE_SPECS[template];
  return {
    blocks: spec.blocks.map((block) => ({ id: newId(), kind: block.kind, title: block.title, text: "" })),
    items: spec.items.map((item) => ({ id: newId(), kind: item.kind, label: item.label, url: "", text: "" })),
  };
}

/**
 * Duplicar a ESTRUTURA de uma entrega: mesmos blocos e botões, na mesma ordem, com títulos e rótulos — sem
 * textos, links, capa, validade, cliente ou qualquer dado da entrega de origem.
 */
export function duplicateStructure(source: Pick<Delivery, "blocks" | "items">, newId: () => string): { blocks: DeliveryBlock[]; items: DeliveryItem[] } {
  return {
    blocks: source.blocks.map((block) => ({ id: newId(), kind: block.kind, title: block.title, text: "" })),
    items: source.items.map((item) => ({ id: newId(), kind: item.kind, label: item.label, url: "", text: "" })),
  };
}

// ---------------------------------------------------------------- validação
const rowId = z.string().trim().regex(/^[A-Za-z0-9_-]{4,40}$/);
const short = (max: number) => z.string().trim().max(max, `Máximo de ${max} caracteres.`);

export const deliveryBlocksSchema = z
  .array(z.object({ id: rowId, kind: z.enum(DELIVERY_BLOCK_KINDS), title: short(DELIVERY_LIMITS.title), text: short(DELIVERY_LIMITS.text) }))
  .max(DELIVERY_LIMITS.blocks, `No máximo ${DELIVERY_LIMITS.blocks} blocos.`)
  .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, "Blocos repetidos. Recarregue a página.");

export const deliveryItemsSchema = z
  .array(
    z
      .object({ id: rowId, kind: z.enum(DELIVERY_ITEM_KINDS), label: short(DELIVERY_LIMITS.label), url: short(DELIVERY_LIMITS.url), text: short(DELIVERY_LIMITS.text) })
      // link digitado sem "https://" é completado; o que não for http(s) é recusado
      .transform((item) => ({ ...item, url: item.kind === "copiar" ? "" : item.url, text: item.kind === "copiar" ? item.text : "" }))
      .refine((item) => item.url === "" || safeUrl(item.url) !== "", { error: "Link inválido: use um endereço que comece com https://", path: ["url"] }),
  )
  .max(DELIVERY_LIMITS.items, `No máximo ${DELIVERY_LIMITS.items} materiais.`)
  .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, "Materiais repetidos. Recarregue a página.");

// ------------------------------------------------------------------- status
/** O status que vale HOJE: `publicado` com a validade vencida aparece (e se comporta) como `expirado`. */
export function effectiveDeliveryStatus(delivery: Pick<Delivery, "status" | "expiresAt">, today: string): DeliveryStatus {
  if (delivery.status === "publicado" && delivery.expiresAt && delivery.expiresAt < today) return "expirado";
  return delivery.status;
}

/** O link abre para o cliente? Só publicada e dentro da validade. */
export function isDeliveryLive(delivery: Pick<Delivery, "status" | "expiresAt">, today: string): boolean {
  return effectiveDeliveryStatus(delivery, today) === "publicado";
}

/** Para onde o status pode ir a partir de cada um (o painel só oferece estes botões; o servidor confere). */
export const DELIVERY_TRANSITIONS: Record<Exclude<DeliveryStatus, "expirado">, readonly DeliveryStatus[]> = {
  rascunho: ["revisao", "aprovado"],
  revisao: ["rascunho", "aprovado"],
  aprovado: ["rascunho", "publicado"],
  publicado: ["revogado"],
  revogado: ["rascunho"],
};

export function canChangeDeliveryStatus(from: DeliveryStatus, to: DeliveryStatus): boolean {
  // expirado é um publicado vencido: sai dele revogando (ou mudando a validade no formulário)
  const origin = from === "expirado" ? "publicado" : from;
  return DELIVERY_TRANSITIONS[origin].includes(to);
}

export const isDeliveryStatus = (value: unknown): value is DeliveryStatus => (DELIVERY_STATUSES as readonly unknown[]).includes(value);
export const isDeliveryTemplate = (value: unknown): value is DeliveryTemplate => (DELIVERY_TEMPLATES as readonly unknown[]).includes(value);

/** O que falta para publicar (lista vazia = pode). */
export function deliveryPublishBlockers(delivery: Pick<Delivery, "title" | "clientId" | "blocks" | "items" | "expiresAt">, today: string): string[] {
  const blockers: string[] = [];
  if (!delivery.clientId) blockers.push("Escolha o cliente.");
  if (!delivery.title.trim()) blockers.push("Preencha o título.");
  const publicItems = delivery.items.filter(isItemFilled);
  const publicBlocks = delivery.blocks.filter((block) => block.text.trim());
  if (publicItems.length === 0 && publicBlocks.length === 0) blockers.push("Preencha pelo menos um material (com link ou texto) ou um bloco de texto.");
  if (delivery.expiresAt && delivery.expiresAt < today) blockers.push("A validade já passou: mude a data ou deixe sem validade.");
  return blockers;
}

// ---------------------------------------------------------- página pública
const isItemFilled = (item: DeliveryItem) => Boolean(item.label.trim()) && (item.kind === "copiar" ? Boolean(item.text.trim()) : safeUrl(item.url) !== "");

export type PublicDeliveryItem = { id: string; kind: DeliveryItemKind; label: string; url: string; text: string };
export type PublicDelivery = {
  title: string;
  greeting: string;
  cover: PublicImage | null;
  /** Botão principal (o primeiro material de vídeo), fora da lista de materiais. */
  primary: PublicDeliveryItem | null;
  items: PublicDeliveryItem[];
  blocks: { id: string; kind: DeliveryBlockKind; title: string; text: string }[];
  signature: string;
  /** O cliente já avaliou? (não devolve a nota nem o texto) */
  feedbackSent: boolean;
};

/**
 * ÚNICA porta de saída para a página pública. Campo vazio não vai (bloco sem texto, material sem link/legenda);
 * links passam por `safeUrl`.
 */
export function toPublicDelivery(delivery: Delivery, cover: PublicImage | null): PublicDelivery {
  const items: PublicDeliveryItem[] = delivery.items.filter(isItemFilled).map((item) => ({
    id: item.id,
    kind: item.kind,
    label: item.label.trim(),
    url: item.kind === "copiar" ? "" : safeUrl(item.url),
    text: item.kind === "copiar" ? item.text.trim() : "",
  }));
  const primary = items.find((item) => item.kind === "video") ?? null;
  return {
    title: delivery.title.trim(),
    greeting: delivery.greeting.trim(),
    cover,
    primary,
    items: items.filter((item) => item !== primary),
    blocks: delivery.blocks.filter((block) => block.text.trim()).map((block) => ({ id: block.id, kind: block.kind, title: block.title.trim(), text: block.text.trim() })),
    signature: delivery.signature.trim(),
    feedbackSent: delivery.feedbackAt !== null,
  };
}

/** Caminho público de uma entrega. */
export const deliveryPath = (token: string) => `/entrega/${token}`;

/** Mensagem pronta para o WhatsApp, com o link da entrega. */
export function deliveryWhatsAppMessage(delivery: Pick<Delivery, "title" | "greeting">, url: string): string {
  const opening = delivery.greeting.trim() || delivery.title.trim() || "Sua entrega está pronta!";
  return `${opening}\n\nPreparamos uma página com tudo o que você precisa:\n${url}\n\nQualquer dúvida, é só chamar.`;
}

// ---------------------------------------------------------------------- PDF
/**
 * O que o PDF da entrega mostra. Sai da visão pública (`toPublicDelivery`), e de propósito leva só os NOMES
 * dos materiais: o único endereço do PDF é o da página da entrega. Assim, revogar ou deixar a página vencer
 * também "desliga" o PDF que já foi enviado — ele nunca aponta direto para o Drive nem para um arquivo.
 */
export type DeliveryPdfData = {
  greeting: string;
  title: string;
  /** Textos da página, na ordem (mensagem pessoal, convite, agradecimento…). */
  blocks: { title: string; text: string }[];
  /** Nomes dos materiais que a pessoa encontra na página. */
  materials: string[];
  signature: string;
  url: string;
  /** Validade (YYYY-MM-DD) ou null. */
  expiresAt: string | null;
};

export function toDeliveryPdfData(publicDelivery: PublicDelivery, url: string, expiresAt: string | null): DeliveryPdfData {
  return {
    greeting: publicDelivery.greeting,
    title: publicDelivery.title,
    blocks: publicDelivery.blocks.map((block) => ({ title: block.title, text: block.text })),
    materials: [publicDelivery.primary, ...publicDelivery.items].filter((item) => item !== null).map((item) => item.label),
    signature: publicDelivery.signature,
    url,
    expiresAt,
  };
}

/** Nome do arquivo do PDF: `entrega-reels-de-dezembro.pdf`. */
export function deliveryPdfFileName(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .toLowerCase();
  return `entrega${slug ? `-${slug}` : ""}.pdf`;
}

// ---------------------------------------------------------------- avaliação
export const deliveryFeedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  text: z.string().trim().max(1500),
  allowTestimonial: z.boolean(),
  allowPortfolio: z.boolean(),
});
