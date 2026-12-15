"use client";

/**
 * Campos de upload do painel. Enviam o arquivo para POST /painel/api/media assim que ele é escolhido e guardam
 * só o ID no formulário (`<input type="hidden" name=…>`):
 *
 * - <ImageField>   → id da imagem (ou "")            → no servidor: `f.optionalId()`
 * - <GalleryField> → JSON com os ids, na ordem        → `jsonField(formData, name)` + `z.array(z.number().int().positive())`
 * - <FileField>    → id do arquivo privado (ou "")    → `f.optionalId()`
 * - <VideoField>   → id do vídeo curto público (ou "") → `f.optionalId()` (MP4 ou WebM, até 30 MB; banners do site)
 *
 * Para preencher `defaultValue`, use `getMediaValue(id)` / `getMediaValues(ids)` de `@/server/media`.
 * Remover/trocar no campo só desvincula; o que vale é o que for SALVO no formulário. O arquivo antigo é apagado
 * pelo servidor quando nada mais o usa: ao salvar (ver `releaseMedia` em src/server/media) e, para um envio que
 * nunca chegou a ser salvo, na hora em que sai do campo (`discardMedia`, abaixo).
 */
import { useEffect, useEffectEvent, useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ExternalLink, FileText, Film, ImagePlus, Paperclip, RefreshCw, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/cn";
import { framingStyle, type MediaFraming } from "@/lib/media-framing";
import { useFieldState } from "./form";
import { FramingEditor, type FramingFrames } from "./framing-editor";
import { prepareImage } from "./prepare-image";

export type MediaValue = {
  id: number;
  url: string;
  mime: string;
  originalName: string;
  size: number;
  width: number | null;
  height: number | null;
  alt: string;
  visibility: "public" | "private";
  /** Enquadramento por aparelho (`null` = centralizado). */
  framing?: MediaFraming | null;
};

const MEDIA_ENDPOINT = "/painel/api/media";
// HEIC/HEIF (foto de iPhone) entra pela extensão também: no Windows o navegador não conhece o tipo do arquivo
const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/avif,image/gif,image/heic,image/heif,.heic,.heif";
const IMAGE_MAX_BYTES = 40 * 1024 * 1024; // o mesmo limite do servidor (src/server/media/process.ts)
const IMAGE_FORMATS = "JPG, PNG, WebP, HEIC, AVIF ou GIF, até 40 MB";
const FILE_ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.txt,.csv,.jpg,.jpeg,.png,.webp,.gif";
const FILE_MAX_BYTES = 25 * 1024 * 1024;
const VIDEO_ACCEPT = "video/mp4,video/webm,.mp4,.webm";
const VIDEO_MAX_BYTES = 30 * 1024 * 1024; // o mesmo limite do servidor (src/server/media/process.ts)
const ALT_MAX = 300;
const WAIT_MESSAGE = "Aguarde o envio do arquivo terminar antes de salvar.";
const CONNECTION_ERROR = "Falha de conexão ao enviar. Confira a internet e tente de novo.";

/** `1,2 MB`, `340 KB`. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: value < 10 ? 1 : 0 })} ${units[unit]}`;
}

function readError(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string" && body.error) return body.error;
  return fallback;
}

type UploadOptions = {
  visibility: "public" | "private";
  kind?: "video";
  alt?: string;
  onProgress?: (fraction: number) => void;
  /** Avisa que a foto está sendo reduzida no navegador (antes de o envio começar). */
  onPreparing?: () => void;
};

const UPLOAD_FAILED = "Não foi possível enviar o arquivo. Tente de novo.";
const TELL_SUPPORT = "Tente de novo; se continuar, avise quem cuida do site.";
/** Falha sem mensagem do servidor (resposta que não é JSON: tempo esgotado, erro da hospedagem): diz a etapa e o código. */
const stepFailed = (step: string, status: number) => `Não foi possível ${step} (código ${status}). ${TELL_SUPPORT}`;
const STORAGE_UNREACHABLE = "Não foi possível conectar ao armazenamento de arquivos. Confira a internet e tente de novo; se continuar, avise quem cuida do site.";

/**
 * Envia um arquivo, com progresso (0–1). Rejeita com `Error(mensagem pt-BR)`.
 * Com armazenamento externo (R2) o arquivo vai DIRETO do navegador para o bucket (URL assinada) e o servidor só
 * o processa depois — hospedagens como o Netlify não aceitam corpos grandes. Sem ele, multipart para a API.
 */
