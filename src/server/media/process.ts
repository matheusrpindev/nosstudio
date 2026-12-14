/**
 * Validação e processamento de uploads. O tipo é decidido pelo CONTEÚDO (assinatura de bytes), nunca pela
 * extensão ou pelo MIME que o navegador informa.
 */
import "server-only";
import sharp, { type Sharp } from "sharp";
import type { MediaVariant } from "@/db/schema";

/**
 * Imagem pública: 40 MB no arquivo ENVIADO (foto de câmera em JPG de alta qualidade passa de 15 MB com facilidade;
 * o painel reduz a foto no navegador quando consegue, e este teto vale para quando não consegue). O que vai para
 * o site é sempre a cópia reduzida em WebP. O envio vai direto ao armazenamento, sem passar pelo corpo da função.
 */
export const IMAGE_MAX_BYTES = 40 * 1024 * 1024;
export const FILE_MAX_BYTES = 25 * 1024 * 1024;
/**
 * Vídeo curto do site (fundo de banner): 30 MB. É o bastante para ~15–20 s em 1080p bem comprimido e cabe no
 * limite de corpo do proxy (next.config.ts, `proxyClientMaxBodySize: "32mb"`). O arquivo NÃO é reencodado:
 * vai para o disco como chegou, então o tamanho enviado é o tamanho que o visitante baixa.
 */
export const VIDEO_MAX_BYTES = 30 * 1024 * 1024;
const IMAGE_MAX_SIDE = 12_000;
const IMAGE_MAX_PIXELS = 80_000_000; // barra "bombas de pixels" antes de decodificar
const MAIN_MAX_SIDE = 2560;
const VARIANT_WIDTHS = [480, 960, 1600];

/** Erro com mensagem pronta para o usuário e status HTTP. */
export class MediaError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const startsWith = (buffer: Buffer, bytes: number[], offset = 0) =>
  buffer.length >= offset + bytes.length && bytes.every((byte, index) => buffer[offset + index] === byte);
const ascii = (buffer: Buffer, start: number, end: number) => buffer.subarray(start, end).toString("latin1");

type ImageKind = "jpeg" | "png" | "webp" | "gif" | "avif" | "heic";

/** Marcas (`ftyp`) de foto HEIC/HEIF com vídeo HEVC por dentro (iPhone). As mesmas que o decodificador aceita. */
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1"]);

/** Marcas declaradas na caixa `ftyp` (a principal e as compatíveis), ou [] se o arquivo não começa por ela. */
function ftypBrands(buffer: Buffer): string[] {
  if (buffer.length < 16 || ascii(buffer, 4, 8) !== "ftyp") return [];
  const end = Math.min(buffer.readUInt32BE(0), buffer.length, 256);
  const brands = [ascii(buffer, 8, 12)];
  for (let offset = 16; offset + 4 <= end; offset += 4) brands.push(ascii(buffer, offset, offset + 4));
  return brands;
}

/** Reconhece imagens raster aceitas pela assinatura. SVG/HTML/XML nunca passam daqui. */
export function sniffImage(buffer: Buffer): ImageKind | null {
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (ascii(buffer, 0, 4) === "RIFF" && ascii(buffer, 8, 12) === "WEBP") return "webp";
  if (ascii(buffer, 0, 6) === "GIF87a" || ascii(buffer, 0, 6) === "GIF89a") return "gif";
  const brands = ftypBrands(buffer);
  if (brands.length > 0) {
    // AVIF e HEIC usam o mesmo contêiner; a marca genérica `mif1` aparece nos dois, então decide o conjunto
    if (brands.some((brand) => brand === "avif" || brand === "avis")) return "avif";
    if (HEIC_BRANDS.has(brands[0])) return "heic";
  }
  return null;
}

export type VideoKind = { ext: "mp4" | "webm"; mime: "video/mp4" | "video/webm" };

/** Marcas (`ftyp`) de MP4 que os navegadores tocam. QuickTime (`qt  `, .mov), HEIC/AVIF e 3GP ficam de fora. */
const MP4_BRANDS = new Set(["isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso7", "iso8", "iso9", "mp41", "mp42", "avc1", "M4V ", "dash", "mp71", "MSNV"]);

/**
 * Percorre as caixas de primeiro nível de um arquivo ISO-BMFF (`[tamanho][tipo]…`) e devolve os tipos na ordem.
 * `null` se a estrutura não fechar com o tamanho do arquivo (arquivo truncado ou que só imita o cabeçalho).
 */
