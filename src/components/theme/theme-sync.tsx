"use client";

import { useEffect } from "react";
import { isThemeChoice, type ThemeChoice } from "@/lib/theme";
import { saveThemeChoiceAction } from "./actions";
import { applyThemeChoice } from "./theme-picker";

/**
 * Concilia a aparência da CONTA com a do navegador, nos ambientes com login:
 * - a conta já tem escolha → ela vale neste aparelho (a pessoa escolheu em outro lugar);
 * - a conta nunca escolheu → guarda nela o que este navegador usa.
 */
export function ThemeSync({ accountChoice }: { accountChoice: ThemeChoice | null }) {
  useEffect(() => {
    const attr = document.documentElement.getAttribute("data-tema-escolha");
    const local: ThemeChoice = isThemeChoice(attr) ? attr : "sistema";
    if (accountChoice === null) {
      if (local !== "sistema") void saveThemeChoiceAction(local).catch(() => undefined);
    } else if (accountChoice !== local) {
      applyThemeChoice(accountChoice);
    }
  }, [accountChoice]);
  return null;
}