export async function uploadMedia(original: File, options: UploadOptions): Promise<MediaValue> {
  let file = original;
  // imagem pública: reduz no navegador quando dá (envio mais rápido); na dúvida segue o original
  if (options.visibility === "public" && options.kind !== "video") {
    options.onPreparing?.();
    file = await prepareImage(original);
  }
  const ticket = await postJson(`${MEDIA_ENDPOINT}/upload`, { size: file.size, visibility: options.visibility, kind: options.kind }, "preparar o envio");
  if (!ticket || typeof ticket !== "object" || !("direct" in ticket) || ticket.direct !== true) return uploadMultipart(file, options);
  const { url, tempKey, expires, token } = ticket as unknown as { url: string; tempKey: string; expires: number; token: string };

  await new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.upload.onprogress = (event) => {
      // o processamento no servidor ainda falta: a barra para em 95% até ele responder
      if (event.lengthComputable) options.onProgress?.((event.loaded / event.total) * 0.95);
    };
    request.onerror = () => reject(new Error(STORAGE_UNREACHABLE));
    request.onabort = () => reject(new Error("Envio cancelado."));
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new Error(`O armazenamento de arquivos recusou o envio (código ${request.status}). ${TELL_SUPPORT}`));
    request.send(file);
  });

  const done = await postJson(`${MEDIA_ENDPOINT}/upload/complete`, {
    tempKey,
    expires,
    token,
    name: original.name,
    visibility: options.visibility,
    kind: options.kind,
    alt: options.alt,
  }, "processar o arquivo");
  const media = done && typeof done === "object" && "media" in done ? (done.media as MediaValue | undefined) : undefined;
  if (!media || typeof media.id !== "number") throw new Error(UPLOAD_FAILED);
  options.onProgress?.(1);
  return media;
}

/** POST com JSON para a API do painel; erro HTTP vira `Error` com a mensagem do servidor (ou a etapa e o código). */
async function postJson(url: string, body: unknown, step: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error(CONNECTION_ERROR);
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(readError(data, response.status === 413 ? "Arquivo grande demais." : stepFailed(step, response.status)));
  return data;
}

function uploadMultipart(file: File, options: UploadOptions): Promise<MediaValue> {
  return new Promise((resolve, reject) => {
    const data = new FormData();
    data.append("file", file, file.name);
    data.append("visibility", options.visibility);
    if (options.kind) data.append("kind", options.kind);
    if (options.alt) data.append("alt", options.alt);

    const request = new XMLHttpRequest();
    request.open("POST", MEDIA_ENDPOINT);
    request.responseType = "json";
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(event.loaded / event.total);
    };
    request.onerror = () => reject(new Error(CONNECTION_ERROR));
    request.onabort = () => reject(new Error("Envio cancelado."));
    request.onload = () => {
      const body: unknown = request.response;
      const media = body && typeof body === "object" && "media" in body ? (body.media as MediaValue | undefined) : undefined;
      if (request.status >= 200 && request.status < 300 && media && typeof media.id === "number") resolve(media);
      else reject(new Error(readError(body, request.status === 413 ? "Arquivo grande demais." : request.status >= 400 ? stepFailed("enviar o arquivo", request.status) : UPLOAD_FAILED)));
    };
    request.send(data);
  });
}

