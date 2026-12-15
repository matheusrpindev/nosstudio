"use client";

/**
 * Cabine de foto do rodapé interativo — a única parte do site que usa a câmera DE VERDADE, e só às claras:
 *  - nasce desligada no painel (Editar site › Rodapé) e, no site, a câmera só liga quando a pessoa toca em
 *    "Ligar câmera" (o navegador ainda pede a permissão dele);
 *  - enquanto está ligada há um aviso visível e um botão "Desligar câmera"; ela desliga sozinha ao tirar a foto,
 *    ao fechar a cabine e ao sair da aba;
 *  - a foto é montada num <canvas> NO APARELHO, com a marca, e só sai dali se a pessoa baixar ou compartilhar.
 *    Nada é enviado ao servidor, guardado ou medido (nem clique): não há `fetch` de imagem nem `data-track` aqui.
 * Visual de câmera: moldura de visor sobre a imagem ao vivo, disparador redondo, clarão branco e som de obturador
 * no clique (sintetizado no aparelho, o mesmo do rodapé — só toca em resposta ao toque da própria pessoa).
 * Só vídeo (sem microfone). Cabeçalho: `Permissions-Policy: camera=(self)` em next.config.ts.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { FooterSound } from "./footer-experience-sound";
import { BOOTH_CARD, BOOTH_FILE_NAME, BOOTH_LOGO, boothErrorMessage, boothLayout, squareCrop } from "@/lib/site/photo-booth";

type Phase = "idle" | "starting" | "live" | "shot";

/** O logo como imagem desenhável: o SVG ganha largura/altura (sem isso alguns navegadores não o desenham no canvas). */
async function loadLogo(): Promise<HTMLImageElement | null> {
  try {
    const response = await fetch(BOOTH_LOGO.path);
    if (!response.ok) return null;
    const svg = (await response.text()).replace("<svg ", `<svg width="${BOOTH_LOGO.width}" height="${BOOTH_LOGO.height}" `);
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

export function PhotoBooth({ title, text }: { title: string; text: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [canShare, setCanShare] = useState(false);
  /** Cada foto troca a chave do clarão, para a animação recomeçar. */
  const [flash, setFlash] = useState(0);
  const soundRef = useRef<FooterSound | null>(null);

  // O som nasce num toque da pessoa ("Ligar câmera"): fora de um gesto o navegador não deixa tocar.
  const prepareSound = () => {
    if (soundRef.current) return soundRef.current.resume();
    import("./footer-experience-sound")
      .then(({ createFooterSound }) => {
        soundRef.current ??= createFooterSound();
        soundRef.current?.resume();
      })
      .catch(() => undefined);
  };

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const turnOff = useCallback(() => {
    stopCamera();
    setPhase((current) => (current === "shot" ? current : "idle"));
  }, [stopCamera]);

  // sair da aba ou desmontar: a câmera nunca fica ligada sem a pessoa estar olhando
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") turnOff();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", turnOff);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", turnOff);
      stopCamera();
      soundRef.current?.close();
      soundRef.current = null;
    };
  }, [turnOff, stopCamera]);

  const open = () => {
    setError("");
    setPhase("idle");
    dialogRef.current?.showModal();
  };

  const close = () => dialogRef.current?.close();

  const turnOn = async () => {
    setError("");
    prepareSound();
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(boothErrorMessage("unsupported"));
      return;
    }
    setPhase("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
      // a cabine foi fechada enquanto o navegador perguntava: desliga na hora
      if (!dialogRef.current?.open) {
        stream.getTracks().forEach((track) => track.stop());
        setPhase("idle");
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
      setPhase("live");
    } catch (cause) {
      stopCamera();
      setPhase("idle");
      setError(boothErrorMessage((cause as { name?: string } | null)?.name));
    }
  };

  const shoot = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const crop = video ? squareCrop(video.videoWidth, video.videoHeight) : null;
    const context = canvas?.getContext("2d");
    if (!video || !canvas || !crop || !context) return;
    const { photo, logo } = boothLayout();
    soundRef.current?.shutter();
    setFlash((count) => count + 1);
    canvas.width = BOOTH_CARD.width;
    canvas.height = BOOTH_CARD.height;
    context.fillStyle = "#F6F4EF";
    context.fillRect(0, 0, canvas.width, canvas.height);
    // espelhada, como a pessoa se viu na tela
    context.save();
    context.translate(photo.x + photo.width, photo.y);
    context.scale(-1, 1);
    context.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, photo.width, photo.height);
    context.restore();
    // cantos de visor sobre a foto (o mesmo motivo da marca)
    const inset = 34;
    const arm = 96;
    context.strokeStyle = "#F6F4EF";
    context.lineWidth = 7;
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const [cx, cy, dx, dy] of [
      [photo.x + inset, photo.y + inset, 1, 1],
      [photo.x + photo.width - inset, photo.y + inset, -1, 1],
      [photo.x + inset, photo.y + photo.height - inset, 1, -1],
      [photo.x + photo.width - inset, photo.y + photo.height - inset, -1, -1],
    ] as const) {
      context.beginPath();
      context.moveTo(cx + dx * arm, cy);
      context.lineTo(cx, cy);
      context.lineTo(cx, cy + dy * arm);
      context.stroke();
    }
    stopCamera(); // a foto já está no canvas: a câmera não precisa mais ficar ligada
    const image = await loadLogo();
    if (image) context.drawImage(image, logo.x, logo.y, logo.width, logo.height);
    setCanShare(typeof navigator.canShare === "function" && typeof File === "function" && navigator.canShare({ files: [new File([], BOOTH_FILE_NAME, { type: "image/jpeg" })] }));
    setPhase("shot");
  };

  const toBlob = () => new Promise<Blob | null>((resolve) => (canvasRef.current ? canvasRef.current.toBlob(resolve, "image/jpeg", 0.92) : resolve(null)));

  const download = async () => {
    const blob = await toBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = BOOTH_FILE_NAME;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const share = async () => {
    const blob = await toBlob();
    if (!blob) return;
    // a própria pessoa escolhe para onde vai (painel de compartilhar do aparelho); cancelar não é erro
    await navigator.share({ files: [new File([blob], BOOTH_FILE_NAME, { type: "image/jpeg" })] }).catch(() => undefined);
  };

  const live = phase === "live";
  return (
    <>
      <button type="button" className="s-fx__sound s-booth__open" onClick={open}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="s-fx__sound-icon">
          <path d="M4 8.5h3l1.5-2h7l1.5 2h3v10H4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <circle cx="12" cy="13" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
        Abrir cabine de foto
      </button>

      <dialog ref={dialogRef} className="s-booth" aria-labelledby="cabine-titulo" onClose={() => { stopCamera(); setPhase("idle"); setError(""); }}>
        <div className="s-booth__panel">
          <div className="s-booth__head">
            <h2 id="cabine-titulo" className="s-booth__title">
              {title || "Cabine de foto"}
            </h2>
            <button type="button" className="s-booth__close" onClick={close} aria-label="Fechar a cabine de foto">
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          {text ? <p className="s-booth__text">{text}</p> : null}

          <div className="s-booth__body">
            <div className="s-booth__top" aria-hidden="true">
              <span className="s-booth__stripes" />
              <span className="s-booth__lamp" data-on={live ? "" : undefined} />
            </div>
            <div className="s-booth__view" data-phase={phase}>
              {/* o vídeo só recebe imagem depois de "Ligar câmera"; sem áudio */}
              <video ref={videoRef} className="s-booth__video" playsInline muted hidden={!live} aria-label="Imagem da sua câmera, ao vivo" />
              <canvas ref={canvasRef} className="s-booth__canvas" hidden={phase !== "shot"} role="img" aria-label="Sua foto com a marca da NÓS" />
              {phase === "idle" || phase === "starting" ? (
                <p className="s-booth__placeholder">{phase === "starting" ? "Aguardando a sua permissão…" : "A câmera está desligada."}</p>
              ) : null}
              {live ? (
                <>
                  <span className="s-booth__finder" aria-hidden="true">
                    <span className="s-booth__corner" />
                    <span className="s-booth__corner" />
                    <span className="s-booth__corner" />
                    <span className="s-booth__corner" />
                    <span className="s-booth__cross" />
                  </span>
                  <p className="s-booth__on">
                    <span className="s-booth__dot" aria-hidden="true" />
                    Câmera ligada
                  </p>
                </>
              ) : null}
              {flash > 0 ? <span key={flash} className="s-booth__flash" aria-hidden="true" /> : null}
            </div>
            {live ? (
              <div className="s-booth__deck">
                <button type="button" className="s-booth__shutter" onClick={shoot} aria-label="Tirar foto">
                  <span className="s-booth__shutter-core" aria-hidden="true" />
                </button>
                <span className="s-booth__deck-label" aria-hidden="true">
                  Tirar foto
                </span>
              </div>
            ) : null}
          </div>

          <p className="s-booth__status" role="status">
            {error}
          </p>

          <div className="s-booth__actions">
            {phase === "idle" || phase === "starting" ? (
              <button type="button" className="s-btn s-btn--primary" onClick={turnOn} disabled={phase === "starting"}>
                Ligar câmera
              </button>
            ) : null}
            {live ? (
              <>
                <button type="button" className="s-btn" onClick={turnOff}>
                  Desligar câmera
                </button>
              </>
            ) : null}
            {phase === "shot" ? (
              <>
                <button type="button" className="s-btn s-btn--primary" onClick={download}>
                  Baixar foto
                </button>
                {canShare ? (
                  <button type="button" className="s-btn" onClick={share}>
                    Compartilhar
                  </button>
                ) : null}
                <button type="button" className="s-btn" onClick={turnOn}>
                  Tirar outra
                </button>
              </>
            ) : null}
          </div>
        </div>
      </dialog>
    </>
  );
}
