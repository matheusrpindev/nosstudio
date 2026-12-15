/**
 * Enquadramento de uma imagem: qual parte dela aparece quando o espaço do site tem outra proporção.
 *
 * Não corta o arquivo: guarda só a posição (`x`, `y`, de 0 a 100) e a ampliação (`zoom`, de 1 a 3), uma para o
 * computador e outra para o celular. O site aplica com CSS (`object-position` + `scale`), então dá para refazer
 * quantas vezes quiser sem reenviar a foto. Arquivo puro: serve no servidor, no site e no editor do painel.
 *
 * A conta: a imagem cobre o espaço (`object-fit: cover`) e é ampliada `zoom` vezes em torno do ponto (x, y) do
 * espaço. Com isso `x` é exatamente a fração do "passeio" horizontal disponível: 0 mostra a borda esquerda da
 * imagem, 100 a direita, em qualquer ampliação (idem `y` na vertical).
 */
import { z } from "zod";

export type Framing = { x: number; y: number; zoom: number };
export type FramingDevice = "desktop" | "mobile";
/** Um enquadramento por aparelho; aparelho ausente = imagem centralizada, sem ampliação. */
export type MediaFraming = Partial<Record<FramingDevice, Framing>>;

export const FRAMING_DEVICES: readonly FramingDevice[] = ["desktop", "mobile"];
export const FRAMING_DEVICE_LABELS: Record<FramingDevice, string> = { desktop: "Computador", mobile: "Celular" };
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 3;
export const DEFAULT_FRAMING: Framing = { x: 50, y: 50, zoom: 1 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number, digits: number) => Number(value.toFixed(digits));

/** Põe os valores dentro dos limites e arredonda (o que vai para o banco e para o CSS). */
export function clampFraming(framing: Framing): Framing {
  return {
    x: round(clamp(framing.x, 0, 100), 1),
    y: round(clamp(framing.y, 0, 100), 1),
    zoom: round(clamp(framing.zoom, ZOOM_MIN, ZOOM_MAX), 2),
  };
}

export const isDefaultFraming = (framing: Framing) => framing.x === 50 && framing.y === 50 && framing.zoom === 1;

const framingSchema = z
  .object({ x: z.number().finite(), y: z.number().finite(), zoom: z.number().finite() })
  .transform(clampFraming);

/** Valida o que vem do navegador. Enquadramento padrão não é gravado (vira ausência). */
export const mediaFramingSchema = z
  .object({ desktop: framingSchema.optional(), mobile: framingSchema.optional() })
  .transform((value): MediaFraming | null => {
    const result: MediaFraming = {};
    for (const device of FRAMING_DEVICES) {
      const framing = value[device];
      if (framing && !isDefaultFraming(framing)) result[device] = framing;
    }
    return Object.keys(result).length > 0 ? result : null;
  });

/** Lê o JSON guardado no banco sem confiar nele (linha antiga, valor corrompido → sem enquadramento). */
export function parseMediaFraming(value: unknown): MediaFraming | null {
  const parsed = mediaFramingSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : null;
}

const PREFIX: Record<FramingDevice, string> = { desktop: "d", mobile: "m" };

/**
 * Variáveis CSS do enquadramento (`--enq-dx`, `--enq-dy`, `--enq-dz`, `--enq-mx`…), lidas pela classe `.s-enq`
 * (site.css) e pela mídia do banner. Só entram as que fogem do padrão.
 */
export function framingVars(framing: MediaFraming | null | undefined): Record<string, string> | undefined {
  if (!framing) return undefined;
  const vars: Record<string, string> = {};
  for (const device of FRAMING_DEVICES) {
    const value = framing[device];
    if (!value || isDefaultFraming(value)) continue;
    const p = PREFIX[device];
    vars[`--enq-${p}x`] = `${value.x}%`;
    vars[`--enq-${p}y`] = `${value.y}%`;
    vars[`--enq-${p}z`] = String(value.zoom);
  }
  return Object.keys(vars).length > 0 ? vars : undefined;
}

/** Estilo direto (sem variáveis) para UM aparelho — usado nas prévias do editor. */
export function framingStyle(framing: Framing): { objectPosition: string; scale: string; transformOrigin: string } {
  const position = `${framing.x}% ${framing.y}%`;
  return { objectPosition: position, scale: String(framing.zoom), transformOrigin: position };
}

/** Proporção CSS ("16/9", "4 / 5") → número (largura ÷ altura). Inválida → 1. */
export function ratioValue(aspect: string): number {
  const [w, h] = aspect.split("/").map((part) => Number(part.trim()));
  return w > 0 && h > 0 ? w / h : 1;
}

/**
 * Arrastar a imagem dentro da moldura: devolve o novo enquadramento depois de mover `dx`/`dy` (em fração da
 * largura/altura da MOLDURA; positivo = imagem vai para a direita/baixo).
 * `imageRatio` e `frameRatio` são largura ÷ altura.
 */
export function panFraming(framing: Framing, dx: number, dy: number, imageRatio: number, frameRatio: number): Framing {
  // tamanho da imagem em "molduras": ela cobre a moldura, então um dos lados vale 1 e o outro sobra
  const coverW = Math.max(1, imageRatio / frameRatio);
  const coverH = Math.max(1, frameRatio / imageRatio);
  // passeio disponível = tamanho da imagem − janela visível (1 ÷ zoom)
  const travelX = coverW - 1 / framing.zoom;
  const travelY = coverH - 1 / framing.zoom;
  return clampFraming({
    x: travelX > 0.0001 ? framing.x - (dx / framing.zoom / travelX) * 100 : framing.x,
    y: travelY > 0.0001 ? framing.y - (dy / framing.zoom / travelY) * 100 : framing.y,
    zoom: framing.zoom,
  });
}
