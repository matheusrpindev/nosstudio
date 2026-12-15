"use client";

/**
 * Editor de enquadramento: escolhe qual parte da imagem aparece no computador e no celular, cada um com a sua
 * prévia. Arrastar move, o controle "Ampliar" aproxima. Nada é cortado do arquivo — grava só posição e ampliação
 * (`src/lib/media-framing.ts`), então dá para refazer sem reenviar a foto.
 *
 * Salvar grava na hora (como o texto alternativo): se a imagem já está publicada, o site muda em seguida.
 */
import { Crosshair, Crop } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/cn";
import {
  clampFraming,
  DEFAULT_FRAMING,
  FRAMING_DEVICE_LABELS,
  FRAMING_DEVICES,
  framingStyle,
  isDefaultFraming,
  panFraming,
  ratioValue,
  ZOOM_MAX,
  ZOOM_MIN,
  type Framing,
  type FramingDevice,
  type MediaFraming,
} from "@/lib/media-framing";
import { Button } from "./button";
import { Dialog, DialogClose } from "./dialog";

/** Proporção (CSS, ex.: "16/9") da prévia de cada aparelho. Aparelho ausente não é editável neste campo. */
export type FramingFrames = Partial<Record<FramingDevice, string>>;

type EditableMedia = { id: number; url: string; alt: string; originalName: string; width: number | null; height: number | null; framing: MediaFraming | null };

/** Passo das setas do teclado, em fração da moldura. */
const KEY_STEP = 0.04;

function FramePreview({
  device,
  aspect,
  media,
  value,
  onChange,
}: {
  device: FramingDevice;
  aspect: string;
  media: EditableMedia;
  value: Framing;
  onChange: (next: Framing) => void;
}) {
  const uid = useId();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [natural, setNatural] = useState<number | null>(media.width && media.height ? media.width / media.height : null);
  const frameRatio = ratioValue(aspect);
  const imageRatio = natural ?? frameRatio;
  const label = FRAMING_DEVICE_LABELS[device];

  const pan = (dx: number, dy: number) => onChange(panFraming(value, dx, dy, imageRatio, frameRatio));

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    const frame = frameRef.current;
    if (!start || !frame) return;
    const box = frame.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    drag.current = { x: event.clientX, y: event.clientY };
    pan((event.clientX - start.x) / box.width, (event.clientY - start.y) / box.height);
  };
  const endDrag = () => {
    drag.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = { ArrowLeft: [KEY_STEP, 0], ArrowRight: [-KEY_STEP, 0], ArrowUp: [0, KEY_STEP], ArrowDown: [0, -KEY_STEP] };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    pan(move[0], move[1]);
  };

  return (
    <section aria-labelledby={`${uid}-titulo`} className="min-w-0">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 id={`${uid}-titulo`} className="text-texto text-sm font-bold">
          {label}
        </h3>
        <button
          type="button"
          className="btn btn-ghost btn-sm min-h-11 sm:min-h-9"
          disabled={isDefaultFraming(value)}
          onClick={() => onChange(DEFAULT_FRAMING)}
        >
          <Crosshair aria-hidden="true" className="size-4" />
          Centralizar
        </button>
      </div>
      <div className={cn("mx-auto", device === "mobile" ? "max-w-56" : "max-w-full")}>
        <div
          ref={frameRef}
          role="group"
          tabIndex={0}
          aria-label={`Prévia no ${label.toLowerCase()}. Arraste a imagem ou use as setas do teclado para mover.`}
          data-framing-preview={device}
          className="border-borda-forte bg-detalhe-suave focus-visible:outline-foco relative cursor-grab touch-none overflow-hidden rounded-md border select-none focus-visible:outline-2 focus-visible:outline-offset-2 active:cursor-grabbing"
          style={{ aspectRatio: aspect }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onKeyDown}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- prévia do painel; o arquivo já vem otimizado pelo upload */}
          <img
            src={media.url}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 size-full object-cover"
            style={framingStyle(value)}
            onLoad={(event) => {
              const img = event.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) setNatural(img.naturalWidth / img.naturalHeight);
            }}
          />
        </div>
      </div>
      <label htmlFor={`${uid}-zoom`} className="text-texto-suave mt-3 flex items-center justify-between text-xs font-semibold">
        <span>Ampliar</span>
        <span className="tabular-nums">{Math.round(value.zoom * 100)}%</span>
      </label>
      <input
        id={`${uid}-zoom`}
        type="range"
        min={ZOOM_MIN}
        max={ZOOM_MAX}
        step={0.01}
        value={value.zoom}
        onChange={(event) => onChange(clampFraming({ ...value, zoom: Number(event.target.value) }))}
        className="accent-primaria mt-1 h-11 w-full sm:h-8"
      />
    </section>
  );
}

export function FramingEditor({
  media,
  frames,
  save,
  onSaved,
}: {
  media: EditableMedia;
  frames: FramingFrames;
  /** Grava no servidor e devolve a mídia atualizada (ver `saveMediaFraming` em media-fields). */
  save: (id: number, framing: MediaFraming) => Promise<void>;
  onSaved: (framing: MediaFraming) => void;
}) {
  const devices = FRAMING_DEVICES.filter((device) => frames[device]);
  const initial = (): Record<FramingDevice, Framing> => ({
    desktop: media.framing?.desktop ?? DEFAULT_FRAMING,
    mobile: media.framing?.mobile ?? DEFAULT_FRAMING,
  });
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (devices.length === 0) return null;
  const adjusted = devices.some((device) => media.framing?.[device]);

  const submit = async () => {
    setSaving(true);
    setError(null);
    // aparelhos que este campo não edita continuam como estavam
    const next: MediaFraming = { ...media.framing };
    for (const device of devices) next[device] = draft[device];
    try {
      await save(media.id, next);
      onSaved(next);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar o enquadramento. Tente de novo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      size="lg"
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDraft(initial());
          setError(null);
        }
        setOpen(next);
      }}
      trigger={
        <button type="button" className="btn btn-secondary btn-sm min-h-11 sm:min-h-9">
          <Crop aria-hidden="true" className="size-4" />
          {adjusted ? "Enquadramento (ajustado)" : "Enquadrar"}
        </button>
      }
      title="Enquadramento"
      description={
        devices.length > 1
          ? "Arraste a imagem para escolher o que aparece em cada tela e use “Ampliar” para aproximar. Computador e celular são independentes. A foto não é cortada: dá para refazer quando quiser."
          : "Arraste a imagem para escolher o que aparece e use “Ampliar” para aproximar. A foto não é cortada: dá para refazer quando quiser."
      }
      footer={
        <>
          <DialogClose>
            <Button variant="secondary" disabled={saving}>
              Cancelar
            </Button>
          </DialogClose>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? "Salvando…" : "Salvar enquadramento"}
          </Button>
        </>
      }
    >
      <div className={cn("grid gap-6", devices.length > 1 && "sm:grid-cols-[minmax(0,1fr)_14rem] sm:items-start")}>
        {devices.map((device) => (
          <FramePreview
            key={device}
            device={device}
            aspect={frames[device] as string}
            media={media}
            value={draft[device]}
            onChange={(value) => setDraft((current) => ({ ...current, [device]: value }))}
          />
        ))}
      </div>
      <p className="text-texto-suave mt-4 text-xs leading-relaxed">
        As prévias mostram o formato principal em que a imagem aparece. Em outros tamanhos de tela o site usa o mesmo ponto de foco.
      </p>
      {error ? (
        <p role="alert" className="text-perigo mt-3 text-sm font-semibold">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
