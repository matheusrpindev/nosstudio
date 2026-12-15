/**
 * Leitura do conteúdo PÚBLICO do site. Tudo aqui é cacheado ("use cache") com a tag `site`:
 * as páginas públicas ficam estáticas e são regeneradas quando o painel chama `invalidateSite()`.
 *
 * Regras:
 * - Só devolva o que pode aparecer para qualquer visitante (publicado/visível). Nada de dados internos.
 * - Se o banco ainda não existir (primeiro build), devolvemos os padrões/listas vazias em vez de quebrar.
 */
import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { ServiceBenefit, ServiceFaq } from "@/db/schema";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/db";
import {
  announcements,
  banners,
  faqs,
  media,
  packages,
  portfolioProjects,
  services,
  siteContent,
  testimonials,
  type Announcement,
  type Faq,
  type Package,
  type Service,
  type Testimonial,
} from "@/db/schema";
import { imageSrcSet, mediaUrl, toPublicImage, type PublicImage } from "@/lib/media";
import { BANNER_MAX_SLIDES, buildBannerView, isViewRenderable, type BannerView, type SiteAvailability } from "@/lib/site/banners";
import { defaultSiteContent, resolveSiteContent, SITE_CONTENT_KEYS, type SiteContent } from "@/lib/site/content";
import { announcementPaths } from "@/lib/site/announcement-pages";
import { SITE_PATHS } from "@/lib/site/paths";
import { projectMediaIds, relatedProjects, toPublicProject, type PublicPortfolioProject } from "@/lib/site/portfolio";
import { FOOTER_EXPERIENCE_KEY, resolveFooterExperienceSettings, type PublicFooterExperience } from "@/lib/site/footer-experience";
import { defaultHomeLayout, HOME_LAYOUT_KEY, resolveHomeLayout, type HomeLayout } from "@/lib/site/home-layout";
import { announcementCacheLife, secondsToNextAnnouncementChange, servableAnnouncements } from "./admin/announcement-status";
import { SITE_TAG } from "./cache";

/** Durante o build o banco pode não existir ainda: registra e segue com o valor de fallback. */
async function safely<T>(label: string, fallback: T, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    console.warn(`[site] não foi possível ler "${label}" do banco — usando o padrão.`, (error as Error)?.message);
    return fallback;
  }
}

async function loadImages(ids: (number | null | undefined)[]): Promise<Map<number, PublicImage>> {
  const unique = [...new Set(ids.filter((id): id is number => typeof id === "number"))];
  const map = new Map<number, PublicImage>();
  if (unique.length === 0) return map;
  const rows = await db.select().from(media).where(inArray(media.id, unique));
  for (const row of rows) {
    const image = toPublicImage(row);
    if (image) map.set(row.id, image);
  }
  return map;
}

// ------------------------------------------------------------ conteúdo fixo
/** Todas as seções editáveis do site (com os padrões do briefing onde nada foi salvo). */
export async function getSiteContent(): Promise<SiteContent> {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("site");
  return safely("conteúdo", defaultSiteContent, async () => {
    const rows = await db.select().from(siteContent);
    const stored = new Map(rows.map((row) => [row.key, row.value]));
    const result = {} as Record<string, unknown>;
    for (const key of SITE_CONTENT_KEYS) result[key] = resolveSiteContent(key, stored.get(key));
    return result as SiteContent;
  });
}

/** Ordem e visibilidade das seções da página inicial (padrão: a ordem do briefing, tudo ligado). */
export async function getHomeLayout(): Promise<HomeLayout> {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("site");
  return safely("ordem da página inicial", defaultHomeLayout, async () => {
    const [row] = await db.select().from(siteContent).where(eq(siteContent.key, HOME_LAYOUT_KEY));
    return resolveHomeLayout(row?.value);
  });
}

/** Imagens referenciadas pelo conteúdo fixo (hero, fundadores, casal, casamentos, compartilhamento). */
export type SiteImages = {
  hero: PublicImage | null;
  couple: PublicImage | null;
  founders: (PublicImage | null)[];
  weddingsHero: PublicImage | null;
  share: PublicImage | null;
};

