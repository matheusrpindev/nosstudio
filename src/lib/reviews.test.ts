import { describe, expect, it } from "vitest";
import type { ReviewComment, ReviewItem, ReviewVersion } from "@/db/schema";
import { canDecide, currentVersion, formatDuration, formatVideoTime, parseDuration, parseVideoTime, reviewItemSchema, toClientReview } from "./reviews";

describe("tempo do vídeo", () => {
  it("lê minutos:segundos, horas e segundos soltos", () => {
    expect(parseVideoTime("1:23")).toBe(83);
    expect(parseVideoTime("01:02:03")).toBe(3723);
    expect(parseVideoTime("45")).toBe(45);
    expect(parseVideoTime("  ")).toBeNull();
  });
  it("recusa formato estranho", () => {
    expect(parseVideoTime("1:75")).toBeUndefined();
    expect(parseVideoTime("abc")).toBeUndefined();
    expect(parseVideoTime("-3")).toBeUndefined();
  });
  it("formata de volta", () => {
    expect(formatVideoTime(83)).toBe("1:23");
    expect(formatVideoTime(3723)).toBe("1:02:03");
    expect(formatVideoTime(5)).toBe("0:05");
  });
});

describe("horas registradas", () => {
  it("aceita os jeitos comuns de escrever", () => {
    expect(parseDuration("1,5")).toBe(90);
    expect(parseDuration("1.5")).toBe(90);
    expect(parseDuration("1h30")).toBe(90);
    expect(parseDuration("2h")).toBe(120);
    expect(parseDuration("45min")).toBe(45);
    expect(parseDuration("1:30")).toBe(90);
  });
  it("recusa zero, exagero e texto", () => {
    expect(parseDuration("0")).toBeNull();
    expect(parseDuration("30h")).toBeNull();
    expect(parseDuration("muito")).toBeNull();
  });
  it("formata", () => {
    expect(formatDuration(90)).toBe("1h30");
    expect(formatDuration(120)).toBe("2h");
    expect(formatDuration(45)).toBe("45min");
  });
});

describe("link do material", () => {
  const base = { title: "Reels", kind: "video", note: "" };
  it("só aceita https", () => {
    expect(reviewItemSchema.safeParse({ ...base, url: "https://drive.example.com/x" }).success).toBe(true);
    expect(reviewItemSchema.safeParse({ ...base, url: "javascript:alert(1)" }).success).toBe(false);
    expect(reviewItemSchema.safeParse({ ...base, url: "http://drive.example.com/x" }).success).toBe(false);
    expect(reviewItemSchema.safeParse({ ...base, url: "" }).success).toBe(false);
  });
});

describe("visão do cliente", () => {
  const item = { id: 1, projectId: 9, title: "Reels de dezembro", kind: "video" } as ReviewItem;
  const version = (number: number, status: ReviewVersion["status"], comments: Partial<ReviewComment>[]) =>
    ({
      id: number * 10,
      itemId: 1,
      number,
      url: `https://drive.example.com/v${number}`,
      note: "",
      status,
      releasedBy: 5,
      releasedByName: "Fulana Editora",
      decidedBy: null,
      decidedByName: "",
      decidedAt: null,
      createdAt: new Date(1000 * number),
      comments: comments.map((comment, index) => ({ id: number * 100 + index, versionId: number * 10, internal: false, videoSeconds: null, createdAt: new Date(index), ...comment }) as ReviewComment),
    }) as ReviewVersion & { comments: ReviewComment[] };

  const thread = {
    item,
    versions: [
      version(1, "substituida", [{ authorId: 7, authorName: "Beto", side: "cliente", body: "Trocar a música" }]),
      version(2, "aguardando", [
        { authorId: 5, authorName: "Fulana Editora", side: "nos", body: "Música trocada", videoSeconds: 12 },
        { authorId: 5, authorName: "Fulana Editora", side: "nos", body: "SEGREDO: cliente chato", internal: true },
      ]),
    ],
  };
  const view = toClientReview(thread, 7, "Estúdio");

  it("mais nova primeiro, com a situação dela", () => {
    expect(view.versions.map((v) => v.number)).toEqual([2, 1]);
    expect(view.status).toBe("aguardando");
  });
  it("nota interna e nome de quem trabalhou nunca saem", () => {
    const text = JSON.stringify(view);
    expect(text).not.toContain("SEGREDO");
    expect(text).not.toContain("Fulana");
    expect(view.versions[0].comments).toEqual([{ id: 200, mine: false, side: "nos", author: "Estúdio", body: "Música trocada", videoSeconds: 12, at: 0 }]);
    expect(view.versions[1].comments[0]).toMatchObject({ mine: true, author: "Beto" });
  });
  it("só decide versão aberta", () => {
    expect(canDecide({ status: "aguardando" })).toBe(true);
    expect(canDecide({ status: "ajustes" })).toBe(true);
    expect(canDecide({ status: "aprovado" })).toBe(false);
    expect(canDecide({ status: "substituida" })).toBe(false);
    expect(currentVersion(thread.versions)?.number).toBe(2);
  });
});
