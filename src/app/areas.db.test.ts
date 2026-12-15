/**
 * ÁREA DO CLIENTE e ÁREA DA EQUIPE, no banco de teste: cada conta só alcança o que é dela, e nada interno
 * (notas, custos, comentários internos) sai para o cliente. Textos-sentinela "SEGREDO-…" marcam o que não pode vazar.
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const browser = vi.hoisted(() => ({ token: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (browser.token && name.endsWith("nos_session") ? { name, value: browser.token } : undefined), set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));
vi.mock("next/server", () => ({ connection: async () => {}, after: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} }));

import { db } from "@/db";
import { clients, contracts, financeEntries, notifications, projectUploads, projects, reviewVersions, tasks, timeEntries } from "@/db/schema";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { linkClientUser, setProjectMember } from "@/server/access/members";
import { getClientHome, getClientProjectDetail } from "@/server/client-area";
import { addReviewComment, addReviewVersion, createReviewItem, getReviewThread } from "@/server/reviews";
import { getTeamProjectDetail, listMyTasks } from "@/server/team";
import { makeAccount, outcome, removeAccounts, type TestAccount } from "@/test/accounts";
import { commentReviewAction, decideReviewAction } from "./cliente/actions";
import { commentProjectAction, logTimeAction, registerUploadAction, teamReviewNoteAction, teamStageAction, toggleMyTaskAction } from "./equipe/actions";

const SECRET = "SEGREDO";
const TODAY = "2026-12-15";
const who = {} as Record<"admin" | "cliA" | "cliB" | "freeA" | "freeB" | "funcA", TestAccount>;
let clientA = 0;
let clientB = 0;
let PA = 0;
let PB = 0;
let itemA = 0;

const form = (values: Record<string, string | number>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, String(value));
  return data;
};
const run = (action: (prev: ActionState, data: FormData) => Promise<ActionState>, values: Record<string, string | number>) => outcome(() => action(initialActionState, form(values)));
const versionsOf = async (itemId: number) => (await db.select().from(reviewVersions).where(eq(reviewVersions.itemId, itemId))).sort((a, b) => a.number - b.number);

beforeAll(async () => {
  [clientA, clientB] = (
    await db
      .insert(clients)
      .values([{ name: "[Teste] Área A", notes: `${SECRET}-NOTA-A` }, { name: "[Teste] Área B", notes: `${SECRET}-NOTA-B` }])
      .returning({ id: clients.id })
  ).map((row) => row.id);
  who.admin = await makeAccount("admin");
  who.cliA = await makeAccount("cliente");
  who.cliB = await makeAccount("cliente");
  who.freeA = await makeAccount("freelancer");
  who.freeB = await makeAccount("freelancer");
  who.funcA = await makeAccount("funcionario");
  const project = (title: string, clientId: number) => ({
    title: `[Teste] ${title}`,
    clientId,
    ownerId: who.admin.id,
    notes: `${SECRET}-NOTA-INTERNA-${title}`,
    driveUrl: `https://drive.example/${SECRET}-DRIVE-${title}`,
    galleryUrl: `https://galeria.example/galeria-${title}`,
    finalFilesUrl: `https://drive.example/finais-${title}`,
    uploadUrl: `https://drive.example/envio-${title}`,
    teamBrief: `Orientações ${title}`,
    deliveryDeadline: "2026-12-30",
  });
  [PA, PB] = (await db.insert(projects).values([project("PA", clientA), project("PB", clientB)]).returning({ id: projects.id })).map((row) => row.id);
  await db.insert(financeEntries).values([
    { type: "despesa", category: "freelancer", description: `${SECRET}-CACHE`, amountCents: 99_900, dueDate: "2026-12-01", projectId: PA },
    { type: "receita", category: "servico", description: "Parcela 1", amountCents: 150_000, dueDate: "2026-12-20", projectId: PA },
  ]);
  await db.insert(contracts).values([
    { title: "Contrato enviado", projectId: PA, clientId: clientA, status: "enviado" },
    { title: `${SECRET}-RASCUNHO`, projectId: PA, clientId: clientA, status: "rascunho" },
  ] as (typeof contracts.$inferInsert)[]);
  await linkClientUser(clientA, who.cliA.id, who.admin);
  await linkClientUser(clientB, who.cliB.id, who.admin);
  await setProjectMember(PA, who.freeA.id, { role: "Fotógrafo", canUpload: true }, who.admin);
  await setProjectMember(PB, who.freeB.id, { role: "Filmmaker", canUpload: true }, who.admin);
  await setProjectMember(PA, who.funcA.id, { role: "Editor", canEdit: true }, who.admin);
  await db.insert(tasks).values([
    { title: "[Teste] tarefa do freeA", projectId: PA, ownerId: who.freeA.id, dueDate: "2026-12-18" },
    { title: `${SECRET}-TAREFA-DE-OUTRO`, projectId: PA, ownerId: who.admin.id },
  ]);
  itemA = await createReviewItem(PA, { title: "Vídeo principal", kind: "video", url: "https://video.example/v1", note: "" }, who.admin);
  const [v1] = await versionsOf(itemA);
  await addReviewComment(v1, { body: `${SECRET}-NOTA-INTERNA-DA-VERSAO`, videoSeconds: null, internal: true }, who.admin, "nos");
  await addReviewComment(v1, { body: "Resposta ao cliente", videoSeconds: 12, internal: false }, who.admin, "nos");
});

afterAll(async () => {
  await db.delete(financeEntries).where(inArray(financeEntries.projectId, [PA, PB]));
  await db.delete(contracts).where(inArray(contracts.projectId, [PA, PB]));
  await db.delete(tasks).where(inArray(tasks.projectId, [PA, PB]));
  await db.delete(projects).where(inArray(projects.id, [PA, PB]));
  await db.delete(clients).where(inArray(clients.id, [clientA, clientB]));
  await removeAccounts();
});

describe("Área do Cliente: o que sai", () => {
  it("cada conta vê só os projetos do próprio cliente; projeto alheio é 'não existe'", async () => {
    const homeA = await getClientHome(who.cliA, TODAY, "NÓS");
    expect(homeA.projects.map((project) => project.id)).toEqual([PA]);
    expect(homeA.pending.map((review) => review.id)).toEqual([itemA]);
    const homeB = await getClientHome(who.cliB, TODAY, "NÓS");
    expect(homeB.projects.map((project) => project.id)).toEqual([PB]);
    expect(homeB.pending).toEqual([]);
    expect(await getClientProjectDetail(who.cliB, PA, TODAY, "NÓS")).toBeNull();
    expect(await getClientHome(who.freeA, TODAY, "NÓS")).toMatchObject({ projects: [], pending: [] });
  });

  it("sem liberação: nada de datas, arquivos, contratos ou cobranças — e nenhum texto interno, nem o nome de quem escreveu pela NÓS", async () => {
    const detail = await getClientProjectDetail(who.cliA, PA, TODAY, "NÓS");
    expect(detail).not.toBeNull();
    expect(detail?.project.deliveryDeadline).toBeNull();
    expect(detail?.files).toEqual([]);
    expect(detail?.contracts).toEqual([]);
    expect(detail?.charges).toEqual([]);
    expect((await getClientHome(who.cliA, TODAY, "NÓS")).upcoming).toEqual([]);
    const json = JSON.stringify([detail, await getClientHome(who.cliA, TODAY, "NÓS")]);
    expect(json).not.toContain(SECRET);
    expect(json).not.toContain(who.admin.name);
    expect(detail?.reviews[0].versions[0].comments.map((comment) => [comment.author, comment.body, comment.videoSeconds])).toEqual([["NÓS", "Resposta ao cliente", 12]]);
  });

  it("com liberação: só o que foi marcado — cobranças mostram receitas (nunca despesas) e contratos só enviados/assinados", async () => {
    await db.update(projects).set({ clientShare: { schedule: true, files: true, contracts: true, billing: true } }).where(eq(projects.id, PA));
    const detail = await getClientProjectDetail(who.cliA, PA, TODAY, "NÓS");
    expect(detail?.project.deliveryDeadline).toBe("2026-12-30");
    expect(detail?.files.map((file) => file.label)).toEqual(["Galeria", "Arquivos finais"]);
    expect(detail?.contracts.map((contract) => contract.title)).toEqual(["Contrato enviado"]);
    expect(detail?.charges).toEqual([{ description: "Parcela 1", amountCents: 150_000, dueDate: "2026-12-20", paid: false }]);
    expect((await getClientHome(who.cliA, TODAY, "NÓS")).upcoming).toEqual([{ projectId: PA, title: "[Teste] PA", deliveryDeadline: "2026-12-30" }]);
    expect(JSON.stringify(detail)).not.toContain(SECRET);
    // a liberação de um projeto não vale para o outro
    expect((await getClientProjectDetail(who.cliB, PB, TODAY, "NÓS"))?.files).toEqual([]);
  });
});

describe("Área do Cliente: aprovação por versão", () => {
  it("conta de OUTRO cliente não comenta nem decide (404), e outros perfis nem entram", async () => {
    const [v1] = await versionsOf(itemA);
    browser.token = who.cliB.token;
    expect(await run(commentReviewAction, { versionId: v1.id, body: "invasão", videoTime: "" })).toBe("NOT_FOUND");
    expect(await run(decideReviewAction, { versionId: v1.id, decision: "aprovado", body: "", confirm: "on" })).toBe("NOT_FOUND");
    browser.token = who.freeA.token;
    expect(await run(decideReviewAction, { versionId: v1.id, decision: "aprovado", body: "", confirm: "on" })).toBe("REDIRECT:/equipe");
    browser.token = who.admin.token;
    expect(await run(decideReviewAction, { versionId: v1.id, decision: "aprovado", body: "", confirm: "on" })).toBe("REDIRECT:/painel");
    browser.token = null;
    expect(await run(decideReviewAction, { versionId: v1.id, decision: "aprovado", body: "", confirm: "on" })).toBe("REDIRECT:/login");
    expect((await versionsOf(itemA))[0].status).toBe("aguardando");
  });

  it("pedir ajustes exige a confirmação do responsável e o texto; fica registrado quem e quando, e a gestão é avisada", async () => {
    const [v1] = await versionsOf(itemA);
    browser.token = who.cliA.token;
    expect(await run(decideReviewAction, { versionId: v1.id, decision: "ajustes", body: "Trocar a música" })).toMatchObject({ ok: false });
    expect(await run(decideReviewAction, { versionId: v1.id, decision: "ajustes", body: "", confirm: "on" })).toMatchObject({ ok: false });
    expect(await run(commentReviewAction, { versionId: v1.id, body: "Aqui o corte ficou seco", videoTime: "1:23" })).toMatchObject({ ok: true });
    expect(await run(commentReviewAction, { versionId: v1.id, body: "tempo inválido", videoTime: "1:99" })).toMatchObject({ ok: false });
    expect(await run(decideReviewAction, { versionId: v1.id, decision: "ajustes", body: "Trocar a música", confirm: "on" })).toMatchObject({ ok: true });
    const [after] = await versionsOf(itemA);
    expect(after).toMatchObject({ status: "ajustes", decidedBy: who.cliA.id, decidedByName: who.cliA.name });
    expect(after.decidedAt).toBeInstanceOf(Date);
    const thread = await getReviewThread(itemA);
    const mine = thread?.versions[0].comments.filter((comment) => comment.side === "cliente") ?? [];
    expect(mine.map((comment) => [comment.body, comment.videoSeconds, comment.internal])).toEqual([
      ["Aqui o corte ficou seco", 83, false],
      ["Trocar a música", null, false],
    ]);
    const bell = await db.select().from(notifications).where(eq(notifications.userId, who.admin.id));
    expect(bell.filter((row) => row.type === "aprovacao" && row.href === `/painel/projetos/${PA}#aprovacoes`)).toHaveLength(1);
  });

  it("material trocado: a versão antiga vira histórico, a nova abre outra aprovação; só a versão atual aceita decisão", async () => {
    expect(await addReviewVersion(itemA, { url: "https://video.example/v2", note: "Música trocada" }, who.admin)).toBe(2);
    const [v1, v2] = await versionsOf(itemA);
    expect([v1.status, v2.status]).toEqual(["substituida", "aguardando"]);
    browser.token = who.cliA.token;
    expect(await run(decideReviewAction, { versionId: v1.id, decision: "aprovado", body: "", confirm: "on" })).toMatchObject({ ok: false });
    expect(await run(commentReviewAction, { versionId: v1.id, body: "na antiga", videoTime: "" })).toMatchObject({ ok: false });
    expect(await run(decideReviewAction, { versionId: v2.id, decision: "aprovado", body: "", confirm: "on" })).toMatchObject({ ok: true });
    expect((await versionsOf(itemA)).map((version) => version.status)).toEqual(["substituida", "aprovado"]);
    // aprovado: não muda mais, nem aceita comentário
    expect(await run(decideReviewAction, { versionId: v2.id, decision: "ajustes", body: "mudei de ideia", confirm: "on" })).toMatchObject({ ok: false });
    expect(await run(commentReviewAction, { versionId: v2.id, body: "depois de aprovar", videoTime: "" })).toMatchObject({ ok: false });
    // o histórico continua lá para o cliente, sem a nota interna
    const detail = await getClientProjectDetail(who.cliA, PA, TODAY, "NÓS");
    expect(detail?.reviews[0].versions.map((version) => [version.number, version.status])).toEqual([[2, "aprovado"], [1, "substituida"]]);
    expect(JSON.stringify(detail)).not.toContain(SECRET);
    expect((await getClientHome(who.cliA, TODAY, "NÓS")).pending).toEqual([]);
  });
});

describe("Área da Equipe", () => {
  it("o freelancer só vê o trabalho dele: projeto em que está, tarefas dele, pasta de envio se pode enviar — nada da administração", async () => {
    expect((await listMyTasks(who.freeA)).map((task) => task.title)).toEqual(["[Teste] tarefa do freeA"]);
    expect(await listMyTasks(who.freeB)).toEqual([]);
    expect(await getTeamProjectDetail(who.freeA, PB)).toBeNull();
    expect(await getTeamProjectDetail(who.cliA, PA)).toBeNull();
    const detail = await getTeamProjectDetail(who.freeA, PA);
    expect(detail?.uploadUrl).toBe("https://drive.example/envio-PA");
    expect(detail?.project.teamBrief).toBe("Orientações PA");
    expect(JSON.stringify([detail?.project, detail?.tasks, detail?.uploadUrl])).not.toContain(SECRET);
    // o funcionário está no projeto mas sem "enviar": não recebe a pasta
    expect((await getTeamProjectDetail(who.funcA, PA))?.uploadUrl).toBe("");
  });

  it("'Envio concluído' registra o link, abre a tarefa de conferência para o responsável e avisa no sino — só em projeto em que a pessoa pode enviar", async () => {
    browser.token = who.freeB.token;
    expect(await run(registerUploadAction, { projectId: PA, url: "https://drive.example/invasao", note: "" })).toBe("NOT_FOUND");
    browser.token = who.funcA.token; // está no projeto, mas sem "enviar"
    expect(await run(registerUploadAction, { projectId: PA, url: "https://drive.example/sem-permissao", note: "" })).toBe("NOT_FOUND");
    browser.token = who.cliA.token;
    expect(await run(registerUploadAction, { projectId: PA, url: "https://drive.example/cliente", note: "" })).toBe("REDIRECT:/cliente");
    browser.token = who.freeA.token;
    expect(await run(registerUploadAction, { projectId: PA, url: "javascript:alert(1)", note: "" })).toMatchObject({ ok: false });
    expect(await run(registerUploadAction, { projectId: PA, url: "https://drive.example/brutos-dia-1", note: "Cartões A e B" })).toMatchObject({ ok: true });
    const uploads = await db.select().from(projectUploads).where(eq(projectUploads.projectId, PA));
    expect(uploads.map((row) => [row.userId, row.url, row.note])).toEqual([[who.freeA.id, "https://drive.example/brutos-dia-1", "Cartões A e B"]]);
    const check = (await db.select().from(tasks).where(eq(tasks.projectId, PA))).filter((task) => task.title.startsWith("Conferir arquivos enviados"));
    expect(check).toHaveLength(1);
    expect(check[0]).toMatchObject({ ownerId: who.admin.id, done: false });
    const bell = await db.select().from(notifications).where(eq(notifications.userId, who.admin.id));
    expect(bell.filter((row) => row.type === "envio_equipe" && row.href === `/painel/projetos/${PA}#envios`)).toHaveLength(1);
    // a tarefa de conferência é da gestão: não aparece no "Meu trabalho" de quem enviou
    expect((await listMyTasks(who.freeA)).map((task) => task.title)).toEqual(["[Teste] tarefa do freeA"]);
  });

  it("horas, comentários, tarefas e etapa: só no próprio projeto, e a etapa só para quem tem 'editar'", async () => {
    browser.token = who.freeA.token;
    expect(await run(logTimeAction, { projectId: PB, date: TODAY, duration: "2", note: "" })).toBe("NOT_FOUND");
    expect(await run(logTimeAction, { projectId: PA, date: "2026-12-10", duration: "abc", note: "" })).toMatchObject({ ok: false });
    expect(await run(logTimeAction, { projectId: PA, date: "2026-12-10", duration: "1h30", note: "Ensaio" })).toMatchObject({ ok: true });
    expect((await db.select().from(timeEntries).where(eq(timeEntries.projectId, PA))).map((row) => [row.userId, row.minutes])).toEqual([[who.freeA.id, 90]]);
    expect(await run(commentProjectAction, { projectId: PB, body: "invasão" })).toBe("NOT_FOUND");
    expect(await run(commentProjectAction, { projectId: PA, body: "Cheguei no local" })).toMatchObject({ ok: true });
    expect(await run(teamStageAction, { projectId: PA, stage: "edicao" })).toBe("NOT_FOUND"); // sem "editar"
    const [other] = (await db.select().from(tasks).where(eq(tasks.projectId, PA))).filter((task) => task.ownerId === who.admin.id);
    expect(await run(toggleMyTaskAction, { taskId: other.id, done: "1" })).toMatchObject({ ok: false });
    const [mine] = await listMyTasks(who.freeA);
    expect(await run(toggleMyTaskAction, { taskId: mine.id, done: "1" })).toMatchObject({ ok: true });
    expect((await listMyTasks(who.freeA))[0].done).toBe(true);

    browser.token = who.funcA.token;
    expect(await run(teamStageAction, { projectId: PA, stage: "entregue" })).toMatchObject({ ok: false }); // encerrar é da gestão
    expect(await run(teamStageAction, { projectId: PA, stage: "edicao" })).toMatchObject({ ok: true });
    expect((await db.select({ stage: projects.stage }).from(projects).where(eq(projects.id, PA)))[0].stage).toBe("edicao");
  });

  it("nota interna da equipe numa versão: o cliente nunca vê; freelancer de outro projeto não escreve", async () => {
    await addReviewVersion(itemA, { url: "https://video.example/v3", note: "" }, who.admin);
    const v3 = (await versionsOf(itemA)).at(-1)!;
    browser.token = who.freeB.token;
    expect(await run(teamReviewNoteAction, { versionId: v3.id, body: "invasão", videoTime: "" })).toBe("NOT_FOUND");
    browser.token = who.freeA.token;
    expect(await run(teamReviewNoteAction, { versionId: v3.id, body: `${SECRET}-NOTA-DA-EQUIPE`, videoTime: "0:10" })).toMatchObject({ ok: true });
    browser.token = null;
    const detail = await getClientProjectDetail(who.cliA, PA, TODAY, "NÓS");
    expect(detail?.reviews[0].versions[0].comments).toEqual([]);
    expect(JSON.stringify(detail)).not.toContain(SECRET);
  });
});