export async function getSiteImages(): Promise<SiteImages> {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("site");
  const content = await getSiteContent();
  const empty: SiteImages = {
    hero: null,
    couple: null,
    founders: content.about.founders.map(() => null),
    weddingsHero: null,
    share: null,
  };
  return safely("imagens", empty, async () => {
    const founderIds = content.about.founders.map((f) => f.mediaId);
    const images = await loadImages([
      content.home.hero.mediaId,
      content.about.coupleMediaId,
      content.weddingsPage.heroMediaId,
      content.seo.shareImageMediaId,
      ...founderIds,
    ]);
    const pick = (id: number | null) => (id ? (images.get(id) ?? null) : null);
    return {
      hero: pick(content.home.hero.mediaId),
      couple: pick(content.about.coupleMediaId),
      founders: founderIds.map(pick),
      weddingsHero: pick(content.weddingsPage.heroMediaId),
      share: pick(content.seo.shareImageMediaId),
    };
  });
}

// ---------------------------------------------------------- barra de avisos
export type PublicAnnouncement = Pick<
  Announcement,
  "id" | "message" | "linkLabel" | "linkUrl" | "bgColor" | "textColor" | "startsAt" | "endsAt" | "dismissible"
> & {
  /** Caminhos das páginas em que o aviso aparece (`/contato`…). Vazio = todas. */
  paths: string[];
  /** Muda quando o aviso é editado — um aviso fechado pelo visitante volta a aparecer se o texto mudar. */
  version: number;
};

/**
 * Avisos ativados que estão no período AGORA. Um aviso agendado NÃO sai daqui antes da hora: o texto não pode
 * aparecer no código-fonte do site (nem escondido) antes da data combinada. Para ele entrar no ar na hora, este
 * cache vence no instante do próximo início/fim (`announcementCacheLife`).
 * A janela exata é conferida de novo no navegador pelo componente da barra (a página pode ter alguns minutos).
 */
export async function getAnnouncements(): Promise<PublicAnnouncement[]> {
  "use cache";
  cacheTag(SITE_TAG);
  const { items, nextChange } = await safely("avisos", { items: [] as PublicAnnouncement[], nextChange: null as number | null }, async () => {
    const now = new Date();
    const rows = await db
      .select()
      .from(announcements)
      .where(eq(announcements.enabled, true))
      .orderBy(asc(announcements.sortOrder), desc(announcements.id));
    return {
      nextChange: secondsToNextAnnouncementChange(rows, now),
      items: servableAnnouncements(rows, now).map((row) => ({
        id: row.id,
        message: row.message,
        linkLabel: row.linkLabel,
        linkUrl: row.linkUrl,
        bgColor: row.bgColor,
        textColor: row.textColor,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        dismissible: row.dismissible,
        paths: announcementPaths(row.pages),
        version: row.updatedAt.getTime(),
      })),
    };
  });
  // Início ou fim de um aviso na próxima hora? O cache vence junto com ele (ver `announcementCacheLife`).
  const life = announcementCacheLife(nextChange);
  if (life === "site") cacheLife("site");
  else cacheLife(life);
  return items;
}

// ------------------------------------------------------------------ banners
/** O que está no ar agora (serviços, planos, portfólio, eventos) — decide para onde um botão de banner pode levar. */
export async function getSiteAvailability(): Promise<SiteAvailability> {
  const [content, serviceList, pkgs, portfolio] = await Promise.all([getSiteContent(), getServices(), getPackages(), getPortfolio()]);
  return {
    services: serviceList.map((service) => service.slug),
    plans: content.visibility.packages && pkgs.plans.length + pkgs.standalone.length > 0,
    portfolio: content.visibility.portfolio && portfolio.length > 0,
    projects: portfolio.map((project) => project.slug),
    events: content.visibility.weddings,
  };
}

/**
 * Banners do carrossel da página inicial que estão no ar AGORA: ligados, dentro da janela de exibição e com o
 * mínimo para aparecer (`isBannerRenderable`), na ordem do painel. Lista vazia = a home mostra a abertura padrão.
 *
 * Agendamento: mesma técnica da barra de avisos (`getAnnouncements`). Um banner agendado NÃO sai daqui antes da
 * hora — o texto e a arte não podem aparecer no código-fonte do site antes da data combinada — nem depois do
 * fim; para entrar e sair no horário, este cache vence no instante da próxima mudança (`announcementCacheLife`).
 * O carrossel confere o fim da janela de novo no navegador (a página pode ter alguns minutos).
 * Os botões já saem com o endereço final (`resolveBannerHref`: página fora do ar → destino alternativo).
 */