function topLevelBoxes(buffer: Buffer): string[] | null {
  const types: string[] = [];
  let offset = 0;
  while (offset < buffer.length) {
    if (offset + 8 > buffer.length || types.length > 256) return null;
    let size = buffer.readUInt32BE(offset);
    const type = ascii(buffer, offset + 4, offset + 8);
    if (!/^[\x20-\x7e]{4}$/.test(type)) return null;
    if (size === 1) {
      // tamanho de 64 bits logo depois do tipo
      if (offset + 16 > buffer.length) return null;
      const large = buffer.readBigUInt64BE(offset + 8);
      if (large < BigInt(16) || large > BigInt(buffer.length - offset)) return null;
      size = Number(large);
    } else if (size === 0) {
      size = buffer.length - offset; // "até o fim do arquivo"
    } else if (size < 8 || size > buffer.length - offset) {
      return null;
    }
    types.push(type);
    offset += size;
  }
  return types;
}

/**
 * Reconhece um vídeo aceito pelo CONTEÚDO: MP4 (ISO-BMFF com marca de MP4, índice `moov` e dados `mdat`/`moof`,
 * caixas coerentes com o tamanho do arquivo) ou WebM (cabeçalho EBML com DocType "webm" — Matroska comum, .mkv,
 * não passa). Nada aqui confia na extensão nem no tipo informado pelo navegador.
 */
export function sniffVideo(buffer: Buffer): VideoKind | null {
  if (ascii(buffer, 4, 8) === "ftyp") {
    if (!MP4_BRANDS.has(ascii(buffer, 8, 12))) return null;
    const boxes = topLevelBoxes(buffer);
    if (!boxes || boxes[0] !== "ftyp" || !boxes.includes("moov") || !(boxes.includes("mdat") || boxes.includes("moof"))) return null;
    return { ext: "mp4", mime: "video/mp4" };
  }
  if (startsWith(buffer, [0x1a, 0x45, 0xdf, 0xa3])) {
    // DocType (id 0x4282) dentro do cabeçalho EBML, que fica nas primeiras dezenas de bytes
    const head = buffer.subarray(0, 64);
    const at = head.indexOf(Buffer.from([0x42, 0x82]));
    if (at === -1) return null;
    const length = head[at + 2] & 0x7f;
    if (ascii(head, at + 3, at + 3 + length) !== "webm") return null;
    // o corpo do arquivo é um Segment (id 0x18538067)
    if (buffer.indexOf(Buffer.from([0x18, 0x53, 0x80, 0x67])) === -1) return null;
    return { ext: "webm", mime: "video/webm" };
  }
  return null;
}

/** Valida um vídeo curto do site (tamanho e tipo real). Lança MediaError com mensagem para o usuário. */
export function checkVideo(buffer: Buffer): VideoKind {
  if (buffer.length === 0) throw new MediaError("O arquivo está vazio.", 400);
  if (buffer.length > VIDEO_MAX_BYTES) throw new MediaError("Vídeo grande demais (máximo de 30 MB). Exporte um trecho mais curto ou com menos qualidade.", 413);
  const kind = sniffVideo(buffer);
  if (!kind) throw new MediaError("Formato de vídeo não aceito. Envie MP4 (H.264) ou WebM.", 415);
  return kind;
}

/** Tipos aceitos como arquivo privado (contratos, comprovantes, materiais da marca). */
const FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  doc: "application/msword",
  xls: "application/vnd.ms-excel",
  ppt: "application/vnd.ms-powerpoint",
  zip: "application/zip",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  otf: "font/otf",
  ttf: "font/ttf",
  woff: "font/woff",
  woff2: "font/woff2",
};
export const ACCEPTED_FILE_EXTENSIONS = Object.keys(FILE_TYPES);

/**
 * Confere se o conteúdo é coerente com a extensão informada e devolve { ext, mime } confiáveis.
 * Lança MediaError se o tipo não for aceito ou se conteúdo e extensão não combinarem.
 */
export function sniffFile(buffer: Buffer, originalName: string): { ext: string; mime: string } {
  const ext = (originalName.split(".").pop() ?? "").toLowerCase();
  const reject = () =>
    new MediaError(`Tipo de arquivo não aceito. Envie um destes: ${ACCEPTED_FILE_EXTENSIONS.join(", ")}.`, 415);
  if (!FILE_TYPES[ext]) throw reject();

  const image = sniffImage(buffer);
  const isZip = startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]);
  const isOle = startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const matches: Record<string, () => boolean> = {
    pdf: () => ascii(buffer, 0, 5) === "%PDF-",
    png: () => image === "png",
    jpg: () => image === "jpeg",
    jpeg: () => image === "jpeg",
    webp: () => image === "webp",
    gif: () => image === "gif",
    docx: () => isZip,
    xlsx: () => isZip,
    pptx: () => isZip,
    zip: () => isZip,
    doc: () => isOle,
    xls: () => isOle,
    ppt: () => isOle,
    // texto: UTF-8 válido, sem bytes nulos e sem cara de HTML/script
    txt: () => isPlainText(buffer),
    csv: () => isPlainText(buffer),
    otf: () => ascii(buffer, 0, 4) === "OTTO",
    ttf: () => startsWith(buffer, [0x00, 0x01, 0x00, 0x00]) || ascii(buffer, 0, 4) === "true",
    woff: () => ascii(buffer, 0, 4) === "wOFF",
    woff2: () => ascii(buffer, 0, 4) === "wOF2",
  };
  if (!matches[ext]()) {
    throw new MediaError("O conteúdo do arquivo não corresponde à extensão. Envie o arquivo original.", 415);
  }
  return { ext: ext === "jpeg" ? "jpg" : ext, mime: FILE_TYPES[ext] };
}

