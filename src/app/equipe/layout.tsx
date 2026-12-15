import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { AreaShell, AreaShellFallback } from "@/components/area/shell";
import { PrivateThemeScript } from "@/components/theme/theme-script";
import { requireTeamUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: { default: "Área da Equipe", template: "%s · Área da Equipe NÓS Studio" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#3B1F8E" },
    { media: "(prefers-color-scheme: dark)", color: "#101014" },
  ],
};

/** Como o painel: tudo por requisição (sessão + CSP com nonce), atrás de um <Suspense>. */
export const instant = false;

export default async function EquipeLayout({ children }: { children: ReactNode }) {
  await connection();
  return (
    <>
      <PrivateThemeScript />
      <Suspense fallback={<AreaShellFallback />}>
        <Gate>{children}</Gate>
      </Suspense>
    </>
  );
}

async function Gate({ children }: { children: ReactNode }) {
  const user = await requireTeamUser();
  return (
    <AreaShell area="equipe" user={user}>
      {children}
    </AreaShell>
  );
}
