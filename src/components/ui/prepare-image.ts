/**
 * Prepara uma foto NO NAVEGADOR antes do envio: reduz para no máximo 4096 px no lado maior. Uma foto de câmera de
 * 20–30 MB vira 2–4 MB, o envio fica rápido no celular e o servidor (que guarda no máximo 2560 px) recebe folga de
 * sobra para não perder qualidade.
 *
 * É sempre "quando possível": qualquer dúvida devolve o arquivo ORIGINAL, e o servidor faz o trabalho todo.
 * - Arquivo pequeno (até 2 MB) ou GIF: não mexe.
 * - JPG e HEIC (fotos) saem em JPG. PNG, WebP e AVIF (artes, logos, texto) só são tocados quando passam de
 *   4096 px, e saem sem perda (PNG) ou em WebP: regravar uma arte em JPG borraria as letras.
 * - HEIC: só o Safari abre; nos outros navegadores vai o original e o servidor converte.
 * - Navegador sem memória para abrir a foto, tela em branco, resultado maior que o original: vai o original.
 *
 * A orientação gravada pela câmera é aplicada pelo navegador ao abrir (`imageOrientation: "from-image"`); os
 * metadados (EXIF/GPS) não passam pelo canvas.
 */

const MAX_SIDE = 4096;
/** Área máxima de um canvas que vale em qualquer navegador (o Safari do iPhone desenha em branco acima de ~16,7 MP). */
const MAX_CANVAS_AREA = 16_000_000;
const SKIP_BELOW_BYTES = 2 * 1024 * 1024;
const JPEG_QUALITY = 0.9;

const isHeic = (file: File) => /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);
const isJpeg = (file: File) => file.type === "image/jpeg" || /\.jpe?g$/i.test(file.name);
const isPng = (file: File) => file.type === "image/png" || /\.png$/i.test(file.name);

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Tamanhos dos passos da redução: nunca menos da metade por vez (qualidade) e nunca acima da área segura. */
export function reductionSteps(width: number, height: number, maxSide = MAX_SIDE, maxArea = MAX_CANVAS_AREA): { width: number; height: number }[] {
  const scale = Math.min(1, maxSide / Math.max(width, height), Math.sqrt(maxArea / (width * height)));
  const target = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  const steps: { width: number; height: number }[] = [];
  let current = { width, height };
  while (current.width / 2 > target.width && (current.width / 2) * (current.height / 2) <= maxArea) {
    current = { width: Math.round(current.width / 2), height: Math.round(current.height / 2) };
    steps.push(current);
  }
  if (steps.length === 0 || steps[steps.length - 1].width !== target.width) steps.push(target);
  return steps;
}

/** Lê o canal alfa numa miniatura: diz se a imagem tem transparência e se o desenho saiu em branco. */
function inspect(canvas: HTMLCanvasElement): { transparent: boolean; blank: boolean } {
  const side = 64;
  const probe = canvasOf(side, side);
  const context = probe.getContext("2d", { willReadFrequently: true });
  if (!context) return { transparent: false, blank: true };
  context.drawImage(canvas, 0, 0, side, side);
  const { data } = context.getImageData(0, 0, side, side);
  let transparent = false;
  let blank = true;
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] < 250) transparent = true;
    if (data[index] !== 0) blank = false;
  }
  return { transparent, blank };
}

const renamed = (name: string, extension: string) => `${name.replace(/\.[^.]+$/, "") || "foto"}.${extension}`;

/** Devolve a foto pronta para envio: a cópia reduzida quando compensa, senão o próprio arquivo. Nunca rejeita. */
export async function prepareImage(file: File): Promise<File> {
  const heic = isHeic(file);
  if (file.type === "image/gif" || (!heic && file.size <= SKIP_BELOW_BYTES)) return file;
  if (typeof createImageBitmap !== "function") return file;

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { width, height } = bitmap;
    if (!width || !height) return file;
    // dentro do tamanho: só vale regravar foto em JPG pesada; arte (PNG/WebP/AVIF) segue como veio
    const photo = heic || isJpeg(file);
    if (!heic && Math.max(width, height) <= MAX_SIDE && (!photo || file.size <= 2 * SKIP_BELOW_BYTES)) return file;

    let source: CanvasImageSource = bitmap;
    let canvas: HTMLCanvasElement | null = null;
    for (const step of reductionSteps(width, height)) {
      const next = canvasOf(step.width, step.height);
      const context = next.getContext("2d");
      if (!context) return file;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(source, 0, 0, step.width, step.height);
      source = next;
      canvas = next;
    }
    if (!canvas) return file;

    const { transparent, blank } = inspect(canvas);
    if (blank) return file;

    let blob: Blob | null;
    let extension: string;
    if (photo && !transparent) {
      blob = await toBlob(canvas, "image/jpeg", JPEG_QUALITY);
      extension = "jpg";
    } else if (isPng(file)) {
      blob = await toBlob(canvas, "image/png");
      extension = "png";
    } else {
      // WebP guarda transparência com arquivo pequeno; navegador que não grava WebP devolve PNG no lugar
      blob = await toBlob(canvas, "image/webp", 0.92);
      extension = blob?.type === "image/webp" ? "webp" : "png";
    }
    if (!blob || blob.size === 0 || (!heic && blob.size >= file.size)) return file;
    return new File([blob], renamed(file.name, extension), { type: blob.type, lastModified: file.lastModified });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}
