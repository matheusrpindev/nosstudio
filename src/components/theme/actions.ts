"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { isThemeChoice } from "@/lib/theme";

/**
 * Guarda a aparência escolhida na conta de quem está logado. É chamada de qualquer página (o seletor também
 * existe no site público e nas entregas): sem sessão não faz nada — a escolha do visitante fica só no navegador.
 * Só altera a linha da PRÓPRIA conta.
 */
export async function saveThemeChoiceAction(choice: string): Promise<void> {
  const user = await getSessionUser();
  if (!user || !isThemeChoice(choice)) return;
  await db.update(users).set({ theme: choice }).where(eq(users.id, user.id));
}
