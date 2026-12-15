/**
 * Cabine de foto do rodapé — a conta da foto final (pura, testada). A foto é montada NO APARELHO do visitante:
 * um cartão claro, a imagem da câmera em quadrado e a marca embaixo. Nada disto passa pelo servidor.
 */
export const BOOTH_CARD = { width: 1080, height: 1350, margin: 54 } as const;
/** Proporção do logo completo (`public/brand/nos-studio-completo-*.svg`, viewBox 1404 × 818). */
export const BOOTH_LOGO = { path: "/brand/nos-studio-completo-roxo.svg", width: 1404, height: 818 } as const;
export const BOOTH_FILE_NAME = "nos-studio-foto.jpg";

export type Rect = { x: number; y: number; width: number; height: number };

/** Recorte quadrado e centralizado do quadro da câmera (qualquer proporção; nunca sai do quadro). */
export function squareCrop(sourceWidth: number, sourceHeight: number): Rect | null {
  if (!(sourceWidth > 0) || !(sourceHeight > 0)) return null;
  const side = Math.min(sourceWidth, sourceHeight);
  return { x: Math.round((sourceWidth - side) / 2), y: Math.round((sourceHeight - side) / 2), width: side, height: side };
}

/** Onde cada parte entra no cartão: a foto no alto, o logo centralizado na faixa de baixo. */
export function boothLayout(): { photo: Rect; logo: Rect } {
  const { width, height, margin } = BOOTH_CARD;
  const side = width - margin * 2;
  const photo = { x: margin, y: margin, width: side, height: side };
  const band = height - (photo.y + photo.height);
  const logoHeight = Math.round(band * 0.72);
  const logoWidth = Math.round((logoHeight * BOOTH_LOGO.width) / BOOTH_LOGO.height);
  return { photo, logo: { x: Math.round((width - logoWidth) / 2), y: photo.y + photo.height + Math.round((band - logoHeight) / 2), width: logoWidth, height: logoHeight } };
}

/** Mensagem para quando a câmera não liga (nome do erro do navegador → texto claro). */
export function boothErrorMessage(errorName: string | undefined): string {
  switch (errorName) {
    case "NotAllowedError":
    case "SecurityError":
      return "A câmera não foi liberada. Se quiser tentar de novo, permita o uso da câmera para este site nas configurações do navegador.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "Não encontramos uma câmera neste aparelho.";
    case "NotReadableError":
    case "AbortError":
      return "A câmera está em uso por outro aplicativo. Feche-o e tente de novo.";
    case "unsupported":
      return "Este navegador não permite usar a câmera por aqui.";
    default:
      return "Não foi possível ligar a câmera. Tente de novo.";
  }
}
