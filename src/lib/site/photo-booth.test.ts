import { describe, expect, it } from "vitest";
import { BOOTH_CARD, boothErrorMessage, boothLayout, squareCrop } from "./photo-booth";

describe("cabine de foto", () => {
  it("recorta um quadrado centralizado, em pé ou deitado", () => {
    expect(squareCrop(1280, 720)).toEqual({ x: 280, y: 0, width: 720, height: 720 });
    expect(squareCrop(720, 1280)).toEqual({ x: 0, y: 280, width: 720, height: 720 });
    expect(squareCrop(0, 720)).toBeNull();
    expect(squareCrop(Number.NaN, 720)).toBeNull();
  });

  it("foto e logo cabem no cartão, sem se sobrepor", () => {
    const { photo, logo } = boothLayout();
    expect(photo.x + photo.width).toBeLessThanOrEqual(BOOTH_CARD.width);
    expect(logo.y).toBeGreaterThanOrEqual(photo.y + photo.height);
    expect(logo.y + logo.height).toBeLessThanOrEqual(BOOTH_CARD.height);
    expect(logo.x).toBeGreaterThanOrEqual(BOOTH_CARD.margin);
    expect(logo.x * 2 + logo.width).toBe(BOOTH_CARD.width);
  });

  it("explica por que a câmera não ligou", () => {
    expect(boothErrorMessage("NotAllowedError")).toMatch(/não foi liberada/);
    expect(boothErrorMessage("NotFoundError")).toMatch(/Não encontramos/);
    expect(boothErrorMessage(undefined)).toMatch(/Tente de novo/);
  });
});
