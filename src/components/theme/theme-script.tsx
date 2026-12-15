import { headers } from "next/headers";
import { InlineScript } from "@/components/site/inline-script";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

/**
 * Aplica o tema escolhido antes do primeiro desenho (ver src/lib/theme.ts). Ponha no começo do layout.
 * Páginas PÚBLICAS (estáticas; a política de segurança delas aceita script inline do próprio site).
 */
export function ThemeScript() {
  return <InlineScript html={THEME_INIT_SCRIPT} />;
}

/**
 * O mesmo, para os ambientes PRIVADOS (painel, telas de acesso): a política deles só roda script com o nonce da
 * requisição (src/proxy.ts), que o proxy manda no cabeçalho `content-security-policy` da própria requisição.
 * Só funciona em layout renderizado a cada requisição (depois de `connection()`).
 */
export async function PrivateThemeScript() {
  const policy = (await headers()).get("content-security-policy") ?? "";
  const nonce = /'nonce-([A-Za-z0-9+/_=-]+)'/.exec(policy)?.[1];
  return (
    <script
      nonce={nonce}
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
    />
  );
}
