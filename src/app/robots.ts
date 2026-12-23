import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { env, isStaging } from "@/lib/env";

/**
 * Renderizado a cada requisição (`connection()`): `SITE_URL` costuma existir só em tempo de execução (Docker),
 * e um robots.txt pré-renderizado no build apontaria para http://localhost:3000.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  if (isStaging()) return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/painel", "/equipe", "/cliente", "/entrega/", "/login", "/convite", "/conta", "/recuperar-senha", "/redefinir-senha", "/api/", "/media/priv/"],
      },
    ],
    sitemap: `${env.siteUrl}/sitemap.xml`,
    host: env.siteUrl,
  };
}
