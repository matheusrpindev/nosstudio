/**
 * Aparência (claro/escuro) — fonte única da escolha de tema. Arquivo puro (serve no cliente e no servidor).
 *
 * Como funciona:
 * - a ESCOLHA da pessoa ("sistema", "claro" ou "escuro") fica no navegador (`localStorage`, chave `THEME_STORAGE_KEY`)
 *   e, para quem tem conta, também em `users.theme` (ver src/components/theme/actions.ts);
 * - um script minúsculo (`THEME_INIT_SCRIPT`), posto no HTML antes do conteúdo, resolve a escolha e grava no <html>
 *   `data-tema="claro|escuro"` (o tema em uso) e `data-tema-escolha` — antes do primeiro desenho, sem piscar;
 * - todo o CSS de tema escuro depende só de `:root[data-tema="escuro"]`.
 * Sem JavaScript (ou sem nada guardado) vale a preferência do aparelho; sem as duas coisas, o claro.
 */
export const THEME_CHOICES = ["sistema", "claro", "escuro"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
export type ResolvedTheme = "claro" | "escuro";

export const THEME_LABELS: Record<ThemeChoice, string> = { sistema: "Sistema", claro: "Claro", escuro: "Escuro" };

export const THEME_STORAGE_KEY = "nos-tema";
/** Evento disparado no `window` quando a escolha muda (os seletores na tela se atualizam por ele). */
export const THEME_EVENT = "nos-tema";

export const isThemeChoice = (value: unknown): value is ThemeChoice => typeof value === "string" && (THEME_CHOICES as readonly string[]).includes(value);

/**
 * Roda durante a leitura do HTML. Também acompanha a troca de tema do aparelho enquanto a escolha for "sistema".
 * Mantido à mão e curto: não depende de nada do pacote.
 */
export const THEME_INIT_SCRIPT = `(function(){var d=document.documentElement,m=window.matchMedia("(prefers-color-scheme: dark)");function a(){var c=null;try{c=localStorage.getItem("${THEME_STORAGE_KEY}")}catch(e){}if(c!=="claro"&&c!=="escuro")c="sistema";d.setAttribute("data-tema-escolha",c);d.setAttribute("data-tema",c==="sistema"?(m.matches?"escuro":"claro"):c)}a();if(!window.__nosTema){window.__nosTema=a;if(m.addEventListener)m.addEventListener("change",a)}})()`;
