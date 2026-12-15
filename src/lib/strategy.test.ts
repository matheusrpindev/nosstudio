import { describe, expect, it } from "vitest";
import { filledStrategy, normalizeStrategy, normalizeStrategyShare, sharedStrategy } from "./strategy";

describe("estratégia do cliente", () => {
  it("guarda só campos conhecidos e com texto", () => {
    expect(normalizeStrategy({ publico: "  Noivas  ", tom: "   ", invasor: "x", paleta: 3 })).toEqual({ publico: "Noivas" });
    expect(normalizeStrategy(null)).toEqual({});
  });

  it("só libera campo preenchido, sem repetir e na ordem oficial", () => {
    const strategy = { publico: "Noivas", tom: "Leve" };
    expect(normalizeStrategyShare(["tom", "publico", "tom", "concorrentes", "qualquer"], strategy)).toEqual(["publico", "tom"]);
    expect(normalizeStrategyShare("tom", strategy)).toEqual([]);
  });

  it("a equipe recebe apenas o que foi liberado", () => {
    const strategy = { publico: "Noivas", concorrentes: "Estúdio X", restricoes: "Não citar preço" };
    expect(filledStrategy(strategy).map((e) => e.field)).toEqual(["publico", "concorrentes", "restricoes"]);
    const shared = sharedStrategy(strategy, ["restricoes", "tom"]);
    expect(shared).toEqual([{ field: "restricoes", label: "Restrições", text: "Não citar preço" }]);
    expect(JSON.stringify(shared)).not.toContain("Estúdio X");
    expect(sharedStrategy(strategy, [])).toEqual([]);
  });
});