/** Salva o texto alternativo de um arquivo já enviado. */
export async function saveMediaAlt(id: number, alt: string): Promise<MediaValue> {
  let response: Response;
  try {
    response = await fetch(`${MEDIA_ENDPOINT}/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ alt }),
    });
  } catch {
    throw new Error(CONNECTION_ERROR);
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !body || typeof body !== "object" || !("media" in body)) {
    throw new Error(readError(body, "Não foi possível salvar o texto alternativo."));
  }
  return body.media as MediaValue;
}

/** Salva o enquadramento de uma imagem já enviada. */
export async function saveMediaFraming(id: number, framing: MediaFraming): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${MEDIA_ENDPOINT}/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ framing }),
    });
  } catch {
    throw new Error(CONNECTION_ERROR);
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw new Error(readError(body, "Não foi possível salvar o enquadramento."));
  }
}

/**
 * Avisa o servidor que um arquivo saiu do campo. O servidor só o apaga se NENHUM registro salvo o usa (rota
 * DELETE responde 409 e não faz nada quando está em uso) — ou seja, isto só elimina envios que nunca foram
 * salvos, para não ficarem guardados para sempre. Sem espera e sem mensagem: falhar aqui não atrapalha ninguém.
 */
function discardMedia(id: number): void {
  void fetch(`${MEDIA_ENDPOINT}/${id}`, { method: "DELETE", keepalive: true }).catch(() => undefined);
}

// ------------------------------------------------------------------ peças internas
type UploadState = { name: string; progress: number; current?: number; total?: number; preparing?: boolean } | null;

/** Envio que não deu certo: o arquivo fica guardado para repetir só ele, sem escolher tudo de novo. */
type FailedUpload = { key: string; file: File; message: string };
let failedKey = 0;
const failed = (file: File, reason: unknown): FailedUpload => ({ key: `falha-${++failedKey}`, file, message: reason instanceof Error ? reason.message : CONNECTION_ERROR });

function FailedUploads({ items, busy, onRetry, onDismiss }: { items: FailedUpload[]; busy: boolean; onRetry: (item: FailedUpload) => void; onDismiss: (item: FailedUpload) => void }) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-2 grid gap-2" aria-label="Envios que falharam">
      {items.map((item) => (
        <li key={item.key} role="alert" className="border-perigo/40 bg-perigo-claro rounded-campo flex flex-col gap-2 border p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-texto min-w-0 text-sm">
            <strong className="break-all">{item.file.name}</strong> não foi enviado. {item.message}
          </p>
          <span className="flex shrink-0 gap-2">
            <button type="button" className="btn btn-secondary btn-sm min-h-11 sm:min-h-9" disabled={busy} onClick={() => onRetry(item)}>
              <RefreshCw aria-hidden="true" className="size-4" />
              Tentar de novo
            </button>
            <button type="button" className="btn btn-ghost btn-sm min-h-11 sm:min-h-9" onClick={() => onDismiss(item)}>
              Dispensar
            </button>
          </span>
        </li>
      ))}
    </ul>
  );
}

function checkSize(file: File, max: number, what: string): string | null {
  return file.size > max ? `${what} grande demais: "${file.name}" tem ${formatBytes(file.size)} (máximo de ${formatBytes(max)}).` : null;
}

/**
 * Enquanto um envio está em andamento, segura o envio do formulário em volta (senão ele seria salvo sem o arquivo).
 * O ouvinte nativo cancela o `submit` antes de o React disparar a Server Action.
 */
function UploadGuard({ active, onBlocked }: { active: boolean; onBlocked: () => void }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const notify = useEffectEvent(onBlocked);
  useEffect(() => {
    const form = active ? ref.current?.closest("form") : null;
    if (!form) return;
    const block = (event: SubmitEvent) => {
      event.preventDefault();
      event.stopPropagation();
      notify();
    };
    form.addEventListener("submit", block, true);
    return () => form.removeEventListener("submit", block, true);
  }, [active]);
  return <span ref={ref} hidden />;
}

function ProgressBar({ upload }: { upload: NonNullable<UploadState> }) {
  const percent = Math.round(upload.progress * 100);
  const verb = upload.preparing ? "Preparando" : "Enviando";
  const prefix = upload.total && upload.total > 1 ? `${verb} ${upload.current} de ${upload.total}` : verb;
  return (
    <div className="w-full">
      <p className="text-texto mb-1.5 flex justify-between gap-3 text-sm font-medium">
        <span className="min-w-0 truncate">
          {prefix}: {upload.name}
        </span>
        <span className="tabular-nums">{percent}%</span>
      </p>
      <div
        role="progressbar"
        aria-label={`${prefix}: ${upload.name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="bg-detalhe-suave h-2 overflow-hidden rounded-full"
      >
        <div className="bg-primaria h-full rounded-full transition-[width]" style={{ width: `${Math.max(percent, 4)}%` }} />
      </div>
    </div>
  );
}

function Messages({ name, hint, error: errorProp, uploadError, hintId }: { name: string; hint?: ReactNode; error?: string; uploadError: string | null; hintId: string }) {
  const formError = useFieldState(name).error;
  const error = errorProp ?? formError;
  return (
    <>
      {uploadError ? (
        <p className="field-error" role="alert">
          {uploadError}
        </p>
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p className="hint" id={hintId}>
          {hint}
        </p>
      ) : null}
    </>
  );
}

/** Área de soltar arquivos + botão de escolher. O <input type="file"> fica oculto; o botão é o controle acessível. */
function DropZone({
  accept,
  multiple,
  disabled,
  onFiles,
  icon,
  buttonLabel,
  description,
  upload,
  describedBy,
  className,
  style,
}: {
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  icon: ReactNode;
  buttonLabel: string;
  description: string;
  upload: UploadState;
  describedBy?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [over, setOver] = useState(false);
  const busy = upload !== null;

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    if (disabled || busy) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) onFiles(multiple ? files : files.slice(0, 1));
  };

  return (
    <div
      data-dropzone
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled && !busy) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      style={style}
      className={cn(
        "rounded-campo flex flex-col items-center justify-center gap-2 border border-dashed px-4 py-5 text-center transition-colors",
        over ? "border-detalhe bg-detalhe-suave" : "border-borda-forte bg-superficie-alta/50",
        className,
      )}
    >
      <input
        ref={inputRef}
        type="file"
        hidden
        tabIndex={-1}
        accept={accept}
        multiple={multiple}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = ""; // permite escolher o mesmo arquivo de novo
          if (files.length > 0) onFiles(files);
        }}
      />
      {busy ? (
        <ProgressBar upload={upload} />
      ) : (
        <>
          <span aria-hidden="true" className="text-detalhe">
            {icon}
          </span>
          <button
            type="button"
            data-pick
            className="btn btn-secondary"
            disabled={disabled}
            aria-describedby={describedBy}
            onClick={() => inputRef.current?.click()}
          >
            <Upload aria-hidden="true" className="size-4" />
            {buttonLabel}
          </button>
          <p className="text-texto-suave text-[0.8125rem] leading-snug">{description}</p>
        </>
      )}
    </div>
  );
}

