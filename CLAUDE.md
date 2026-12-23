# NÓS Studio — site institucional + painel de gestão

Site público e painel administrativo da NÓS Studio (marketing, conteúdo e audiovisual; fundadores Pedro Henrique
e Laura Nepomuceno). Requisitos completos em `docs/briefing/` — `briefing-socios.md` (copy e desejos dos sócios) e
`briefing-tecnico.txt` (versão técnica: rotas, campos, critérios de aceite).

@AGENTS.md

## Stack

Next.js 16.4 (App Router, **Cache Components**, Turbopack) · React 19 · TypeScript · Tailwind CSS v4 (CSS-first,
`src/app/globals.css`) · Drizzle ORM + libSQL/SQLite · zod 4 · Radix UI (`radix-ui`) · lucide-react · date-fns ·
react-markdown · sharp · nodemailer · @node-rs/argon2. Idioma da interface, dos comentários e das mensagens:
**pt-BR**. Identificadores de código em inglês.

**Este Next.js não é o que você conhece.** Antes de usar qualquer API do Next, leia o guia correspondente em
`node_modules/next/dist/docs/01-app/` (ex.: `01-getting-started/08-caching.md`, `09-revalidating.md`,
`02-guides/authentication-with-cache-components.md`, `02-guides/forms.md`).

## Estrutura

```
src/app/(site)/…            páginas públicas: /, /sobre, /servicos, /servicos/[slug], /planos, /eventos-e-casamentos, /portfolio,
                            /contato, /privacidade, /termos, /cookies (rotas antigas /pacotes e /casamentos: redirects em next.config.ts)
src/app/(auth)/…            /login, /recuperar-senha, /redefinir-senha, /convite (aceite), /conta/senha (troca fora do painel)
src/app/painel/…            painel (protegido). Um diretório por módulo.
src/app/media/[...key]/     entrega de uploads
src/app/entrega/[token]/    página pública de uma entrega ao cliente (link com segredo; sem login)
src/components/brand/       <Logo /> e motivos da marca
src/components/ui/          kit do painel (ver src/components/ui/README.md)
src/components/site/        componentes do site público
src/db/schema.ts            schema (fonte da verdade do banco)        src/db/index.ts   → `db`
src/lib/domain.ts           enums + rótulos pt-BR (fonte única)       src/lib/format.ts, dates.ts → formatação
src/lib/site/content.ts     modelo + padrões do conteúdo editável     src/lib/settings.ts → configs internas
src/lib/site/home-layout.ts ordem e visibilidade das seções da home   src/lib/site/paths.ts → caminhos das páginas públicas
src/lib/auth/               sessão, senha, limitador de tentativas, actions de login, GUARDAS (`require…`)
src/lib/permissions/        perfis, ambientes e matriz módulo × ação (puro; serve no cliente e no servidor)
src/server/access/          escopo por projeto/cliente, membros, convites (a parte de permissões com banco)
src/server/…                código só-servidor: site/queries.ts (leitura pública com cache), action.ts (helpers de
                            Server Action), settings.ts, e um arquivo/pasta por módulo do painel
src/lib/metrics/ + src/server/metrics/   medição própria de visitas (regras puras + coleta/consultas); entrada: /api/visita
scripts/                    migrate.ts, seed.ts, create-user.ts
```

## Regras do Next 16 que valem aqui

- `cookies()`, `headers()`, `params` e `searchParams` são **assíncronos** (`await`). Tipar props de página à mão:
  `{ params }: { params: Promise<{ id: string }> }`, `searchParams: Promise<Record<string, string | string[] | undefined>>`.
