import { describe, expect, it } from "vitest";
import { buildAlerts, diffAlerts, type AlertData } from "./alerts";
import { defaultSettings } from "./settings";

const now = new Date("2026-12-15T15:00:00-03:00");
const empty: AlertData = { drafts: [], sent: [], receivables: [], openProjects: [], wonWithoutProject: [], delivered: [], idleClients: [] };
const rules = defaultSettings.alerts;
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
const kinds = (data: Partial<AlertData>, custom = rules) => buildAlerts({ ...empty, ...data }, custom, now).map((a) => a.kind);

describe("regras dos alertas", () => {
  it("rascunho: só depois de 24 h parado", () => {
    const draft = { id: 1, number: "2026-001", title: "Vídeo", clientName: "Ana", ownerId: 2 };
    expect(kinds({ drafts: [{ ...draft, updatedAt: hoursAgo(23) }] })).toEqual([]);
    expect(kinds({ drafts: [{ ...draft, updatedAt: hoursAgo(25) }] })).toEqual(["orcamento_rascunho"]);
  });
  it("enviado: sem resposta após 3 dias; validade a 2 dias; vencido não insiste", () => {
    const sent = { id: 1, number: "2026-001", title: "Vídeo", clientName: "", ownerId: null };
    expect(kinds({ sent: [{ ...sent, sentAt: hoursAgo(48), validUntil: "2026-12-30" }] })).toEqual([]);
    expect(kinds({ sent: [{ ...sent, sentAt: hoursAgo(72), validUntil: "2026-12-30" }] })).toEqual(["orcamento_sem_resposta"]);
    expect(kinds({ sent: [{ ...sent, sentAt: hoursAgo(24), validUntil: "2026-12-17" }] })).toEqual(["orcamento_vencendo"]);
    expect(kinds({ sent: [{ ...sent, sentAt: hoursAgo(240), validUntil: "2026-12-14" }] })).toEqual([]);
  });
  it("recebimentos e entregas: perto do prazo e atrasados", () => {
    expect(kinds({ receivables: [{ id: 1, description: "Entrada", clientName: null, dueDate: "2026-12-17" }, { id: 2, description: "Saldo", clientName: "Ana", dueDate: "2026-12-10" }, { id: 3, description: "Futuro", clientName: null, dueDate: "2026-12-30" }] })).toEqual(["parcela_vencendo", "parcela_atrasada"]);
    expect(kinds({ openProjects: [{ id: 1, title: "A", deliveryDeadline: "2026-12-16", ownerId: 1 }, { id: 2, title: "B", deliveryDeadline: "2026-12-01", ownerId: 1 }, { id: 3, title: "C", deliveryDeadline: null, ownerId: 1 }] })).toEqual(["entrega_vencendo", "entrega_atrasada"]);
  });
  it("sugestões: criar projeto, pedir avaliação (30 dias, sem avaliação) e retomar após 90 dias", () => {
    expect(kinds({ wonWithoutProject: [{ id: 1, title: "X", clientName: "Ana", clientId: 1, ownerId: 1 }] })).toEqual(["criar_projeto"]);
    const delivered = { id: 1, title: "P", ownerId: 1 };
    expect(kinds({ delivered: [{ ...delivered, deliveredAt: "2026-12-10", hasFeedback: false }, { ...delivered, id: 2, deliveredAt: "2026-12-10", hasFeedback: true }, { ...delivered, id: 3, deliveredAt: "2026-10-01", hasFeedback: false }] })).toEqual(["pedir_avaliacao"]);
    expect(kinds({ idleClients: [{ id: 1, name: "Ana", lastWorkDay: "2026-09-16", ownerId: null }, { id: 2, name: "Bia", lastWorkDay: "2026-09-17", ownerId: null }] })).toEqual(["retomar_cliente"]);
  });
  it("regras desligadas não geram alerta (atraso continua valendo)", () => {
    const off = { draftHours: 0, sentDays: 0, dueDays: 0, inactiveDays: 0, staleDays: 0, suggestProject: false, suggestReview: false };
    const data: Partial<AlertData> = {
      drafts: [{ id: 1, number: "1", title: "t", clientName: "", ownerId: null, updatedAt: hoursAgo(500) }],
      sent: [{ id: 2, number: "2", title: "t", clientName: "", ownerId: null, sentAt: hoursAgo(500), validUntil: "2026-12-16" }],
      receivables: [{ id: 1, description: "d", clientName: null, dueDate: "2026-12-16" }, { id: 2, description: "d", clientName: null, dueDate: "2026-12-01" }],
      wonWithoutProject: [{ id: 1, title: "X", clientName: "Ana", clientId: 1, ownerId: 1 }],
      delivered: [{ id: 1, title: "P", ownerId: 1, deliveredAt: "2026-12-10", hasFeedback: false }],
      idleClients: [{ id: 1, name: "Ana", lastWorkDay: "2020-01-01", ownerId: null }],
    };
    expect(kinds(data, off)).toEqual(["parcela_atrasada"]);
  });
  it("chaves estáveis e únicas: recalcular não duplica; prazo novo rearma", () => {
    const data = { ...empty, receivables: [{ id: 1, description: "Entrada", clientName: null, dueDate: "2026-12-17" }], wonWithoutProject: [{ id: 1, title: "X", clientName: "Ana", clientId: 1, ownerId: 1 }] };
    const first = buildAlerts(data, rules, now);
    const again = buildAlerts(data, rules, now);
    expect(new Set(first.map((a) => a.key)).size).toBe(first.length);
    expect(diffAlerts(again, new Set(first.map((a) => a.key)))).toEqual({ fresh: [], obsolete: [] });
    const moved = buildAlerts({ ...data, receivables: [{ ...data.receivables[0], dueDate: "2026-12-16" }], wonWithoutProject: [] }, rules, now);
    const diff = diffAlerts(moved, new Set(first.map((a) => a.key)));
    expect(diff.fresh.map((a) => a.key)).toEqual(["parcela_vencendo:1:2026-12-16"]);
    expect(diff.obsolete.sort()).toEqual(["criar_projeto:1", "parcela_vencendo:1:2026-12-17"]);
  });
});
