# Publicação gratuita: Netlify + Turso + Cloudflare R2

Três serviços, cada um com plano gratuito:

| Serviço | Papel | Plano grátis (dez/2026) |
| --- | --- | --- |
| **Netlify** | roda o site e o painel | 300 créditos/mês; se acabarem, o site pausa até o mês seguinte |
| **Turso** | banco de dados | 5 GB, 100 bancos, restauração do último dia |
| **Cloudflare R2** | fotos, vídeos e arquivos enviados | 10 GB guardados, saída de dados grátis |

**Selo do Netlify:** em projeto gratuito criado a partir de 19/08/2026, o Netlify mostra um selo "Built with
Netlify" no site, **mesmo com domínio próprio**. Para tirar o selo é preciso um plano pago (Personal, US$ 9/mês em
dez/2026). Turso e R2 não colocam marca. Com domínio próprio, só o endereço `.netlify.app` deixa de aparecer.

> Ordem: Turso → R2 → Netlify → primeira conta → testes → domínio. Anote os valores marcados com 🔑 num lugar
> seguro (gerenciador de senhas). **Eles não vão para o chat nem para o código**: só para as variáveis do Netlify.

---

## 1. Banco de dados (Turso)

1. Crie a conta em **turso.tech** (pode entrar com o GitHub).
2. **Create Database** → nome `nos-studio`. Região: escolha uma da **AWS nos EUA (leste)**, perto de onde o Netlify
   roda as funções (Ohio, `us-east-2`, por padrão). Banco longe das funções deixa o painel mais lento.
3. Na página do banco, copie a **URL** (começa com `libsql://`) → 🔑 `DATABASE_URL`.
4. **Generate Token** (ou "Create Token"), sem prazo de validade e com permissão de leitura e escrita →
   🔑 `DATABASE_AUTH_TOKEN`.

Não precisa criar tabelas: o Netlify aplica as migrações e o conteúdo inicial a cada publicação.

## 2. Arquivos (Cloudflare R2)

1. Crie a conta em **dash.cloudflare.com** e abra **R2 Object Storage**. A Cloudflare pede um cartão para ativar o
   R2. Dentro dos limites grátis não há cobrança.
2. Na página inicial do R2, copie o **Account ID** → 🔑 `R2_ACCOUNT_ID`.
3. **Create bucket** → nome `nos-studio-media`, localização automática. **Não** ative acesso público: o site
   entrega cada arquivo com um link temporário, e é isso que tira do ar a foto de um conteúdo despublicado.
   → `R2_BUCKET=nos-studio-media`