/** Campo de texto alternativo: salva com PATCH ao sair do campo. */
function AltInput({ media, onSaved, srSuffix, compact }: { media: MediaValue; onSaved: (media: MediaValue) => void; srSuffix?: string; compact?: boolean }) {
  const id = useId();
  const [text, setText] = useState(media.alt);
  const [status, setStatus] = useState<{ kind: "idle" | "saving" | "saved" } | { kind: "error"; message: string }>({ kind: "idle" });

  const save = async () => {
    const next = text.trim();
    if (next === media.alt.trim()) return;
    setStatus({ kind: "saving" });
    try {
      const saved = await saveMediaAlt(media.id, next);
      onSaved({ ...media, alt: saved.alt });
      setText(saved.alt);
      setStatus({ kind: "saved" });
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof Error ? error.message : "Não foi possível salvar o texto alternativo." });
    }
  };

  return (
    <div>
      <label htmlFor={id} className={cn("label", compact && "mb-1 text-[0.8125rem]")}>
        Texto alternativo
        {srSuffix ? <span className="sr-only"> {srSuffix}</span> : null}
      </label>
      <input
        id={id}
        className="input"
        value={text}
        maxLength={ALT_MAX}
        placeholder="Descreva a imagem"
        aria-describedby={`${id}-status`}
        aria-invalid={status.kind === "error" ? true : undefined}
        onChange={(event) => {
          setText(event.target.value);
          if (status.kind !== "idle") setStatus({ kind: "idle" });
        }}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault(); // Enter salva o texto em vez de enviar o formulário
            void save();
          }
        }}
      />
      <p id={`${id}-status`} aria-live="polite" className={cn(status.kind === "error" ? "field-error" : "hint", compact && "mt-1")}>
        {status.kind === "saving"
          ? "Salvando…"
          : status.kind === "saved"
            ? "Texto alternativo salvo."
            : status.kind === "error"
              ? status.message
              : compact
                ? "Para quem não vê a imagem."
                : "Descreve a imagem para quem não pode vê-la (leitores de tela e buscadores). Salva ao sair do campo."}
      </p>
    </div>
  );
}

function useUploader() {
  const [upload, setUpload] = useState<UploadState>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  return { upload, setUpload, uploadError, setUploadError };
}

type FieldProps = {
  /** Nome do campo no FormData. */
  name: string;
  label: string;
  hint?: ReactNode;
  /** Mensagem de erro. Dentro de um <ActionForm> o erro do campo (`fieldErrors[name]`) aparece sozinho. */
  error?: string;
  className?: string;
};

// ------------------------------------------------------------------ imagem única
export type ImageFieldProps = FieldProps & {
  defaultValue?: MediaValue | null;
  /** Proporção da prévia, no formato CSS: "16/9" (padrão), "1/1", "4/5", "3/2"… */
  aspect?: string;
  /** `false` esconde o campo de texto alternativo (quando o formulário em volta já tem o seu). Padrão: mostra. */
  altField?: boolean;
  /**
   * Enquadramento (botão "Enquadrar"): proporção da prévia de cada aparelho. Padrão: computador e celular na
   * proporção de `aspect`. `false` desliga (imagem que o site mostra inteira, sem corte).
   */
  framing?: FramingFrames | false;
  onChange?: (media: MediaValue | null) => void;
};