export async function getBanners(): Promise<BannerView[]> {
  "use cache";
  cacheTag(SITE_TAG);
  const site = await getSiteAvailability();
  const { items, nextChange } = await safely("banners", { items: [] as BannerView[], nextChange: null as number | null }, async () => {
    const now = new Date();
    const rows = await db.select().from(banners).where(eq(banners.enabled, true)).orderBy(asc(banners.sortOrder), asc(banners.id));
    const live = servableAnnouncements(rows, now);
    const ids = [...new Set(live.flatMap((row) => [row.desktopMediaId, row.mobileMediaId, row.videoMediaId]).filter((id): id is number => typeof id === "number"))];
    const files = new Map((ids.length ? await db.select().from(media).where(inArray(media.id, ids)) : []).map((row) => [row.id, row]));
    const views = live.map((row) => buildBannerView(row, files, site));
    return {
      nextChange: secondsToNextAnnouncementChange(rows, now),
      items: views.filter(isViewRenderable).slice(0, BANNER_MAX_SLIDES),
    };
  });
  const life = announcementCacheLife(nextChange);
  if (life === "site") cacheLife("site");
  else cacheLife(life);
  return items;
}

/**
 * Ids das mídias (imagens e vídeos) dos banners LIGADOS cuja janela ainda não terminou — as que a rota /media
 * entrega a qualquer visitante. Banner desligado ou encerrado sai daqui: a arte deixa de ser pública.
 * Um banner agendado já entra antes do início (o endereço do arquivo é aleatório e não aparece em página
 * nenhuma até a hora): assim a imagem está liberada no instante em que o banner entra no ar. No fim da janela a
 * lista se renova junto com o carrossel (mesmo `cacheLife` de `getBanners`).
 */
export async function getBannerMediaIds(): Promise<number[]> {
  "use cache";
  cacheTag(SITE_TAG);
  const { ids, nextChange } = await safely("mídias dos banners", { ids: [] as number[], nextChange: null as number | null }, async () => {
    const now = new Date();
    const rows = await db.select().from(banners).where(eq(banners.enabled, true));
    const open = servableAnnouncements(
      rows.map((row) => ({ ...row, startsAt: null })),
      now,
    );
    return {
      nextChange: secondsToNextAnnouncementChange(rows, now),
      ids: [...new Set(open.flatMap((row) => [row.desktopMediaId, row.mobileMediaId, row.videoMediaId]).filter((id): id is number => typeof id === "number"))],
    };
  });
  const life = announcementCacheLife(nextChange);
  if (life === "site") cacheLife("site");
  else cacheLife(life);
  return ids;
}

// ----------------------------------------------------------------- serviços
export type PublicService = Pick<
  Service,
  "id" | "slug" | "title" | "summary" | "description" | "items" | "ctaLabel" | "interest" | "videoUrl" | "pagePath"
> & {
  cover: PublicImage | null;
  gallery: PublicImage[];
  /** Só benefícios com título. */
  benefits: ServiceBenefit[];
  /** Só perguntas com pergunta E resposta. */
  faq: ServiceFaq[];
  relatedProjectIds: number[];
};

export async function getServices(): Promise<PublicService[]> {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("site");
  return safely("serviços", [], async () => {
    const rows = await db
      .select()
      .from(services)
      .where(eq(services.visible, true))
      .orderBy(asc(services.sortOrder), asc(services.id));
    const images = await loadImages(rows.flatMap((row) => [row.coverMediaId, ...row.gallery]));
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      summary: row.summary,
      description: row.description,
      items: row.items,
      ctaLabel: row.ctaLabel,
      interest: row.interest,
      videoUrl: row.videoUrl,
      pagePath: row.pagePath,
      cover: row.coverMediaId ? (images.get(row.coverMediaId) ?? null) : null,
      gallery: row.gallery.map((id) => images.get(id)).filter((image): image is PublicImage => Boolean(image)),
      benefits: (row.benefits ?? []).filter((item) => item.title?.trim()),
      faq: (row.faq ?? []).filter((item) => item.question?.trim() && item.answer?.trim()),
      relatedProjectIds: row.relatedProjectIds ?? [],
    }));
  });
}

