import { describe, expect, it } from "vitest";
import { clampFraming, DEFAULT_FRAMING, framingVars, mediaFramingSchema, panFraming, parseMediaFraming, ratioValue } from "./media-framing";

describe("enquadramento de imagem", () => {
  it("limita posição e ampliação", () => {
    expect(clampFraming({ x: -20, y: 140, zoom: 9 })).toEqual({ x: 0, y: 100, zoom: 3 });
    expect(clampFraming({ x: 33.3333, y: 50, zoom: 0.2 })).toEqual({ x: 33.3, y: 50, zoom: 1 });
  });

  it("não grava o enquadramento padrão", () => {
    expect(mediaFramingSchema.parse({ desktop: DEFAULT_FRAMING, mobile: DEFAULT_FRAMING })).toBeNull();
    expect(mediaFramingSchema.parse({ desktop: DEFAULT_FRAMING, mobile: { x: 10, y: 50, zoom: 1 } })).toEqual({ mobile: { x: 10, y: 50, zoom: 1 } });
  });

  it("recusa valores que não são números e ignora JSON estragado do banco", () => {
    expect(mediaFramingSchema.safeParse({ desktop: { x: "10", y: 5, zoom: 1 } }).success).toBe(false);
    expect(mediaFramingSchema.safeParse({ desktop: { x: Number.NaN, y: 5, zoom: 1 } }).success).toBe(false);
    expect(parseMediaFraming("lixo")).toBeNull();
    expect(parseMediaFraming(null)).toBeNull();
    expect(parseMediaFraming({ desktop: { x: 20, y: 30, zoom: 1.5 } })).toEqual({ desktop: { x: 20, y: 30, zoom: 1.5 } });
  });

  it("gera só as variáveis CSS do aparelho ajustado", () => {
    expect(framingVars(null)).toBeUndefined();
    expect(framingVars({ desktop: DEFAULT_FRAMING })).toBeUndefined();
    expect(framingVars({ mobile: { x: 0, y: 25, zoom: 2 } })).toEqual({ "--enq-mx": "0%", "--enq-my": "25%", "--enq-mz": "2" });
  });

  it("lê proporções CSS", () => {
    expect(ratioValue("16/9")).toBeCloseTo(16 / 9);
    expect(ratioValue("4 / 5")).toBeCloseTo(0.8);
    expect(ratioValue("abc")).toBe(1);
  });

  describe("arrastar", () => {
    it("sem ampliação, só anda no eixo em que a imagem sobra", () => {
      // imagem 2:1 numa moldura 1:1 → sobra na horizontal; passeio = 2 − 1 = 1 moldura
      const moved = panFraming(DEFAULT_FRAMING, 0.25, 0.25, 2, 1);
      expect(moved).toEqual({ x: 25, y: 50, zoom: 1 });
    });

    it("arrastar para a direita mostra mais do lado esquerdo e para na borda", () => {
      expect(panFraming(DEFAULT_FRAMING, 5, 0, 2, 1).x).toBe(0);
      expect(panFraming(DEFAULT_FRAMING, -5, 0, 2, 1).x).toBe(100);
    });

    it("com ampliação, anda nos dois eixos", () => {
      // imagem e moldura 1:1, zoom 2 → janela = 0,5; passeio = 0,5; mover 0,1 moldura = 0,05 de imagem = 10%
      const moved = panFraming({ x: 50, y: 50, zoom: 2 }, 0.1, -0.1, 1, 1);
      expect(moved).toEqual({ x: 40, y: 60, zoom: 2 });
    });
  });
});