export function ImageField({ name, label, defaultValue = null, hint, error, aspect = "16/9", altField = true, framing, className, onChange }: ImageFieldProps) {
  const uid = useId();
  const [media, setMedia] = useState<MediaValue | null>(defaultValue);
  const [replacing, setReplacing] = useState(false);
  const { upload, setUpload, uploadError, setUploadError } = useUploader();
  const [failures, setFailures] = useState<FailedUpload[]>([]);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const change = (next: MediaValue | null) => {
    if (media && media.id !== next?.id) discardMedia(media.id);
    setMedia(next);
    onChange?.(next);
  };

  const send = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setFailures([]);
    const tooBig = checkSize(file, IMAGE_MAX_BYTES, "Imagem");
    if (tooBig) return setUploadError(tooBig);
    setUploadError(null);
    setUpload({ name: file.name, progress: 0 });
    try {
      const uploaded = await uploadMedia(file, {
        visibility: "public",
        onPreparing: () => setUpload({ name: file.name, progress: 0, preparing: true }),
        onProgress: (progress) => setUpload({ name: file.name, progress }),
      });
      change(uploaded);
      setReplacing(false);
    } catch (reason) {
      // a imagem que estava no campo continua lá; o arquivo fica guardado para repetir o envio
      setFailures([failed(file, reason)]);
    } finally {
      setUpload(null);
      setUploadError((current) => (current === WAIT_MESSAGE ? null : current));
    }
  };

  const showDropZone = !media || replacing || upload !== null;
  const frames: FramingFrames | null = framing === false ? null : (framing ?? { desktop: aspect, mobile: aspect });
  // a miniatura do campo mostra o enquadramento do aparelho principal deste campo
  const thumbFraming = media?.framing?.[frames?.desktop ? "desktop" : "mobile"];

  return (
    <div ref={rootRef} role="group" aria-labelledby={`${uid}-label`} className={className}>
      <span id={`${uid}-label`} className="label">
        {label}
      </span>
      <input type="hidden" name={name} value={media?.id ?? ""} />
      <UploadGuard active={upload !== null} onBlocked={() => setUploadError(WAIT_MESSAGE)} />

      {media && !showDropZone ? (
        <div className="border-borda rounded-campo grid gap-3 border bg-superficie p-3 sm:grid-cols-[minmax(0,14rem)_1fr] sm:gap-4">
          <div className="bg-detalhe-suave overflow-hidden rounded-md" style={{ aspectRatio: aspect }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- prévia do painel; o arquivo já vem otimizado pelo upload */}
            <img src={media.url} alt={media.alt || `Prévia: ${media.originalName}`} className="size-full object-cover" style={frames && thumbFraming ? framingStyle(thumbFraming) : undefined} />
          </div>
          <div className="min-w-0">
            {altField ? <AltInput key={media.id} media={media} onSaved={change} /> : null}
            <p className={cn("text-texto-suave truncate text-xs", altField && "mt-2")} title={media.originalName}>
              {media.originalName}
              {media.width && media.height ? ` · ${media.width}×${media.height}` : ""} · {formatBytes(media.size)}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {frames && media.visibility === "public" && media.mime.startsWith("image/") ? (
                <FramingEditor
                  key={media.id}
                  media={{ ...media, framing: media.framing ?? null }}
                  frames={frames}
                  save={saveMediaFraming}
                  onSaved={(next) => change({ ...media, framing: next })}
                />
              ) : null}
              <button type="button" className="btn btn-secondary btn-sm min-h-11 sm:min-h-9" onClick={() => setReplacing(true)}>
                <RefreshCw aria-hidden="true" className="size-4" />
                Trocar
              </button>
              <button
                type="button"
                className="btn btn-danger-ghost btn-sm min-h-11 sm:min-h-9"
                onClick={() => {
                  change(null);
                  setUploadError(null);
                  requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>("[data-pick]")?.focus());
                }}
              >
                <Trash2 aria-hidden="true" className="size-4" />
                Remover
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <DropZone
            accept={IMAGE_ACCEPT}
            onFiles={send}
            upload={upload}
            icon={<ImagePlus className="size-7" />}
            buttonLabel={media ? "Escolher outra imagem" : "Escolher imagem"}
            description={`ou arraste a imagem para cá · ${IMAGE_FORMATS}`}
            describedBy={hint ? `${uid}-hint` : undefined}
            className="min-h-36"
          />
          <FailedUploads items={failures} busy={upload !== null} onRetry={(item) => void send([item.file])} onDismiss={() => setFailures([])} />
          {media && replacing && upload === null ? (
            <button type="button" className="btn btn-ghost btn-sm mt-2 min-h-11 sm:min-h-9" onClick={() => setReplacing(false)}>
              Cancelar e manter a imagem atual
            </button>
          ) : null}
        </>
      )}

      <Messages name={name} hint={hint} error={error} uploadError={uploadError} hintId={`${uid}-hint`} />
    </div>
  );
}

// ------------------------------------------------------------------ galeria
export type GalleryFieldProps = FieldProps & {
  defaultValue?: MediaValue[];
  /** Número máximo de imagens. */
  max?: number;
  onChange?: (media: MediaValue[]) => void;
};