function isPlainText(buffer: Buffer): boolean {
  if (buffer.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

export type ProcessedImage = {
  main: { buffer: Buffer; width: number; height: number };
  variants: { width: number; height: number; buffer: Buffer }[];
  placeholderColor: string;
};

const DIMENSIONS_ERROR = "Imagem grande demais em pixels (até 12.000 px por lado e 80 megapixels). Exporte uma cópia menor e envie de novo.";

function checkDimensions(width: number | undefined, height: number | undefined) {
  if (!width || !height || width > IMAGE_MAX_SIDE || height > IMAGE_MAX_SIDE || width * height > IMAGE_MAX_PIXELS) {
    throw new MediaError(DIMENSIONS_ERROR, 413);
  }
}

/**
 * Foto HEIC (iPhone) → pixels. A biblioteca de imagens (sharp) não abre o vídeo HEVC que vem dentro do HEIC, então
 * a leitura é feita por um decodificador à parte (libheif em WebAssembly), carregado só quando chega um arquivo
 * desses. A rotação gravada no arquivo já vem aplicada. As dimensões são conferidas ANTES de decodificar.
 */
async function decodeHeic(input: Buffer): Promise<Sharp> {
  const { all } = (await import("heic-decode")).default;
  const images = await all({ buffer: input });
  try {
    const image = images[0];
    checkDimensions(image.width, image.height);
    const { width, height, data } = await image.decode();
    // foto de celular não tem transparência: sem o canal alfa o WebP fica menor
    return sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 4 } }).removeAlpha();
  } finally {
    images.dispose();
  }
}

/**
 * Imagem pública do site: valida, corrige a orientação, REMOVE metadados (EXIF/GPS), converte para WebP,
 * limita a 2560px e gera versões menores para `srcset`.
 */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  if (input.length > IMAGE_MAX_BYTES) throw new MediaError("Imagem grande demais (máximo de 40 MB). Exporte uma cópia menor e envie de novo.", 413);
  const kind = sniffImage(input);
  if (!kind) {
    throw new MediaError("Formato de imagem não aceito. Envie JPG, PNG, WebP, HEIC, AVIF ou GIF.", 415);
  }
  try {
    let source: Sharp;
    if (kind === "heic") {
      source = await decodeHeic(input);
    } else {
      // as dimensões vêm do cabeçalho (sem decodificar): acima do limite, a mensagem diz o motivo de verdade
      const meta = await sharp(input, { limitInputPixels: false }).metadata();
      checkDimensions(meta.width, meta.height);
      source = sharp(input, { failOn: "error", limitInputPixels: IMAGE_MAX_PIXELS, animated: false });
    }
    // .rotate() sem argumentos aplica a orientação do EXIF; a saída do sharp não carrega metadados.
    const main = await source
      .rotate()
      .resize({ width: MAIN_MAX_SIDE, height: MAIN_MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });

    const variants: ProcessedImage["variants"] = [];
    for (const width of VARIANT_WIDTHS) {
      if (width >= main.info.width) continue;
      const variant = await sharp(main.data).resize({ width }).webp({ quality: 80, effort: 4 }).toBuffer({ resolveWithObject: true });
      variants.push({ width: variant.info.width, height: variant.info.height, buffer: variant.data });
    }

    const { dominant } = await sharp(main.data).stats();
    const hex = (value: number) => value.toString(16).padStart(2, "0");
    return {
      main: { buffer: main.data, width: main.info.width, height: main.info.height },
      variants,
      placeholderColor: `#${hex(dominant.r)}${hex(dominant.g)}${hex(dominant.b)}`,
    };
  } catch (error) {
    if (error instanceof MediaError) throw error;
    // o motivo real (arquivo truncado, formato que a biblioteca não abre…) fica no registro do servidor
    console.error("[media] falha ao ler a imagem", error);
    throw new MediaError(
      kind === "heic"
        ? "Não foi possível converter esta foto HEIC. Exporte a foto em JPG e envie de novo."
        : "Não foi possível ler esta imagem. O arquivo pode estar corrompido: abra a foto, exporte uma cópia em JPG e envie de novo.",
      422,
    );
  }
}

/** Nome original para exibição: sem caminho, sem caracteres de controle/bidi, tamanho limitado. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, "")
    .replace(/["<>|:*?]/g, "")
    .trim()
    .replace(/^\.+/, "");
  return (clean || "arquivo").slice(-120);
}

export type VariantKeys = MediaVariant[];
