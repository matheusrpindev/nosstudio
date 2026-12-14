import { describe, expect, it } from "vitest";
import { reductionSteps } from "./prepare-image";

const area = (step: { width: number; height: number }) => step.width * step.height;

describe("reductionSteps — passos da redução da foto no navegador", () => {
  it("foto de 24 MP: um passo só, direto para 4096 px no lado maior", () => {
    expect(reductionSteps(6000, 4000)).toEqual([{ width: 4096, height: 2731 }]);
  });

  it("foto de 61 MP: primeiro pela metade (qualidade), depois o tamanho final", () => {
    expect(reductionSteps(9504, 6336)).toEqual([
      { width: 4752, height: 3168 },
      { width: 4096, height: 2731 },
    ]);
  });

  it("nenhum passo passa da área de canvas que o Safari do iPhone aguenta", () => {
    for (const [width, height] of [[11648, 8736], [9504, 6336], [8256, 5504], [12000, 1000], [4284, 5712]] as const) {
      for (const step of reductionSteps(width, height)) expect(area(step)).toBeLessThanOrEqual(16_000_000);
    }
  });

  it("foto vertical: o lado maior é a altura", () => {
    const steps = reductionSteps(3024, 4032);
    expect(steps.at(-1)).toEqual({ width: 3024, height: 4032 }); // já cabe: mantém o tamanho
    expect(reductionSteps(4284, 5712).at(-1)).toEqual({ width: 3072, height: 4096 });
  });

  it("mantém a proporção (sem esticar)", () => {
    for (const [width, height] of [[6000, 4000], [9504, 6336], [5712, 4284], [8000, 2000]] as const) {
      const last = reductionSteps(width, height).at(-1)!;
      expect(Math.abs(last.width / last.height - width / height)).toBeLessThan(0.002);
    }
  });
});
