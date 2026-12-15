"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/cn";
import { THEME_CHOICES, THEME_EVENT, THEME_LABELS, THEME_STORAGE_KEY, isThemeChoice, type ThemeChoice } from "@/lib/theme";
import { saveThemeChoiceAction } from "./actions";

const ICONS = { sistema: Monitor, claro: Sun, escuro: Moon } as const;

function readChoice(): ThemeChoice {
  const value = document.documentElement.getAttribute("data-tema-escolha");
  return isThemeChoice(value) ? value : "sistema";
}

/** Grava a escolha no navegador e aplica na hora (sem recarregar: vídeo e formulário em andamento continuam). */
export function applyThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === "sistema") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    /* sem armazenamento (aba privada): vale só nesta página */
    document.documentElement.setAttribute("data-tema-escolha", choice);
    document.documentElement.setAttribute("data-tema", choice === "sistema" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro") : choice);
  }
  (window as unknown as { __nosTema?: () => void }).__nosTema?.();
  window.dispatchEvent(new Event(THEME_EVENT));
}

/**
 * Seletor de aparência: Sistema · Claro · Escuro. Usa `currentColor`, então serve sobre qualquer fundo; as classes
 * `.tema-seletor*` estão em globals.css. `compact` mostra só os ícones (o nome fica no rótulo acessível).
 */
export function ThemePicker({ className, compact = false, label = "Aparência" }: { className?: string; compact?: boolean; label?: string }) {
  const name = useId();
  // null até hidratar: o servidor não sabe a escolha (ela mora no navegador)
  const [choice, setChoice] = useState<ThemeChoice | null>(null);
  useEffect(() => {
    const sync = () => setChoice(readChoice());
    sync();
    window.addEventListener(THEME_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(THEME_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  function choose(next: ThemeChoice) {
    applyThemeChoice(next);
    // para quem tem conta, a escolha acompanha a pessoa em outros aparelhos; visitante: a action não grava nada
    void saveThemeChoiceAction(next).catch(() => undefined);
  }

  return (
    <fieldset className={cn("tema-seletor", compact && "tema-seletor--compacto", className)}>
      <legend className={compact ? "sr-only" : "tema-seletor__titulo"}>{label}</legend>
      <div className="tema-seletor__opcoes">
        {THEME_CHOICES.map((option) => {
          const Icon = ICONS[option];
          return (
            <label key={option} className="tema-seletor__opcao" title={compact ? THEME_LABELS[option] : undefined}>
              <input type="radio" name={name} value={option} checked={choice === option} onChange={() => choose(option)} className="sr-only" />
              <Icon aria-hidden="true" />
              <span className={compact ? "sr-only" : undefined}>{THEME_LABELS[option]}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
