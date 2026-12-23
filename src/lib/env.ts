/**
 * Variáveis de ambiente (lidas só no servidor). Veja .env.example.
 */
const isProd = process.env.NODE_ENV === "production";

function appSecret(): string {
  const secret = process.env.APP_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (isProd) {
    throw new Error(
      "APP_SECRET não configurado (mínimo 32 caracteres). Gere um com: openssl rand -base64 48",
    );
  }
  return "dev-only-secret-nao-usar-em-producao-0000000000";
}

/**
 * Cópia de homologação (`HOMOLOGACAO=on`): o mesmo código noutro endereço, ligado aos MESMOS dados do site oficial
 * (docs/homologacao-render.md). Fica fora dos buscadores e não conta visitas. Função pura: serve ao next.config.ts.
 */
export const isStaging = (source: Record<string, string | undefined> = process.env): boolean =>
  (source.HOMOLOGACAO || "").trim().toLowerCase() === "on";

export const env = {
  isProd,
  /** URL pública do site, sem barra no final. Usada em links de e-mail, sitemap, Open Graph. */
  siteUrl: (process.env.SITE_URL || "http://localhost:3000").replace(/\/+$/, ""),
  /** Fuso horário do estúdio (agenda, "hoje", janelas da barra de avisos). */
  timezone: process.env.APP_TIMEZONE || "America/Sao_Paulo",
  /** Pasta onde os uploads são gravados (precisa ser persistente em produção). */
  uploadDir: process.env.UPLOAD_DIR || "./data/uploads",
  /** Segredo para HMAC (ex.: anonimizar IPs no limitador de tentativas). Avaliado sob demanda. */
  get appSecret() {
    return appSecret();
  },
  smtp: {
    host: process.env.SMTP_HOST || "",
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
    /** Remetente, ex.: "NÓS Studio <contato@seudominio.com.br>" */
    from: process.env.MAIL_FROM || "",
  },
  /**
   * Quantos proxies confiáveis existem na frente do app (para ler o IP real em X-Forwarded-For): só Nginx/Caddy = 1;
   * Cloudflare + Nginx = 2. Valor inválido ou menor que 1 vale 1.
   */
  trustedProxies: Math.max(1, Math.floor(Number(process.env.TRUSTED_PROXIES)) || 1),
  /**
   * Cabeçalho com o IP do visitante posto pela plataforma de hospedagem, quando ela tem um próprio e confiável
   * (Netlify: `x-nf-client-connection-ip`). Vazio = usa X-Forwarded-For com `trustedProxies`.
   */
  clientIpHeader: (process.env.CLIENT_IP_HEADER || "").trim().toLowerCase(),
  /**
   * Cloudflare R2 (armazenamento dos uploads). Com as quatro variáveis preenchidas, os arquivos vão para o
   * bucket em vez do disco local. `R2_ENDPOINT` só serve para testes (servidor compatível com S3 local).
   */
  r2: {
    accountId: process.env.R2_ACCOUNT_ID || "",
    accessKeyId: process.env.R2_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || "",
    bucket: process.env.R2_BUCKET || "",
    endpoint: (process.env.R2_ENDPOINT || "").replace(/\/+$/, ""),
  },
  /** Segredo das chamadas agendadas (`/api/cron/lembretes`). Vazio = a rota fica desligada. */
  cronSecret: process.env.CRON_SECRET || "",
};

export const r2Configured = () => Boolean(env.r2.accessKeyId && env.r2.secretAccessKey && env.r2.bucket && (env.r2.accountId || env.r2.endpoint));

/**
 * Origem (esquema + host) do R2, para a Content-Security-Policy deixar o navegador buscar imagens/vídeos e
 * enviar arquivos direto ao bucket. Função pura das variáveis de ambiente: serve ao next.config.ts e ao proxy.
 */
export function storageOrigin(source: Record<string, string | undefined> = process.env): string | null {
  const endpoint = (source.R2_ENDPOINT || "").trim();
  if (endpoint) {
    try {
      return new URL(endpoint).origin;
    } catch {
      return null;
    }
  }
  const account = (source.R2_ACCOUNT_ID || "").trim();
  return /^[a-f0-9]{32}$/i.test(account) ? `https://${account.toLowerCase()}.r2.cloudflarestorage.com` : null;
}

export const smtpConfigured = () => Boolean(env.smtp.host && env.smtp.from);
