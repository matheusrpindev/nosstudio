/**
 * Validações do briefing (etapa de oportunidades, alertas e resultado): duas negociações da mesma empresa, uma
 * fechada e outra em aberto; totais; alerta sem duplicar e cancelado quando perde o sentido; aviso de lead novo;
 * custos restritos; margem sem divisão por zero.
 */
import { and, eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import { alertStates, clientInteractions, clients, financeEntries, leads, notifications, opportunities, projectMembers, projects, proposals, timeEntries, users } from "@/db/schema";
import { todayISO } from "@/lib/dates";
import { resolvePeriod } from "@/lib/indicators";
import { leadFormSchema } from "@/lib/site/lead-form";
import { getTeamProjectView } from "@/server/access/projects";
import { computeAlerts, dismissAlert, listAlertsFor, syncAlerts } from "@/server/alerts";
import { setClientStrategy } from "@/server/clients/admin";
import { getIndicators } from "@/server/indicators";
import { createLead } from "@/server/leads/create-lead";
import { createProject } from "@/server/projects/admin";
import { canSeeProjectResult, getProjectResult } from "@/server/projects/result";
import { convertProposalToProject, createProposal, setProposalStatus } from "@/server/proposals/admin";
import { makeAccount, removeAccounts, type TestAccount } from "@/test/accounts";
import { createOpportunity, getOpportunity, listClientOpportunities, listOpportunityProposals, setOpportunityStage, type OpportunityInput } from "./index";

const today = todayISO();
const clientIds: number[] = [];
let admin: TestAccount;
let gestor: TestAccount;
let funcionario: TestAccount;
let freelancer: TestAccount;

beforeAll(async () => {
  admin = await makeAccount("admin");
  gestor = await makeAccount("gestor");
  funcionario = await makeAccount("funcionario");
  freelancer = await makeAccount("freelancer");
});

afterAll(async () => {
  if (clientIds.length) {
    await db.delete(financeEntries).where(inArray(financeEntries.clientId, clientIds));
    await db.delete(projects).where(inArray(projects.clientId, clientIds));
    await db.delete(proposals).where(inArray(proposals.clientId, clientIds));
    await db.delete(clients).where(inArray(clients.id, clientIds));
  }
  await db.delete(leads).where(like(leads.name, "[Teste oportunidades]%"));
  await db.delete(alertStates);
  await removeAccounts();
});

async function makeClient(name = "[Teste] Empresa") {
  const [client] = await db.insert(clients).values({ name, source: "indicacao" }).returning();
  clientIds.push(client.id);
  return client;
}

const input = (clientId: number, extra: Partial<OpportunityInput> = {}): OpportunityInput => ({
  clientId,
  title: "Vídeo institucional",
  serviceInterest: "outro",
  source: "indicacao",
  ownerId: null,
  stage: "novo_contato",
  lostReason: "",
  valueCents: 0,
  nextAction: "",
  nextActionDate: null,
  notes: "",
  ...extra,
});

async function open(clientId: number, extra: Partial<OpportunityInput> = {}) {
  const result = await createOpportunity(input(clientId, extra), admin.id, today);
  if (!result.ok) throw new Error(result.reason);
  return result.opportunity;
}

describe("oportunidades", () => {
  it("duas negociações da mesma empresa: fechar uma mantém a outra em aberto", async () => {
    const client = await makeClient();
    const first = await open(client.id, { title: "Casamento", valueCents: 500_000, ownerId: admin.id });
    const second = await open(client.id, { title: "Plano mensal", valueCents: 300_000, stage: "negociacao" });

    const won = await setOpportunityStage(first.id, "ganho", admin.id, today);
    expect(won.ok && won.changed).toBe(true);
    const rows = await listClientOpportunities(client.id, today, 7);
    expect(rows.find((row) => row.id === first.id)?.stage).toBe("ganho");
    expect(rows.find((row) => row.id === first.id)?.closedAt).toBe(today);
    expect(rows.find((row) => row.id === second.id)?.stage).toBe("negociacao");
    expect(rows.find((row) => row.id === second.id)?.closedAt).toBeNull();

    // repetir a mesma etapa não grava nada nem repete o histórico
    const history = () => db.select().from(clientInteractions).where(and(eq(clientInteractions.opportunityId, first.id), eq(clientInteractions.kind, "status")));
    const before = (await history()).length;
    const again = await setOpportunityStage(first.id, "ganho", admin.id, today);
    expect(again.ok && again.changed).toBe(false);
    expect(await history()).toHaveLength(before);

    // a outra continua com as pendências dela (sem responsável, sem próxima ação)
    const detail = await getOpportunity(second.id, today, 7);
    expect(detail?.pendings).toEqual(expect.arrayContaining(["sem_responsavel", "sem_acao"]));
  });

  it("perdido guarda o motivo; reabrir limpa motivo e data de encerramento", async () => {
    const client = await makeClient();
    const opportunity = await open(client.id);
    const lost = await setOpportunityStage(opportunity.id, "perdido", admin.id, today, "Fechou com outro estúdio");
    expect(lost.ok && lost.opportunity.lostReason).toBe("Fechou com outro estúdio");
    const reopened = await setOpportunityStage(opportunity.id, "atendimento", admin.id, today);
    expect(reopened.ok && reopened.opportunity).toMatchObject({ stage: "atendimento", lostReason: "", closedAt: null });
  });

  it("rascunho não é proposta enviada; enviar, aceitar e virar projeto fazem a negociação andar", async () => {
    const client = await makeClient();
    const other = await open(client.id, { title: "Outra frente", stage: "atendimento" });
    const created = await createProposal({ modality: "personalizada", title: "Filme de marca", clientId: client.id, newClient: null, templateId: null, userId: admin.id });
    if (!created.ok) throw new Error(created.reason);
    const [proposal] = await db.select().from(proposals).where(eq(proposals.id, created.id));
    expect(proposal.opportunityId).not.toBeNull();
    expect(proposal.opportunityId).not.toBe(other.id);
    const opportunityId = proposal.opportunityId!;
    const stage = async () => (await db.select({ stage: opportunities.stage, projectId: opportunities.projectId }).from(opportunities).where(eq(opportunities.id, opportunityId)))[0];

    expect((await stage()).stage).toBe("atendimento"); // rascunho
    expect((await setProposalStatus(created.id, "enviada", admin.id)).ok).toBe(true);
    expect((await stage()).stage).toBe("proposta_enviada");
    expect((await setProposalStatus(created.id, "aceita", admin.id)).ok).toBe(true);
    expect((await stage()).stage).toBe("assinatura");

    // na assinatura, sem projeto → sugestão de criar o projeto (uma só)
    const suggestion = async () => (await computeAlerts()).filter((alert) => alert.key === `criar_projeto:${opportunityId}`);
    expect(await suggestion()).toHaveLength(1);

    const converted = await convertProposalToProject(created.id, admin.id);
    expect(converted.ok).toBe(true);
    const after = await stage();
    expect(after.stage).toBe("ganho");
    expect(after.projectId).not.toBeNull();
    expect(await suggestion()).toHaveLength(0);
    expect((await listOpportunityProposals(opportunityId)).map((row) => row.id)).toEqual([created.id]);
    // a outra negociação da mesma empresa não foi tocada
    expect((await getOpportunity(other.id, today, 7))?.stage).toBe("atendimento");
  });

  it("orçamento novo entra na negociação indicada — mas só se for do mesmo cliente", async () => {
    const client = await makeClient();
    const stranger = await makeClient("[Teste] Outra empresa");
    const mine = await open(client.id);
    const foreign = await open(stranger.id);
    const ok = await createProposal({ modality: "personalizada", title: "A", clientId: client.id, newClient: null, templateId: null, userId: admin.id, opportunityId: mine.id });
    const crossed = await createProposal({ modality: "personalizada", title: "B", clientId: client.id, newClient: null, templateId: null, userId: admin.id, opportunityId: foreign.id });
    if (!ok.ok || !crossed.ok) throw new Error("orçamento não criado");
    const rows = await db.select({ id: proposals.id, opportunityId: proposals.opportunityId }).from(proposals).where(inArray(proposals.id, [ok.id, crossed.id]));
    expect(rows.find((row) => row.id === ok.id)?.opportunityId).toBe(mine.id);
    expect(rows.find((row) => row.id === crossed.id)?.opportunityId).not.toBe(foreign.id);
    expect(await listOpportunityProposals(foreign.id)).toHaveLength(0);
  });

  it("indicadores: totais batem e a conversão não divide por zero", async () => {
    const period = resolvePeriod("mes", today);
    const empty = await getIndicators(period, { owner: funcionario.id }, today, 7, { finance: false });
    expect(empty.opportunities).toMatchObject({ won: 0, lost: 0, conversion: null, averageTicketCents: null, openValueCents: 0 });
    expect(empty.billing).toBeNull();

    const client = await makeClient();
    await open(client.id, { ownerId: gestor.id, valueCents: 100_000, stage: "negociacao" });
    await open(client.id, { ownerId: gestor.id, valueCents: 400_000, stage: "ganho" });
    await open(client.id, { ownerId: gestor.id, valueCents: 200_000, stage: "ganho" });
    await open(client.id, { ownerId: gestor.id, valueCents: 900_000, stage: "perdido", lostReason: "Preço" });
    const mine = await getIndicators(period, { owner: gestor.id }, today, 7, { finance: true });
    expect(mine.opportunities).toMatchObject({ opened: 4, won: 2, lost: 1, wonValueCents: 600_000, averageTicketCents: 300_000, openCount: 1, openValueCents: 100_000 });
    expect(mine.opportunities.conversion).toBeCloseTo(2 / 3);
    expect(mine.billing).not.toBeNull();
    expect(mine.clients.recurring).toBeGreaterThanOrEqual(1);
  });
});

describe("alertas", () => {
  const mineOnly = (key: string) => db.select().from(notifications).where(eq(notifications.dedupeKey, key));

  it("avisa uma vez só, respeita o módulo e some quando perde o sentido", async () => {
    const client = await makeClient();
    const opportunity = await open(client.id, { ownerId: admin.id, stage: "ganho", title: "Evento fechado" });
    const key = `criar_projeto:${opportunity.id}`;
    expect((await computeAlerts()).filter((alert) => alert.key === key)).toHaveLength(1);

    await syncAlerts();
    await syncAlerts();
    const notices = await mineOnly(key);
    expect(notices).toHaveLength(1); // sem duplicata, e só para a responsável
    expect(notices[0].userId).toBe(admin.id);

    // funcionário não vê Clientes por inteiro: nem lista nem dispensa
    expect((await listAlertsFor(funcionario)).some((alert) => alert.key === key)).toBe(false);
    expect(await dismissAlert(funcionario, key)).toBe(false);
    expect(await dismissAlert(admin, "criar_projeto:999999999")).toBe(false);
    expect((await listAlertsFor(admin)).some((alert) => alert.key === key)).toBe(true);

    // criar o projeto resolve: o alerta deixa de existir e o aviso não lido é cancelado
    await createProject(
      { title: "Evento fechado", clientId: client.id, proposalId: null, serviceType: "outro", stage: "briefing", ownerId: null, location: "", eventDate: null, shootDeadline: null, deliveryDeadline: null, deliveredAt: null, driveUrl: "", galleryUrl: "", referencesUrl: "", finalFilesUrl: "", links: [], backupStatus: "pendente", backupNote: "", notes: "" },
      today,
      admin.id,
      opportunity.id,
    );
    expect((await computeAlerts()).some((alert) => alert.key === key)).toBe(false);
    await syncAlerts();
    expect(await mineOnly(key)).toHaveLength(0);
    expect(await db.select().from(alertStates).where(eq(alertStates.key, key))).toHaveLength(0);
  });

  it("alerta dispensado não volta nem avisa de novo", async () => {
    const client = await makeClient();
    const opportunity = await open(client.id, { stage: "ganho", title: "Sem dono" });
    const key = `criar_projeto:${opportunity.id}`;
    await syncAlerts();
    expect((await mineOnly(key)).some((notice) => notice.userId === admin.id)).toBe(true); // sem responsável → admins
    expect(await dismissAlert(admin, key)).toBe(true);
    expect((await listAlertsFor(admin)).some((alert) => alert.key === key)).toBe(false);
    await syncAlerts();
    expect(await mineOnly(key)).toHaveLength(0);
  });

  it("lead novo: aviso no painel para quem vê Leads, sem dado pessoal no texto", async () => {
    const lead = await createLead(
      leadFormSchema.parse({ name: "[Teste oportunidades] Maria Exemplo", whatsapp: "(11) 98765-0000", email: "maria-teste@exemplo.org", serviceInterest: "fotografia", consent: "on", message: "Quero um orçamento." }),
      "2026-01",
    );
    const notices = await db.select().from(notifications).where(and(eq(notifications.type, "lead_novo"), eq(notifications.href, `/painel/leads/${lead.id}`)));
    const recipients = new Set(notices.map((notice) => notice.userId));
    expect(recipients.has(admin.id)).toBe(true);
    expect(recipients.has(freelancer.id)).toBe(false);
    for (const notice of notices) expect(`${notice.title} ${notice.body}`).not.toMatch(/Maria|11987650000|exemplo\.org/);
  });
});

describe("resultado real do projeto", () => {
  it("só admin/sócio com o financeiro veem custos e margem", () => {
    expect(canSeeProjectResult(admin)).toBe(true);
    expect(canSeeProjectResult(gestor)).toBe(false);
    expect(canSeeProjectResult(funcionario)).toBe(false);
    expect(canSeeProjectResult(freelancer)).toBe(false);
  });

  it("soma horas ao custo interno, separa recebido de a receber e não divide por zero", async () => {
    const client = await makeClient();
    const [project] = await db.insert(projects).values({ title: "[Teste] Resultado", clientId: client.id, serviceType: "outro" }).returning();
    const empty = await getProjectResult(project.id);
    expect(empty?.real).toMatchObject({ revenueCents: 0, resultCents: 0, margin: null });
    expect(empty?.planned).toBeNull();

    await db.update(users).set({ hourlyCostCents: 5_000 }).where(eq(users.id, funcionario.id));
    await db.update(users).set({ hourlyCostCents: 9_000 }).where(eq(users.id, freelancer.id));
    await db.insert(timeEntries).values([
      { projectId: project.id, userId: funcionario.id, date: today, minutes: 120 },
      { projectId: project.id, userId: freelancer.id, date: today, minutes: 600 }, // freelancer custa pelo lançamento, não pelas horas
    ]);
    await db.insert(financeEntries).values([
      { type: "receita", category: "servico", description: "Entrada", amountCents: 60_000, dueDate: today, paidAt: today, clientId: client.id, projectId: project.id },
      { type: "receita", category: "servico", description: "Saldo", amountCents: 40_000, dueDate: today, clientId: client.id, projectId: project.id },
      { type: "despesa", category: "freelancer", description: "Editor", amountCents: 20_000, dueDate: today, clientId: client.id, projectId: project.id },
    ]);
    const result = (await getProjectResult(project.id))!.real;
    expect(result).toMatchObject({ revenueCents: 100_000, receivedCents: 60_000, toReceiveCents: 40_000, laborCents: 10_000, freelancersCents: 20_000, totalCostCents: 30_000, resultCents: 70_000 });
    expect(result.margin).toBeCloseTo(0.7);
  });
});

describe("estratégia do cliente na Área da Equipe", () => {
  it("a equipe escalada recebe só os campos liberados", async () => {
    const client = await makeClient();
    await setClientStrategy(client.id, { publico: "Noivas de 25 a 35", concorrentes: "Estúdio Rival", tom: "Leve" }, ["publico"]);
    const [project] = await db.insert(projects).values({ title: "[Teste] Estratégia", clientId: client.id, serviceType: "outro" }).returning();
    await db.insert(projectMembers).values({ projectId: project.id, userId: freelancer.id, role: "Editor" });
    const view = await getTeamProjectView(freelancer, project.id);
    expect(view?.clientStrategy).toEqual([{ field: "publico", label: "Público", text: "Noivas de 25 a 35" }]);
    expect(JSON.stringify(view)).not.toContain("Estúdio Rival");
    // quem não está escalado não recebe nada
    expect(await getTeamProjectView(funcionario, project.id)).toBeNull();
  });
});