/** Um serviço publicado pelo slug, com os vizinhos da lista e os projetos relacionados que estão publicados. */
export async function getServiceBySlug(slug: string): Promise<{
  service: PublicService;
  index: number;
  total: number;
  others: PublicService[];
  related: PublicPortfolioProject[];
} | null> {
  const [all, portfolio] = await Promise.all([getServices(), getPortfolio()]);
  const index = all.findIndex((service) => service.slug === slug);
  if (index === -1) return null;
  const service = all[index];
  const related = service.relatedProjectIds
    .map((id) => portfolio.find((project) => project.id === id))
    .filter((project): project is PublicPortfolioProject => Boolean(project));
  // os demais serviços, começando pelo seguinte (a lista "dá a volta")
  const others = [...all.slice(index + 1), ...all.slice(0, index)];
  return { service, index, total: all.length, others, related };
}

// ------------------------------------------------------------------ pacotes
export type PublicPackage = Pick<
  Package,
  | "id"
  | "kind"
  | "name"
  | "tagline"
  | "description"
  | "includes"
  | "deliverables"
  | "recordingDuration"
  | "revisionLimit"
  | "priceMode"
  | "priceCents"
  | "priceSuffix"
  | "recommended"
  | "optionals"
  | "ctaLabel"
> & {
  /** Plano em que este se apoia ("tudo do plano X, mais…") — só quando esse plano também está publicado. */
  base: { id: number; name: string } | null;
  /** Condição de desconto — só sai do banco junto de um valor publicado. */
  discountNote: string;
};

export async function getPackages(): Promise<{ plans: PublicPackage[]; standalone: PublicPackage[] }> {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("site");
  return safely("pacotes", { plans: [], standalone: [] }, async () => {
    const rows = await db
      .select()
      .from(packages)
      .where(eq(packages.visible, true))
      .orderBy(asc(packages.sortOrder), asc(packages.id));
    const hidden = (row: Package) => row.priceMode === "sob_consulta" || row.priceCents == null;
    const baseOf = (row: Package) => {
      const base = row.kind === "plano" && row.basePackageId ? rows.find((other) => other.id === row.basePackageId && other.kind === "plano" && other.id !== row.id) : undefined;
      return base ? { id: base.id, name: base.name } : null;
    };
    const toPublic = (row: Package): PublicPackage => ({
      id: row.id,
      kind: row.kind,
      name: row.name,
      tagline: row.tagline,
      description: row.description,
      includes: row.includes,
      deliverables: row.deliverables,
      recordingDuration: row.recordingDuration,
      revisionLimit: row.revisionLimit,
      priceMode: row.priceMode,
      // Preço (e desconto) só saem do banco quando o modo de exibição pede — "valor oculto" nunca expõe valor.
      priceCents: hidden(row) ? null : row.priceCents,
      priceSuffix: hidden(row) ? "" : row.priceSuffix,
      discountNote: hidden(row) ? "" : row.discountNote,
      recommended: row.recommended,
      optionals: row.optionals ?? [],
      base: baseOf(row),
      ctaLabel: row.ctaLabel,
    });
    return {
      plans: rows.filter((row) => row.kind === "plano").map(toPublic),
      standalone: rows.filter((row) => row.kind === "avulso").map(toPublic),
    };
  });
}

/**
 * Nomes aceitos como "plano/serviço de origem" de um pedido (`?pacote=…`): planos, avulsos e serviços publicados.
 * Qualquer outro texto na URL é ignorado (ver `knownPackageName`).
 */
export async function getLeadOriginNames(): Promise<string[]> {
  const [pkgs, serviceList] = await Promise.all([getPackages(), getServices()]);
  return [...new Set([...pkgs.plans, ...pkgs.standalone].map((pkg) => pkg.name).concat(serviceList.map((service) => service.title)))];
}

// ---------------------------------------------------------------------- FAQ
export type PublicFaq = Pick<Faq, "id" | "question" | "answer" | "showOnHome" | "showOnWeddings">;

