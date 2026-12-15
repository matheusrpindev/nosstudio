import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { siteContent } from "@/db/schema";
import { HOME_LAYOUT_BACKUP_KEY, HOME_LAYOUT_KEY, isDefaultHomeLayout, isShortHomeLayout, resolveHomeLayout, shortHomeLayout, type HomeLayout } from "@/lib/site/home-layout";

/**
 * Leitura SEM cache da ordem/visibilidade das seções da página inicial — para o painel. No site público use
 * `getHomeLayout()` de ./queries (com cache).
 */
export async function getHomeLayoutForEdit(): Promise<{ layout: HomeLayout; customized: boolean; updatedAt: Date | null }> {
  const [row] = await db.select().from(siteContent).where(eq(siteContent.key, HOME_LAYOUT_KEY));
  const layout = resolveHomeLayout(row?.value);
  return { layout, customized: Boolean(row) && !isDefaultHomeLayout(layout), updatedAt: row?.updatedAt ?? null };
}

/**
 * Grava a ordem/visibilidade (sempre a lista completa, já normalizada). Quem chama (Server Action) autoriza,
 * chama `invalidateSite()` e registra a auditoria.
 */
export async function saveHomeLayout(layout: HomeLayout, userId?: number): Promise<HomeLayout> {
  const value = resolveHomeLayout(layout);
  await db
    .insert(siteContent)
    .values({ key: HOME_LAYOUT_KEY, value, updatedBy: userId ?? null })
    .onConflictDoUpdate({ target: siteContent.key, set: { value, updatedBy: userId ?? null, updatedAt: new Date() } });
  return value;
}

/** Apaga o registro: a página inicial volta à ordem do briefing, com tudo ligado. */
export async function resetHomeLayout(): Promise<void> {
  await db.delete(siteContent).where(eq(siteContent.key, HOME_LAYOUT_KEY));
}

/** Existe uma página inicial anterior guardada (a de antes da versão curta)? */
export async function hasHomeLayoutBackup(): Promise<boolean> {
  const [row] = await db.select({ key: siteContent.key }).from(siteContent).where(eq(siteContent.key, HOME_LAYOUT_BACKUP_KEY));
  return Boolean(row);
}

/**
 * Versão curta: guarda a ordem/visibilidade atual (para restaurar depois) e desliga todas as seções. Se a página
 * já está curta, não sobrescreve a cópia guardada. Textos, fotos e demais cadastros não são tocados.
 */
export async function applyShortHomeLayout(userId?: number): Promise<void> {
  const { layout } = await getHomeLayoutForEdit();
  if (isShortHomeLayout(layout)) return;
  await db
    .insert(siteContent)
    .values({ key: HOME_LAYOUT_BACKUP_KEY, value: layout, updatedBy: userId ?? null })
    .onConflictDoUpdate({ target: siteContent.key, set: { value: layout, updatedBy: userId ?? null, updatedAt: new Date() } });
  await saveHomeLayout(shortHomeLayout(layout), userId);
}

/** Devolve a página inicial guardada antes da versão curta. `false` se não há cópia guardada. */
export async function restoreHomeLayoutBackup(userId?: number): Promise<boolean> {
  const [row] = await db.select().from(siteContent).where(eq(siteContent.key, HOME_LAYOUT_BACKUP_KEY));
  if (!row) return false;
  await saveHomeLayout(resolveHomeLayout(row.value), userId);
  await db.delete(siteContent).where(eq(siteContent.key, HOME_LAYOUT_BACKUP_KEY));
  return true;
}