export function GalleryField({ name, label, defaultValue = [], max, hint, error, className, onChange }: GalleryFieldProps) {
  const uid = useId();
  const [items, setItems] = useState<MediaValue[]>(defaultValue);
  const [announcement, setAnnouncement] = useState("");
  const { upload, setUpload, uploadError, setUploadError } = useUploader();
  const [failures, setFailures] = useState<FailedUpload[]>([]);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const itemsRef = useRef(items);

  useEffect(() => {
    itemsRef.current = items;
    const selector = pendingFocus.current;
    if (!selector) return;
    pendingFocus.current = null;
    const target = rootRef.current?.querySelector<HTMLElement>(selector);
    if (target && !target.hasAttribute("disabled")) target.focus();
    else rootRef.current?.querySelector<HTMLElement>("[data-pick]")?.focus();
  });

  const change = (next: MediaValue[]) => {
    for (const previous of itemsRef.current) if (!next.some((item) => item.id === previous.id)) discardMedia(previous.id);
    itemsRef.current = next;
    setItems(next);
    onChange?.(next);
  };

  const remaining = max === undefined ? Infinity : Math.max(0, max - items.length);

  const send = async (files: File[]) => {
    setUploadError(null);
    const errors: string[] = [];
    let queue = files;
    if (queue.length > remaining) {
      errors.push(`Só cabem mais ${remaining} ${remaining === 1 ? "imagem" : "imagens"} (máximo de ${max}).`);
      queue = queue.slice(0, remaining);
    }
    for (const [index, file] of queue.entries()) {
      const tooBig = checkSize(file, IMAGE_MAX_BYTES, "Imagem");
      if (tooBig) {
        errors.push(tooBig);
        continue;
      }
      const step = { name: file.name, current: index + 1, total: queue.length };
      setUpload({ ...step, progress: 0 });
      try {
        const uploaded = await uploadMedia(file, {
          visibility: "public",
          onPreparing: () => setUpload({ ...step, progress: 0, preparing: true }),
          onProgress: (progress) => setUpload({ ...step, progress }),
        });
        change([...itemsRef.current, uploaded]);
      } catch (reason) {
        // as que já subiram ficam; esta vai para a lista de falhas, com o arquivo guardado para repetir só ela
        const failure = failed(file, reason);
        setFailures((current) => [...current, failure]);
      }
    }
    setUpload(null);
    setUploadError((current) => (errors.length > 0 ? errors.join(" ") : current === WAIT_MESSAGE ? null : current));
  };

  const move = (id: number, direction: -1 | 1) => {
    const index = items.findIndex((item) => item.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    change(next);
    setAnnouncement(`Imagem movida para a posição ${target + 1} de ${items.length}.`);
    const atEdge = direction === -1 ? target === 0 : target === items.length - 1;
    const act = atEdge ? (direction === -1 ? "next" : "prev") : direction === -1 ? "prev" : "next";
    pendingFocus.current = `[data-media="${id}"] [data-act="${act}"]`;
  };

  const remove = (id: number) => {
    const index = items.findIndex((item) => item.id === id);
    const next = items.filter((item) => item.id !== id);
    change(next);
    setAnnouncement(`Imagem ${index + 1} removida. ${next.length} no total.`);
    const neighbor = next[index] ?? next[index - 1];
    pendingFocus.current = neighbor ? `[data-media="${neighbor.id}"] [data-act="remove"]` : "[data-pick]";
  };

  return (
    <div ref={rootRef} role="group" aria-labelledby={`${uid}-label`} className={className}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span id={`${uid}-label`} className="label mb-0">
          {label}
        </span>
        <span className="text-texto-suave text-xs tabular-nums">
          {max !== undefined ? `${items.length}/${max}` : `${items.length} ${items.length === 1 ? "imagem" : "imagens"}`}
        </span>
      </div>
      <input type="hidden" name={name} value={JSON.stringify(items.map((item) => item.id))} />
      <UploadGuard active={upload !== null} onBlocked={() => setUploadError(WAIT_MESSAGE)} />

      {items.length > 0 ? (
        <ul className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-3">
          {items.map((item, index) => {
            const itemName = item.alt.trim() || `imagem ${index + 1}`;
            return (
              <li key={item.id} data-media={item.id} className="border-borda rounded-campo flex flex-col border bg-superficie p-2">
                <div className="bg-detalhe-suave relative aspect-[4/3] overflow-hidden rounded-md">
                  {/* eslint-disable-next-line @next/next/no-img-element -- miniatura do painel */}
                  <img src={item.url} alt={item.alt || `Imagem ${index + 1}: ${item.originalName}`} loading="lazy" className="size-full object-cover" />
                  <span aria-hidden="true" className="bg-grafite/75 absolute top-1.5 left-1.5 rounded-full px-2 py-0.5 text-xs font-bold text-white tabular-nums">
                    {index + 1}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <div className="flex">
                    <button
                      type="button"
                      data-act="prev"
                      className="btn btn-ghost btn-icon"
                      disabled={index === 0}
                      onClick={() => move(item.id, -1)}
                      aria-label={`Mover para antes: ${itemName}`}
                      title="Mover para antes"
                    >
                      <ArrowLeft aria-hidden="true" className="size-4" />
                    </button>
                    <button
                      type="button"
                      data-act="next"
                      className="btn btn-ghost btn-icon"
                      disabled={index === items.length - 1}
                      onClick={() => move(item.id, 1)}
                      aria-label={`Mover para depois: ${itemName}`}
                      title="Mover para depois"
                    >
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                  <button
                    type="button"
                    data-act="remove"
                    className="btn btn-danger-ghost btn-icon"
                    onClick={() => remove(item.id)}
                    aria-label={`Remover: ${itemName}`}
                    title="Remover da galeria"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                  </button>
                </div>
                <AltInput
                  compact
                  media={item}
                  srSuffix={`da imagem ${index + 1}`}
                  onSaved={(saved) => change(itemsRef.current.map((current) => (current.id === saved.id ? saved : current)))}
                />
              </li>
            );
          })}
        </ul>
      ) : null}

      {remaining > 0 || upload !== null ? (
        <DropZone
          accept={IMAGE_ACCEPT}
          multiple
          onFiles={send}
          upload={upload}
          icon={<ImagePlus className="size-7" />}
          buttonLabel={items.length > 0 ? "Adicionar imagens" : "Escolher imagens"}
          description={`ou arraste para cá · ${IMAGE_FORMATS} cada`}
          describedBy={hint ? `${uid}-hint` : undefined}
        />
      ) : (
        <p className="hint">Limite de {max} imagens atingido. Remova uma para adicionar outra.</p>
      )}

      <FailedUploads
        items={failures}
        busy={upload !== null}
        onRetry={(item) => {
          setFailures((current) => current.filter((other) => other.key !== item.key));
          void send([item.file]);
        }}
        onDismiss={(item) => setFailures((current) => current.filter((other) => other.key !== item.key))}
      />
      <Messages name={name} hint={hint} error={error} uploadError={uploadError} hintId={`${uid}-hint`} />
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ arquivo privado
export type FileFieldProps = FieldProps & {
  defaultValue?: MediaValue | null;
  /** Tipos aceitos pelo seletor de arquivos (atributo `accept`). Padrão: documentos, planilhas, PDF, imagens, zip. */
  accept?: string;
  onChange?: (media: MediaValue | null) => void;
};

export function FileField({ name, label, defaultValue = null, accept = FILE_ACCEPT, hint, error, className, onChange }: FileFieldProps) {
  const uid = useId();
  const [media, setMedia] = useState<MediaValue | null>(defaultValue);
  const [replacing, setReplacing] = useState(false);
  const { upload, setUpload, uploadError, setUploadError } = useUploader();
  const rootRef = useRef<HTMLDivElement | null>(null);

  const change = (next: MediaValue | null) => {
    if (media && media.id !== next?.id) discardMedia(media.id);
    setMedia(next);
    onChange?.(next);
  };

  const send = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const tooBig = checkSize(file, FILE_MAX_BYTES, "Arquivo");
    if (tooBig) return setUploadError(tooBig);
    setUploadError(null);
    setUpload({ name: file.name, progress: 0 });
    try {
      const uploaded = await uploadMedia(file, { visibility: "private", onProgress: (progress) => setUpload({ name: file.name, progress }) });
      change(uploaded);
      setReplacing(false);
    } catch (reason) {
      setUploadError(reason instanceof Error ? reason.message : CONNECTION_ERROR);
    } finally {
      setUpload(null);
      setUploadError((current) => (current === WAIT_MESSAGE ? null : current));
    }
  };

  const showDropZone = !media || replacing || upload !== null;
  const inline = media ? media.mime === "application/pdf" || media.mime.startsWith("image/") : false;

  return (
    <div ref={rootRef} role="group" aria-labelledby={`${uid}-label`} className={className}>
      <span id={`${uid}-label`} className="label">
        {label}
      </span>
      <input type="hidden" name={name} value={media?.id ?? ""} />
      <UploadGuard active={upload !== null} onBlocked={() => setUploadError(WAIT_MESSAGE)} />

      {media && !showDropZone ? (
        <div className="border-borda rounded-campo flex flex-col gap-2 border bg-superficie p-3 sm:flex-row sm:items-center sm:gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span aria-hidden="true" className="bg-detalhe-suave text-detalhe flex size-11 shrink-0 items-center justify-center rounded-md">
              <FileText className="size-5" />
            </span>
            <div className="min-w-0">
              <a
                href={inline ? `${media.url}?inline=1` : media.url}
                target="_blank"
                rel="noopener noreferrer"
                className="link flex min-h-6 items-center gap-1.5 text-sm"
                title={media.originalName}
              >
                <span className="truncate">{media.originalName}</span>
                <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="sr-only">({inline ? "abre em nova aba" : "baixa o arquivo"})</span>
              </a>
              <p className="text-texto-suave text-xs">
                {formatBytes(media.size)} · arquivo privado (só com login no painel)
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-1">
            <button type="button" className="btn btn-secondary btn-sm min-h-11 sm:min-h-9" onClick={() => setReplacing(true)}>
              <RefreshCw aria-hidden="true" className="size-4" />
              Trocar
            </button>
            <button
              type="button"
              className="btn btn-danger-ghost btn-sm min-h-11 sm:min-h-9"
              onClick={() => {
                change(null);
                setUploadError(null);
                requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>("[data-pick]")?.focus());
              }}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Remover
            </button>
          </div>
        </div>
      ) : (
        <>
          <DropZone
            accept={accept}
            onFiles={send}
            upload={upload}
            icon={<Paperclip className="size-6" />}
            buttonLabel={media ? "Escolher outro arquivo" : "Escolher arquivo"}
            description="ou arraste o arquivo para cá · até 25 MB"
            describedBy={hint ? `${uid}-hint` : undefined}
          />
          {media && replacing && upload === null ? (
            <button type="button" className="btn btn-ghost btn-sm mt-2 min-h-11 sm:min-h-9" onClick={() => setReplacing(false)}>
              Cancelar e manter o arquivo atual
            </button>
          ) : null}
        </>
      )}

      <Messages name={name} hint={hint} error={error} uploadError={uploadError} hintId={`${uid}-hint`} />
    </div>
  );
}

// ------------------------------------------------------------------ vídeo curto (público)
export type VideoFieldProps = FieldProps & {
  defaultValue?: MediaValue | null;
  onChange?: (media: MediaValue | null) => void;
};

/**
 * Vídeo curto PÚBLICO do site (fundo de banner): MP4 ou WebM, até 30 MB. O servidor confere o tipo pelo conteúdo
 * e guarda o arquivo como chegou (não reencoda) — o que for enviado é o que o visitante baixa.
 */
export function VideoField({ name, label, defaultValue = null, hint, error, className, onChange }: VideoFieldProps) {
  const uid = useId();
  const [media, setMedia] = useState<MediaValue | null>(defaultValue);
  const [replacing, setReplacing] = useState(false);
  const { upload, setUpload, uploadError, setUploadError } = useUploader();
  const rootRef = useRef<HTMLDivElement | null>(null);

  const change = (next: MediaValue | null) => {
    if (media && media.id !== next?.id) discardMedia(media.id);
    setMedia(next);
    onChange?.(next);
  };

  const send = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const tooBig = checkSize(file, VIDEO_MAX_BYTES, "Vídeo");
    if (tooBig) return setUploadError(tooBig);
    setUploadError(null);
    setUpload({ name: file.name, progress: 0 });
    try {
      const uploaded = await uploadMedia(file, { visibility: "public", kind: "video", onProgress: (progress) => setUpload({ name: file.name, progress }) });
      change(uploaded);
      setReplacing(false);
    } catch (reason) {
      setUploadError(reason instanceof Error ? reason.message : CONNECTION_ERROR);
    } finally {
      setUpload(null);
      setUploadError((current) => (current === WAIT_MESSAGE ? null : current));
    }
  };

  const showDropZone = !media || replacing || upload !== null;

  return (
    <div ref={rootRef} role="group" aria-labelledby={`${uid}-label`} className={className}>
      <span id={`${uid}-label`} className="label">
        {label}
      </span>
      <input type="hidden" name={name} value={media?.id ?? ""} />
      <UploadGuard active={upload !== null} onBlocked={() => setUploadError(WAIT_MESSAGE)} />

      {media && !showDropZone ? (
        <div className="border-borda rounded-campo grid gap-3 border bg-superficie p-3 sm:grid-cols-[minmax(0,14rem)_1fr] sm:gap-4">
          <video src={media.url} muted loop playsInline controls preload="metadata" className="bg-detalhe-suave aspect-video w-full rounded-md object-cover" aria-label={`Prévia do vídeo ${media.originalName}`} />
          <div className="min-w-0">
            <p className="text-texto truncate text-sm font-medium" title={media.originalName}>
              {media.originalName}
            </p>
            <p className="text-texto-suave mt-1 text-xs">
              {media.mime === "video/webm" ? "WebM" : "MP4"} · {formatBytes(media.size)} · toca sem som, em repetição
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn btn-secondary btn-sm min-h-11 sm:min-h-9" onClick={() => setReplacing(true)}>
                <RefreshCw aria-hidden="true" className="size-4" />
                Trocar
              </button>
              <button
                type="button"
                className="btn btn-danger-ghost btn-sm min-h-11 sm:min-h-9"
                onClick={() => {
                  change(null);
                  setUploadError(null);
                  requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>("[data-pick]")?.focus());
                }}
              >
                <Trash2 aria-hidden="true" className="size-4" />
                Remover
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <DropZone
            accept={VIDEO_ACCEPT}
            onFiles={send}
            upload={upload}
            icon={<Film className="size-7" />}
            buttonLabel={media ? "Escolher outro vídeo" : "Escolher vídeo"}
            description="ou arraste o vídeo para cá · MP4 ou WebM, até 30 MB"
            describedBy={hint ? `${uid}-hint` : undefined}
          />
          {media && replacing && upload === null ? (
            <button type="button" className="btn btn-ghost btn-sm mt-2 min-h-11 sm:min-h-9" onClick={() => setReplacing(false)}>
              Cancelar e manter o vídeo atual
            </button>
          ) : null}
        </>
      )}

      <Messages name={name} hint={hint} error={error} uploadError={uploadError} hintId={`${uid}-hint`} />
    </div>
  );
}