/** Só perguntas publicadas E com resposta preenchida. */
export async function getFaqs(): Promise<PublicFaq[]> {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("site");
  return safely("faq", [], async () => {
    const rows = await db
      .select()
      .from(faqs)
      .where(eq(faqs.published, true))
      .orderBy(asc(faqs.sortOrder), asc(faqs.id));
    return rows
      .filter((row) => row.answer.trim().length > 0)
      .map((row) => ({
        id: row.id,
        question: row.question,
        answer: row.answer,
        showOnHome: row.showOnHome,
        showOnWeddings: row.showOnWeddings,
      }));
  });
}

// ---------------------------------------------------------------- portfólio
/** O formato público de um projeto (e a função que o monta, testada) vivem em src/lib/site/portfolio.ts. */
export type { PublicPortfolioProject } from "@/lib/site/portfolio";

/**
 * Projetos publicados, na ordem definida no painel (vazio enquanto o portfólio estiver oculto nas configurações
 * de visibilidade). Rascunhos nunca saem daqui — nem as imagens deles (ver `getPublishedMediaIds`).
 */
export async function getPortfolio(): Promise<PublicPortfolioProject[]> {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("site");
  const content = await getSiteContent();
  if (!content.visibility.portfolio) return [];
  return safely("portfólio", [], async () => {
    const rows = await db
      .select()
      .from(portfolioProjects)
      .where(eq(portfolioProjects.published, true))
      .orderBy(asc(portfolioProjects.sortOrder), asc(portfolioProjects.id));
    const images = await loadImages(rows.flatMap(projectMediaIds));
    return rows.map((row) => toPublicProject(row, images));
  });
}

export async function getPortfolioProject(slug: string): Promise<PublicPortfolioProject | null> {
  const all = await getPortfolio();
  return all.find((project) => project.slug === slug) ?? null;
}

/** Um projeto publicado pelo slug, com os relacionados (escolhidos à mão ou da mesma categoria; só publicados). */
export async function getPortfolioProjectPage(slug: string): Promise<{ project: PublicPortfolioProject; related: PublicPortfolioProject[] } | null> {
  const all = await getPortfolio();
  const project = all.find((candidate) => candidate.slug === slug);
  return project ? { project, related: relatedProjects(project, all) } : null;
}

// -------------------------------------------------------------- depoimentos
export type PublicTestimonial = Pick<
  Testimonial,
  "id" | "kind" | "authorName" | "authorRole" | "content" | "mediaAlt" | "videoUrl"
> & { image: PublicImage | null };

/** Só depoimentos publicados E com autorização registrada (e apenas se a seção estiver ligada). */
export async function getTestimonials(): Promise<PublicTestimonial[]> {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("site");
  const content = await getSiteContent();
  if (!content.visibility.testimonials) return [];
  return safely("depoimentos", [], async () => {
    const rows = await db
      .select()
      .from(testimonials)
      .where(and(eq(testimonials.published, true), eq(testimonials.authorized, true)))
      .orderBy(asc(testimonials.sortOrder), desc(testimonials.id));
    const images = await loadImages(rows.map((row) => row.mediaId));
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      authorName: row.authorName,
      authorRole: row.authorRole,
      content: row.content,
      mediaAlt: row.mediaAlt,
      videoUrl: row.videoUrl,
      image: row.mediaId ? (images.get(row.mediaId) ?? null) : null,
    }));
  });
}

// ------------------------------------------------------- rodapé interativo
/**
 * Rodapé interativo (câmera e celular simulados): `null` quando desligado em Editar site › Rodapé. Fotos só com
 * texto alternativo e trechos só se forem vídeos públicos — sem nada cadastrado, as listas vêm vazias e o site
 * mostra a composição gráfica da marca (nunca uma foto inventada).
 */
