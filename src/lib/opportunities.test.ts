import { describe, expect, it } from "vitest";
import { averageTicket, conversionRate, opportunityAdvance, opportunityPendings, stageChangeText } from "./opportunities";

describe("avanço automático da oportunidade", () => {
  it("anda só para a frente", () => {
    expect(opportunityAdvance("novo_contato", "proposta_enviada")).toBe("proposta_enviada");
    expect(opportunityAdvance("negociacao", "proposta_enviada")).toBeNull();
    expect(opportunityAdvance("proposta_enviada", "proposta_aceita")).toBe("assinatura");
    expect(opportunityAdvance("assinatura", "contrato_assinado")).toBe("ganho");
    expect(opportunityAdvance("atendimento", "projeto_criado")).toBe("ganho");
  });
  it("não mexe em negociação encerrada", () => {
    expect(opportunityAdvance("perdido", "proposta_aceita")).toBeNull();
    expect(opportunityAdvance("ganho", "projeto_criado")).toBeNull();
  });
  it("registra o motivo só na perda", () => {
    expect(stageChangeText("negociacao", "perdido", { lostReason: " preço " })).toBe("Etapa: Negociação → Perdido\nMotivo: preço");
    expect(stageChangeText("atendimento", "proposta_enviada", { reason: "proposta 2026-001 enviada", lostReason: "x" })).toBe("Etapa: Atendimento → Proposta enviada (proposta 2026-001 enviada)");
  });
});

describe("pendências", () => {
  const base = { stage: "atendimento" as const, ownerId: 1, nextAction: "Ligar", nextActionDate: "2026-12-20", lastContactDay: "2026-12-14" };
  const today = "2026-12-15";
  it("nada pendente quando tem dono, ação futura e contato recente", () => {
    expect(opportunityPendings(base, today, 7)).toEqual([]);
  });
  it("aponta dono, ação, atraso e falta de retorno", () => {
    expect(opportunityPendings({ ...base, ownerId: null }, today, 7)).toEqual(["sem_responsavel"]);
    expect(opportunityPendings({ ...base, nextAction: " ", nextActionDate: null }, today, 7)).toEqual(["sem_acao"]);
    expect(opportunityPendings({ ...base, nextActionDate: "2026-12-14" }, today, 7)).toEqual(["acao_atrasada"]);
    expect(opportunityPendings({ ...base, lastContactDay: "2026-12-08" }, today, 7)).toEqual(["sem_retorno"]);
    expect(opportunityPendings({ ...base, lastContactDay: "2026-12-09" }, today, 7)).toEqual([]);
  });
  it("regra desligada e negociação encerrada não geram pendência", () => {
    expect(opportunityPendings({ ...base, lastContactDay: "2026-01-01" }, today, 0)).toEqual([]);
    expect(opportunityPendings({ ...base, stage: "ganho", ownerId: null, nextAction: "", nextActionDate: null }, today, 7)).toEqual([]);
  });
});

describe("indicadores", () => {
  it("conversão = ganhos ÷ (ganhos + perdas), sem divisão por zero", () => {
    expect(conversionRate(0, 0)).toBeNull();
    expect(conversionRate(1, 1)).toBe(0.5);
    expect(conversionRate(3, 0)).toBe(1);
  });
  it("ticket médio só com ganhos", () => {
    expect(averageTicket(0, 0)).toBeNull();
    expect(averageTicket(1000, 3)).toBe(333);
  });
});