4. No bucket, **Settings → CORS Policy → Edit** e cole (trocando o endereço pelo do seu site; inclua o domínio
   próprio quando ele existir):

   ```json
   [
     {
       "AllowedOrigins": ["https://SEU-SITE.netlify.app"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedHeaders": ["content-type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

   Sem isso, o envio de fotos pelo painel falha com "Falha de conexão ao enviar".
5. No bucket, **Settings → Object lifecycle rules → Add rule**: prefixo `tmp/` e "excluir objetos após **1 dia**".
   Isso limpa envios abandonados no meio.
6. Volte à página do R2 → **Manage API tokens** (ou "API Tokens") → **Create API token** (o tipo "Account" serve):
   - permissão **Object Read & Write**;
   - aplicar **só ao bucket** `nos-studio-media`;
   - sem prazo de expiração.

   Ao criar, a tela mostra **uma única vez** o **Access Key ID** → 🔑 `R2_ACCESS_KEY_ID` e o **Secret Access
   Key** → 🔑 `R2_SECRET_ACCESS_KEY`.

## 3. Site (Netlify)

1. No Netlify, use o projeto que já existe (ou **Add new project → Import an existing project → GitHub →
   `nosstudio`**).
2. **Branch a publicar**: `main`. Antes, a branch de trabalho precisa estar juntada à `main` (eu abro o pull
   request quando você pedir). As configurações de build vêm do arquivo `netlify.toml`: não mexa nos campos
   de build.
3. **Project configuration → Environment variables → Add a variable**: cadastre as variáveis abaixo antes da
   primeira publicação. Nas que têm 🔑, marque "Contains secret values".

   | Variável | Valor |
   | --- | --- |
   | `SITE_URL` | `https://SEU-SITE.netlify.app` (depois, o domínio próprio), sem barra no final |
   | `APP_SECRET` 🔑 | texto aleatório com 48+ caracteres (gerador abaixo) |
   | `CRON_SECRET` 🔑 | outro texto aleatório com 48+ caracteres, **diferente** do anterior |
   | `DATABASE_URL` 🔑 | do passo 1 |
   | `DATABASE_AUTH_TOKEN` 🔑 | do passo 1 |
   | `R2_ACCOUNT_ID` | do passo 2 |
   | `R2_BUCKET` | `nos-studio-media` |
   | `R2_ACCESS_KEY_ID` 🔑 | do passo 2 |
   | `R2_SECRET_ACCESS_KEY` 🔑 | do passo 2 |
   | `CLIENT_IP_HEADER` | `x-nf-client-connection-ip` |
   | `APP_TIMEZONE` | `America/Sao_Paulo` |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER` 🔑, `SMTP_PASS` 🔑, `MAIL_FROM` | e-mail (opcional; sem ele o site funciona, mas não manda e-mail de aviso nem de recuperação de senha) |

   Para gerar os textos aleatórios: num terminal, `openssl rand -base64 48`. Sem terminal, use o gerador de
   senhas do seu gerenciador de senhas, com 48 caracteres ou mais.

4. **Deploys → Trigger deploy → Deploy project**. A primeira publicação demora mais (instala tudo e prepara o
   banco). Se falhar, o log diz em qual etapa: `db:migrate`/`db:seed` falhando = URL ou token do Turso errados.
5. **Desligue as prévias**: *Project configuration → Build & deploy → Branches and deploy contexts* → Deploy
   Previews: **None** e Branch deploys: **only production branch**. Toda publicação mexe no banco de verdade,
   então prévias de pull request não podem rodar com ele.
6. Se o projeto tinha **senha de visitante** (aquela tela de bloqueio), tire em *Project configuration → Access &
   security → Visitor access* quando quiser abrir o site ao público.

## 4. Primeira conta do painel

O sistema não tem cadastro público: a primeira conta é criada por comando, num computador com Node 22 e com o
repositório baixado:

```bash
git clone https://github.com/matheusrpindev/nosstudio.git && cd nosstudio && npm install
```

```bash
DATABASE_URL="libsql://..." DATABASE_AUTH_TOKEN="..." npm run user:create -- --name "Pedro Henrique" --email pedro@DOMINIO
```

(No Windows, use o terminal do Git Bash.) O comando mostra uma senha temporária **uma vez**. No primeiro login o
painel exige trocá-la. Repita para a Laura com `--role socio`. As outras pessoas entram por convite, pelo
painel.

## 5. Conferência

- [ ] O site abre, e as páginas Serviços, Planos, Contato e Eventos e Casamentos aparecem.
- [ ] O formulário de contato envia, e o pedido aparece em **Painel › Leads**.
- [ ] Login no painel com a conta criada (e troca da senha temporária).
- [ ] **Editar site › Banners**: envie uma foto. Ela aparece na prévia e, depois de ligar o banner, na página
      inicial.
- [ ] Envie um vídeo curto num banner (até 30 MB) e veja se ele toca no site.
- [ ] Edite um texto do site e confira se a mudança aparece no site em poucos segundos.
- [ ] Gere o PDF de uma proposta.
- [ ] **Logs → Functions → lembretes** registra uma execução a cada 5 minutos sem erro. Um lembrete de
      compromisso na agenda deve chegar no horário, com margem de até 5 minutos.

## 6. Domínio próprio

1. **Domain management → Add a domain** e siga as instruções de DNS do Netlify. O HTTPS é automático.
2. Troque `SITE_URL` para `https://www.DOMINIO` e publique de novo.
3. Acrescente o domínio em `AllowedOrigins` no CORS do bucket (passo 2.4).

## 7. Cuidados no dia a dia

- **Créditos do Netlify**: acompanhe em *Team → Usage & billing*. Se o site pausar com créditos sobrando (há
  relatos de um erro do Netlify assim em 2026), abra um chamado no suporte pedindo a liberação.
- **Cópia de segurança**: o Turso guarda o histórico do último dia. Para uma cópia sua, use
  `turso db shell nos-studio .dump > backup.sql` (CLI do Turso) de vez em quando. Os arquivos ficam no R2.
- **Trocar de hospedagem depois**: o mesmo código roda em servidor próprio (Docker; veja o `Dockerfile`), com o
  banco no Turso e os arquivos no R2. Basta repetir as variáveis lá.

### Como funciona (para quem mantém o código)

- Arquivos: `src/server/media/storage.ts` escolhe o R2 quando as quatro variáveis `R2_*` existem. A rota `/media/…`
  confere o acesso e redireciona para um link temporário (3 h para arquivo público, com cache de 15 min no
  redirecionamento; 5 min para arquivo restrito). O painel envia direto ao bucket
  (`/painel/api/media/upload` → PUT assinado → `/painel/api/media/upload/complete`), porque as funções do Netlify
  não recebem corpos grandes. O servidor processa o arquivo com o mesmo pipeline de sempre.
- Lembretes: `netlify/functions/lembretes.mts` chama `/api/cron/lembretes` a cada 5 minutos, com `CRON_SECRET`.
- IP do visitante (limitador de tentativas e contagem de visitas): `CLIENT_IP_HEADER`.