export async function getFooterExperience(): Promise<PublicFooterExperience | null> {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("site");
  return safely("rodapé interativo", null, async () => {
    const [row] = await db.select().from(siteContent).where(eq(siteContent.key, FOOTER_EXPERIENCE_KEY));
    const settings = resolveFooterExperienceSettings(row?.value);
    if (!settings.enabled) return null;
    const ids = [...settings.photos.map((photo) => photo.mediaId), ...settings.clips.map((clip) => clip.mediaId)];
    const files = new Map((ids.length ? await db.select().from(media).where(inArray(media.id, ids)) : []).map((file) => [file.id, file]));
    const photos = settings.photos.flatMap(({ mediaId }) => {
      const image = toPublicImage(files.get(mediaId));
      const alt = image?.alt.trim() ?? "";
      return image && alt ? [{ id: image.id, url: image.url, srcSet: imageSrcSet(image), width: image.width, height: image.height, alt }] : [];
    });
    const clips = settings.clips.flatMap(({ mediaId, caption }) => {
      const file = files.get(mediaId);
      return file && file.visibility === "public" && file.mime.startsWith("video/") ? [{ id: file.id, url: mediaUrl(file.storageKey), mime: file.mime, caption }] : [];
    });
    return { photos, clips, booth: settings.booth };
  });
}

// ------------------------------------------------- imagens em uso no site
/**
 * Ids das imagens que o site público pode exibir AGORA: exatamente as que saem das consultas acima (conteúdo
 * fixo, serviços visíveis, portfólio e depoimentos publicados, fotos e trechos do rodapé interativo ligado). A
 * rota /media usa esta lista: uma imagem pública que nenhum conteúdo publicado usa (depoimento despublicado,
 * projeto em rascunho, upload ainda não salvo) só é entregue a quem está logado no painel — despublicar tira a imagem do ar, não só o texto.
 * (As mídias dos banners têm lista própria, `getBannerMediaIds`, porque entram e saem do ar por horário.)
 */
export async function getPublishedMediaIds(): Promise<number[]> {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("site");
  const [images, serviceList, portfolio, testimonialList, footer] = await Promise.all([
    getSiteImages(),
    getServices(),
    getPortfolio(),
    getTestimonials(),
    getFooterExperience(),
  ]);
  const all: (PublicImage | null)[] = [
    images.hero,
    images.couple,
    images.weddingsHero,
    images.share,
    ...images.founders,
    ...serviceList.flatMap((service) => [service.cover, ...service.gallery]),
    ...portfolio.flatMap((project) => [
      project.cover,
      ...project.gallery,
      ...project.backstage,
      ...project.beforeAfter.flatMap((pair) => [pair.before, pair.after]),
    ]),
    ...testimonialList.map((testimonial) => testimonial.image),
  ];
  // rodapé interativo ligado: as fotos da câmera e os trechos (vídeos) do celular
  const footerIds = footer ? [...footer.photos.map((photo) => photo.id), ...footer.clips.map((clip) => clip.id)] : [];
  return [...new Set([...all.flatMap((image) => (image ? [image.id] : [])), ...footerIds])];
}

// ---------------------------------------------------------------- navegação
export type SiteNavItem = { label: string; href: string };

/**
 * Itens do menu principal (briefing v2, seção 03), já respeitando a visibilidade das páginas e a existência de
 * conteúdo: Início, Serviços, Planos, Portfólio, Eventos, Sobre a NÓS e Contato, nesta ordem; Planos só com planos/avulsos publicados; Portfólio só com projetos publicados; item com rótulo vazio
 * some. A "Área do Cliente" não entra aqui (é um link à parte, para o login) — ver `SiteShell`.
 */
export async function getSiteNav(): Promise<SiteNavItem[]> {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("site");
  const [content, pkgs, portfolio, serviceList] = await Promise.all([getSiteContent(), getPackages(), getPortfolio(), getServices()]);
  const { navigation: labels, visibility } = content;
  const items: SiteNavItem[] = [
    { label: labels.home, href: SITE_PATHS.home },
  ];
  if (serviceList.length > 0) items.push({ label: labels.services, href: SITE_PATHS.services });
  if (visibility.packages && pkgs.plans.length + pkgs.standalone.length > 0) items.push({ label: labels.plans, href: SITE_PATHS.plans });
  if (visibility.portfolio && portfolio.length > 0) items.push({ label: labels.portfolio, href: SITE_PATHS.portfolio });
  if (visibility.weddings) items.push({ label: labels.events, href: SITE_PATHS.events });
  // "Sobre a NÓS" fica no fim, logo antes do Contato (pedido dos sócios, 15/12)
  items.push({ label: labels.about, href: SITE_PATHS.about });
  items.push({ label: labels.contact, href: SITE_PATHS.contact });
  return items.filter((item) => item.label.trim() !== "");
}
