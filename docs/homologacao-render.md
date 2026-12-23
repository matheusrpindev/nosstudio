# Cópia de homologação no Render (gratuita)

Endereço à parte para os sócios verem o site e usarem o painel sem gastar créditos do Netlify. Roda o mesmo código,
ligado ao **mesmo banco (Turso) e aos mesmos arquivos (R2)** do site oficial.

- **O que é mudado na cópia já é a mudança de verdade.** Banners, textos, fotos, clientes e agenda ficam no Turso e no
  R2. Quando o site oficial voltar, tudo já está lá. Só mudança de **código** precisa de publicação no Netlify.
- Não é um ambiente de rascunho: apagar um cliente aqui apaga no oficial.
- `HOMOLOGACAO=on` tira a cópia do Google e não conta as visitas dela. Pedidos do formulário entram em Leads.

## Limites do plano gratuito

- Dorme após 15 minutos sem uso; o primeiro acesso depois disso demora cerca de um minuto.
- Processador fraco: foto grande pode levar perto de um minuto para ser tratada. Envie uma por vez e espere.
- 512 MB de memória: por isso `MALLOC_ARENA_MAX` e `--max-old-space-size` no `render.yaml`. Não tire.
- 500 minutos de build e 750 horas ligadas por mês.
- Lembretes da agenda só saem enquanto a cópia está acordada.

## Passo a passo

As senhas vão só nos campos do Render, nunca no chat nem no código.

1. **R2, token novo** (o Netlify não mostra de novo os valores marcados como secretos): Cloudflare › R2 › Manage API
   tokens › Create › *Object Read & Write*, só no bucket `nos-studio-media`. Guarde o Access Key ID e o Secret.
2. **Turso**: copie a URL do banco e gere um token de leitura e escrita. Não revogue o que o Netlify usa.
3. **render.com**: entre com o GitHub e autorize o repositório `nosstudio`.
4. **New › Blueprint** › repositório `nosstudio` › branch `claude/confident-heisenberg-eogbv0`. O `render.yaml` preenche
   quase tudo; ele pede `SITE_URL`, `DATABASE_URL`, `DATABASE_AUTH_TOKEN`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` e
   `R2_SECRET_ACCESS_KEY`. Em `SITE_URL`, use `https://nosstudio-homologacao.onrender.com`.
5. Se o endereço criado for outro (nome já em uso), corrija `SITE_URL` em *Environment* e publique de novo.
6. **R2 › bucket › Settings › CORS Policy**: acrescente o endereço do Render em `AllowedOrigins`, sem tirar os que já
   estão lá. Sem isso, o envio de fotos falha.
7. Abra `/login` no endereço novo: as contas e senhas são as mesmas do painel oficial.

## Enquanto o Netlify está sem créditos

- Todo commit leva `[skip netlify]` no título (no **último** commit do envio): o Render publica, o Netlify não.
- Na volta: *Netlify › Deploys › Trigger deploy* uma única vez. Cada publicação gasta 15 dos 300 créditos do mês.
- Depois, dá para manter a cópia para testar código antes de cada publicação, ou apagar o serviço no Render e revogar o
  token do R2 e o do Turso criados para ela.