- Middleware agora é `src/proxy.ts` (já existe; só faz redirecionamento otimista do `/painel`).
- **Cache Components está ligado.** Consequências:
  - Em Server Components, ler banco/cookies/`searchParams` fora de `"use cache"` exige estar dentro de um
    `<Suspense>`; `new Date()`, `Date.now()`, `Math.random()`, `crypto.randomUUID()` durante o pré-render quebram o
    build — só depois de ler cookies/`await connection()`, dentro de `"use cache"`, ou no cliente.
  - **Site público**: nunca consulte o banco direto na página. Use as funções de `src/server/site/queries.ts`
    (todas `"use cache"` + tag `site`). As páginas ficam estáticas e o painel as atualiza com `invalidateSite()`.
  - **Painel**: `src/app/painel/layout.tsx` já envolve tudo em `<Suspense>`. **Toda página do painel exporta
    `export const instant = false`** (o do layout não cobre segmentos filhos; sem isso o Next acusa "uncached data
    outside of <Suspense>" nas navegações), é `async`, começa pelo GUARDA dela (ver Segurança) e lê o banco direto
    (sem cache). Todo guarda (`requirePermission`, `requirePanelUser`…)
    já chama `connection()` por dentro (a sessão depende do horário), então depois dele `todayISO()`/`new Date()`
    são seguros. Ler só `cookies()` NÃO basta: o Next pré-renderiza a "casca" por sessão e acusa `new Date()`.
    Página pública que depende do horário (ex.: `/convite`, validade do convite) chama `await connection()`.
  - Não use `export const dynamic/revalidate/fetchCache` (não existem com Cache Components) nem `unstable_cache`.
- Depois de uma mutação numa Server Action: `refresh()` (de `next/cache`) para atualizar a tela atual, ou
  `redirect()`. Se a mudança aparece no site público: `invalidateSite()` (de `@/server/site/cache`).

## Dados

- Dinheiro em **centavos** (integer). Datas de calendário como texto `YYYY-MM-DD`; horários `HH:mm`; instantes
  como `timestamp_ms`. "Hoje" vem de `todayISO()` (fuso do estúdio), nunca de `new Date().toISOString()`.
- Enums e rótulos vivem em `src/lib/domain.ts`. Não crie listas de status soltas em componentes.
- Formatação sempre pelos helpers: `formatBRL`, `parseBRL`, `formatDate`, `formatPhone`, `whatsAppLink`, `safeHref`…
- Mudou o schema? `npm run db:generate` (gera migration em `drizzle/`) e `npm run db:migrate`. Nunca edite uma
  migration já commitada.
- IDs de registros são inteiros; URLs do painel usam o id (`/painel/clientes/12`).

## Segurança (inegociável)

- **Perfis e ambientes** (fonte: `src/lib/permissions`, documentação e tabelas em `docs/permissoes.md`): sete
  perfis (admin, sócio, gestor, funcionário, freelancer, cliente, técnico) e três ambientes privados — Painel
  (`/painel`), Área da Equipe (`/equipe`) e Área do Cliente (`/cliente`). Cada
  perfil só entra no(s) seu(s) ambiente(s); freelancer e cliente NUNCA entram no painel. Sem cadastro público:
  conta nova nasce por convite (`/convite`) ou em Configurações › Usuários.
- **Toda** página, Server Action e Route Handler do painel começa (primeiro `await`) por um guarda de
  `@/lib/auth` ou `@/server/access`. O proxy não é barreira de segurança; esconder botão/menu é só cortesia.
  Actions revalidam tudo que vem do cliente com zod. Qual guarda usar:
  - `requirePermission("módulo", "ação")` — o padrão: página ou action de UM módulo, para quem tem a permissão no
    módulo inteiro. Ações: `ver`, `editar`, `excluir`, `baixar`, `compartilhar` (páginas de lista/detalhe = `ver`;
    formulários de criar/editar e actions = `editar`; `delete…` = `excluir`).
  - `requireScopedPermission(mod, ação)` (`@/server/access`) — só nos módulos que filtram por projeto
    (`PROJECT_SCOPED_PANEL_MODULES`: projetos, tarefas, agenda). Passa também quem tem a permissão "nos projetos em que
    está" (funcionário) e devolve o ESCOPO, que é obrigatório usar: listas com `inScope(coluna, scope)`, registros
    com `scopeAllows(scope, projectId LIDO DO BANCO)`.
  - `requireProjectPermission(mod, ação, projectId)` — página de detalhe de um registro de projeto.
  - `requirePanelUser()` — páginas comuns a qualquer conta do painel (visão geral, Minha conta, Ajuda, casca); o
    que elas mostram de cada módulo é condicionado a `canEverywhere`/`canUsePanelModule` e NEM É CONSULTADO para
    quem não pode ver.
  - `requireAdmin()` — só admin e sócio (notificações). `requireUser()` (acesso integral) ficou só para o kit.
  - `requireSessionUser()` — só o que é da PRÓPRIA conta (trocar senha, sessões), de qualquer ambiente.
  - `/equipe/**` e `/cliente/**`: `requireTeamUser()` / `requireClientUser()` + `requireProjectAccess(ambiente, id)`,
    lendo só pelas visões de `src/server/access/projects.ts` (equipe/cliente) e por `src/server/{team,client-area,
    reviews}`. Aprovação por versão: regras puras em `src/lib/reviews.ts`; a ÚNICA saída para o cliente é
    `toClientReview` (derruba nota interna, troca o autor NÓS pela marca). O que cada projeto libera ao cliente mora
    em `projects.clientShare` (nasce desligado); custos/despesas nunca saem (cobrança = só receita). Casca das áreas:
    `src/components/area/shell.tsx`.
- Nunca compare `user.role === "admin"`: use `isAdminRole(role)` ou `can…(user, módulo, ação)` (a conta `socio`
  vê o mesmo que `admin`). Uma página que junta módulos (ficha do cliente, projeto, proposta, visão geral) mostra
  cada bloco só a quem vê o módulo dele — inclusive nas props passadas a Client Components (vão para o navegador).
- Página nova do painel: declare o guarda na tabela de `src/app/painel/pages-access.db.test.ts` e em
  `docs/permissoes.md` (o teste falha sem isso); item de menu novo leva `module` em `painel/nav.ts`.
- Route Handlers do painel ficam em `src/app/painel/api/**` e começam com `authorize(request, ação)` de
  `src/app/painel/api/media/guard.ts` (sessão + permissão + mesma origem; responde 401/403 em JSON — os `require…`
  redirecionam e não servem para APIs). Os demais usam `authorizePermission(módulo, ação)`.
- **Custos internos, margens, notas internas e descontos não aprovados de propostas nunca saem do painel** — o PDF
  e qualquer página pública recebem apenas um objeto "público" montado por uma função única e testada.
- Nada de `dangerouslySetInnerHTML` com conteúdo vindo do banco. Texto rico = markdown via `<Markdown>`.
  Links vindos de formulário passam por `safeHref`/`safeUrl`.
- Uploads: só pelo pipeline de `src/server/media` (valida tipo real, reencoda imagens, nomes aleatórios).
  Enquadramento (posição + ampliação por aparelho) fica em `media.framing` e só passa por `src/lib/media-framing.ts`
  (editor: botão "Enquadrar" do `ImageField`; site: `<SiteImage>`/`.s-enq` e a mídia do banner) — não corta arquivo.
  Imagem pública: até 40 MB, HEIC convertido no servidor (`heic-decode`), foto grande reduzida no navegador antes do
  envio (`src/components/ui/prepare-image.ts`); histórico e testes em `docs/envio-de-fotos.md`.
  Armazenamento: disco (`UPLOAD_DIR`) ou Cloudflare R2 (`R2_*`; obrigatório no Netlify — `docs/publicacao-netlify.md`).
  Com R2, `/media/…` confere o acesso e redireciona para URL assinada curta, e o painel envia direto ao bucket
  (`/painel/api/media/upload` → PUT → `upload/complete`, comprovante HMAC em `direct-upload.ts`); nenhum código lê
  arquivo enviado do disco fora de `storage.ts`. Coisa que precisa rodar periodicamente entra em `runReminderTick`
  (temporizador no Docker; `/api/cron/lembretes` + `netlify/functions/lembretes.mts` no Netlify), nunca em `setInterval`.
  Arquivos privados (contratos, comprovantes) só são servidos com sessão. Vídeo curto público (fundo de banner):
  MP4/WebM até 30 MB, só com `kind: "video"`, conferido pelos bytes e guardado sem reencodar. Coluna nova que
  guarda id de mídia precisa entrar em `findMediaUsage` (senão o arquivo é tratado como "sem uso" e apagado).
- Registre ações relevantes com `logAudit()` (`@/lib/audit`). Nunca grave senha/token em log.
- **Entregas** (`/painel/entregas`, permissão do módulo `projetos` inteiro; página pública `/entrega/<token>`): a página
  do cliente recebe SÓ o objeto de `toPublicDelivery` (`src/lib/deliveries.ts`) — nome interno, notas, vínculos,
  contadores e a avaliação nunca vão. O link só abre com status `publicado` e dentro da validade (`isDeliveryLive`);
  o acompanhamento guarda só totais (sem IP nem identificador) e a capa só é pública enquanto a entrega está no ar.
  Depoimento e uso de imagem têm autorizações separadas, desmarcadas, e nada é publicado sem revisão dos sócios.
- **Oportunidades** (`/painel/oportunidades`, módulo `clientes`): a etapa COMERCIAL mora em `opportunities.stage`; a
  operacional, no projeto. Um cliente tem várias. Só anda por `advanceOpportunity` (para a frente; regras puras em
  `src/lib/opportunities.ts`), chamado dentro da transação de proposta/contrato/projeto; rascunho ≠ proposta enviada.
- **Alertas** (`src/lib/alerts.ts` + `src/server/alerts`): são CALCULADOS dos dados, com chave estável (sem duplicata;
  obsoleto some). `alert_states` é só a trava do sino e a dispensa. Nunca enviam nada ao cliente. Tipo novo entra em
  `ALERT_KINDS` com o módulo em `ALERT_MODULE` (quem não vê o módulo inteiro não vê o alerta).
- **Custos e margens reais** (`getProjectResult`, custo/hora em `users.hourlyCostCents`): só para `canSeeProjectResult`
  (financeiro inteiro + acesso integral) — nem consulte para os demais. Estratégia do cliente: a Área da Equipe recebe
  apenas `sharedStrategy` (`src/lib/strategy.ts`).
- LGPD: dados de leads/clientes só no painel; consentimento registrado com data e versão da política.
- Medição de visitas (método em `src/server/metrics/collect.ts`): própria, **sem serviço de terceiros, sem cookie e
  sem gravar IP nem user-agent** — só o código do visitante do dia (HMAC com sal diário, apagado na virada) e totais
  agregados em `visit_stats`. Não acrescente identificador persistente, script de analytics externo nem campo novo
  ao sinal sem atualizar as políticas de Privacidade/Cookies (padrões em `src/lib/site/content.ts`) e a versão.

## Conteúdo do site (regras dos sócios)

- Nada inventado: sem clientes, projetos, depoimentos, números, prêmios, ano de fundação ou preços fictícios.
- Planos: sem preços nem quantidades até os sócios publicarem — no lugar do valor entra o texto de
  `packagesPage.priceOnRequestLabel` ("Investimento personalizado para o seu negócio."); quantidades só aparecem
  quando preenchidas. A tabela comparativa sai do "O que inclui" de cada plano (`src/lib/site/plans.ts`).
- Serviços: cada serviço publicado tem página própria (`/servicos/[slug]`). Benefícios, FAQ do serviço e trabalhos
  relacionados nascem vazios e só renderizam quando preenchidos no painel.
- Página inicial: a ordem e a visibilidade das seções vêm de `getHomeLayout()` (Editar site › Página inicial).
  As faixas curtas `atalhos` (nomes dos serviços) e `chamada` (pergunta + botão, sem formulário) nascem DESLIGADAS
  (`HOME_SECTIONS_OFF_BY_DEFAULT`): seção nova que não deve aparecer sozinha em produção entra nessa lista.
  "Versão curta" (só topo e rodapé) = todas as seções desligadas, com a página anterior guardada em
  `homeLayoutBackup` para restaurar; os conteúdos vivem também nas páginas internas (diferenciais em /sobre, dúvidas
  em /contato) e âncora antiga de seção desligada é desviada por `HOME_ANCHOR_DESTINATIONS` (`<HomeAnchorRedirect>`).
  O topo é o carrossel de banners (`getBanners()`, Editar site › Banners) quando há algum no ar; sem nenhum, o
  `<HomeHero>`. Banner e aviso agendados não vão para o HTML antes da hora (cache que vence no instante da
  mudança: `announcementCacheLife`). O banner usa consultas de contêiner (`src/components/site/banner.css`)
  porque o MESMO componente é a prévia do painel; botão que aponta para página fora do ar é desviado por
  `resolveBannerHref` (`src/lib/site/banners.ts`).
- Formulários: o envio vira lead com os campos do tipo do pedido (`buildLeadRecord`); o de Eventos e Casamentos
  NÃO cria compromisso na agenda nem promete data.
- Portfólio e depoimentos começam ocultos; blocos sem conteúdo publicado **não renderizam** (nem título, nem link).
- Portfólio: o que vai para o site sai SÓ de `toPublicProject` (`src/lib/site/portfolio.ts`) — nome do cliente apenas
  com `showClient`; bloco do estudo de caso vazio não renderiza; `origin = experiencia_anterior` sempre leva selo e
  aviso. Publicar exige capa e texto alternativo em todas as imagens (`publishBlockers`) e é sempre ato manual dos
  sócios: nenhum arquivo de projeto/equipe entra no portfólio automaticamente. A ordem do painel é a ordem do site.
- FAQ: só perguntas publicadas e com resposta.
- Sem WhatsApp configurado, os botões de WhatsApp não aparecem (o formulário continua funcionando).
- Cabine de foto (`<PhotoBooth>`, no rodapé interativo; nasce desligada em Editar site › Rodapé): única parte que usa
  a câmera do visitante. Só liga por clique dele, sem microfone, com aviso "Câmera ligada" e botão de desligar; a foto
  é montada em canvas no aparelho e NUNCA é enviada, guardada nem medida (sem `fetch` de imagem, sem `data-track`).
  Mudar isso exige rever a política de Privacidade e a `Permissions-Policy` (`camera=(self)`, next.config.ts).
- Contador de visitas do rodapé: só o número real de `getPublicVisitCount()`, com a métrica na legenda; nasce
  desligado (Textos › Contador de visitas). Clique medido = `data-track="<tipo>:<alvo>"` (`whatsapp:<onde>`,
  `banner:<id>`); guia em `src/components/site/README.md`.
- Todo texto visível do site vem de `getSiteContent()` (editável no painel) — não deixe copy fixa no JSX, exceto
  rótulos de interface (ex.: "Abrir menu").

## Interface

- Paleta oficial (tokens Tailwind, valor fixo em qualquer tema): `roxo #3B1F8E`, `lima #C6F432`, `lavanda #CFC6FF`,
  `offwhite #F6F4EF`, `grafite #1B1B22`, `preto #101014`. Fonte única: Montserrat.
- **Dois temas (claro e escuro) em todo lugar** — site, painel, telas de acesso e entregas. A pessoa escolhe
  Sistema · Claro · Escuro (`<ThemePicker>`, `src/components/theme`); começa pela preferência do aparelho. A escolha
  fica no navegador (`localStorage`) e, para quem tem conta, em `users.theme` (`<ThemeSync>` na casca do painel).
  - Mecanismo (`src/lib/theme.ts`): um script inline posto no começo do layout grava `data-tema="claro|escuro"` no
    `<html>` antes do primeiro desenho. Layout PÚBLICO usa `<ThemeScript />`; layout PRIVADO (CSP com nonce) usa
    `<PrivateThemeScript />`. Layout novo sem um dos dois fica sempre claro.
  - Todo CSS de tema escuro depende só de `:root[data-tema="escuro"]`, em `@media screen` (impressão sai clara):
    tokens semânticos em `src/app/globals.css` (painel/acesso), tons `--s-*` em `site.css` (site) e `--e-*` em
    `entrega.css`. A classe `tema-painel` só marca o ambiente.
  - **Site**: cor sempre pelo tom (`data-tone`) e pelas variáveis `--s-bg/--s-fg/--s-line/--s-ink/--s-accent/--s-mark-*`;
    `var(--color-grafite|roxo|offwhite)` direto só dentro de campo de cor fixa (roxo, lavanda, lima) — no "papel"
    quebra o escuro. Lima nunca como texto sobre fundo claro. Fotos e vídeos nunca mudam com o tema.
    `.btn`, `.input`, `.prosa` etc. são compartilhadas com o painel.
  - Tokens semânticos (claro → escuro): `fundo` (offwhite → preto), `superficie` (branco → grafite),
    `superficie-alta` (→ `#26262F`), `campo` (→ `#131318`), `borda`/`borda-forte` (→ `#30303C`/`#727084`),
    `texto`/`texto-suave` (→ `#F6F4EF`/`#A7A4B3`), `detalhe` (roxo → `#B9A8FF`: o roxo oficial não tem contraste
    sobre preto), `detalhe-suave`/`detalhe-medio` (→ `#2B2056`/`#4A3A9C`), `primaria` + `sobre-primaria`
    (roxo + branco → **lima + grafite**), `foco` (→ lima), `menu` (→ `#17112C`, borda roxo), `inverso`, `veu`,
    `sucesso`/`perigo`/`alerta` + `*-claro` + `perigo-solido`.
  - No painel, **cor só por token semântico** (`text-texto`, `bg-superficie`, `border-borda`, `text-detalhe`,
    `bg-primaria text-sobre-primaria`…). A paleta fixa entra só como preenchimento com o texto certo por cima
    (`bg-lima text-grafite`, `bg-roxo text-white`, texto branco/lavanda sobre `bg-menu`). Nada de hex em componente,
    `text-roxo`, `text-grafite` solto, `bg-white`, `text-cinza`, `border-areia`. Tabela completa e o que não usar:
    `src/components/ui/README.md` ("Cores e tema").
  - Prévias do site e amostras da marca dentro do painel mostram as cores reais: paleta fixa ou um bloco
    `className="tema-claro"` (devolve os tokens claros naquele trecho, e o `.site` dentro dele fica claro), sempre com borda.
- Mobile-first de verdade: o painel precisa ser operável no celular (alvos ≥ 44px, inputs com fonte ≥ 16px,
  tabelas viram listas). Acessibilidade: rótulos, foco visível, navegação por teclado, `prefers-reduced-motion`.
- `<Logo tone="tema">` acompanha o tema (roxo no claro, branco no escuro). `<Logo />` é Server Component (traçados pesados): em Client Components, receba o logo via `children`/prop.

## Publicação

- Cada publicação no Netlify custa 15 dos 300 créditos mensais (o site pausa quando acabam). Junte mudanças; commit que
  não precisa ir ao ar agora leva `[skip netlify]` no título do último commit do envio.
- Cópia de homologação no Render (`render.yaml`, `docs/homologacao-render.md`): usa o MESMO banco e bucket do oficial.
  `HOMOLOGACAO=on` (`isStaging()`) = noindex e sem contar visitas; nunca no site oficial.

## Verificação

```
npm run typecheck      # tsc --noEmit
npm run lint           # eslint
npm run test           # vitest (testes unitários em src/**/*.test.ts)
npm run db:setup       # migrate + seed          (seed -- --dev --demo: contas de teste e dados [Exemplo])
npm run dev            # http://localhost:3000   (contas dev: pedro@nos.local / laura@nos.local — nosstudio-dev-2026)
```
