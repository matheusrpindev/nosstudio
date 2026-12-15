import { KeyRound, LayoutDashboard, LogOut } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { eq } from "drizzle-orm";
import { Logo } from "@/components/brand/logo";
import { ThemePicker } from "@/components/theme/theme-picker";
import { ThemeSync } from "@/components/theme/theme-sync";
import { Toaster } from "@/components/ui/toast";
import { db } from "@/db";
import { users } from "@/db/schema";
import type { CurrentUser } from "@/lib/auth";
import { logoutAction } from "@/lib/auth/actions";
import { ENVIRONMENT_LABELS, hasEnvironment } from "@/lib/permissions";

/**
 * Casca da Área do Cliente e da Área da Equipe: barra com a marca, o nome do ambiente, a conta e o tema.
 * Quem chama é o layout do ambiente, DEPOIS do guarda (`requireClientUser` / `requireTeamUser`) — a casca não
 * decide acesso, só desenha. É de propósito mais simples que a do painel: uma coluna, pensada para o celular.
 */
export async function AreaShell({ area, user, children }: { area: "cliente" | "equipe"; user: CurrentUser; children: ReactNode }) {
  const [account] = await db.select({ theme: users.theme }).from(users).where(eq(users.id, user.id));
  const home = area === "cliente" ? "/cliente" : "/equipe";
  const linkClass =
    "flex min-h-11 items-center gap-1.5 rounded-campo px-2.5 text-[0.8125rem] font-semibold text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-white";
  return (
    <div className="tema-painel flex min-h-dvh flex-1 flex-col">
      <ThemeSync accountChoice={account?.theme ?? null} />
      <a href="#conteudo" className="btn btn-primary fixed top-2 left-2 z-[80] -translate-y-20 focus-visible:translate-y-0">
        Pular para o conteúdo
      </a>
      <header className="bg-menu border-menu-borda border-b text-white">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6">
          <Link href={home} className="flex min-h-11 items-center gap-3 rounded-md focus-visible:outline-white" aria-label={`${ENVIRONMENT_LABELS[area]} — início`}>
            <Logo variant="wordmark" tone="branco" label="" className="h-7" />
            <span className="text-lavanda border-l border-white/25 pl-3 text-[0.8125rem] font-semibold">{ENVIRONMENT_LABELS[area]}</span>
          </Link>
          <nav aria-label="Conta" className="ml-auto flex flex-wrap items-center gap-1">
            {area === "equipe" && hasEnvironment(user.role, "painel") ? (
              <Link href="/painel" className={linkClass}>
                <LayoutDashboard aria-hidden="true" className="size-4" />
                Painel
              </Link>
            ) : null}
            <Link href="/conta/senha" className={linkClass}>
              <KeyRound aria-hidden="true" className="size-4" />
              Senha
            </Link>
            <form action={logoutAction} className="contents">
              <button type="submit" className={`${linkClass} cursor-pointer`}>
                <LogOut aria-hidden="true" className="size-4" />
                Sair
              </button>
            </form>
          </nav>
        </div>
      </header>
      <main id="conteudo" className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
        {children}
      </main>
      <footer className="border-borda border-t">
        <div className="text-texto-suave mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs sm:px-6">
          <span>
            Entrou como <strong className="text-texto font-semibold">{user.name}</strong>
          </span>
          <ThemePicker compact />
        </div>
      </footer>
      <Toaster />
    </div>
  );
}

/** Enquanto a sessão é lida. */
export function AreaShellFallback() {
  return (
    <div className="tema-painel flex min-h-dvh flex-1 flex-col">
      <div className="bg-menu border-menu-borda h-[3.75rem] border-b" />
      <p className="text-texto-suave mx-auto w-full max-w-5xl px-4 py-10 text-sm sm:px-6" role="status">
        Carregando…
      </p>
    </div>
  );
}
