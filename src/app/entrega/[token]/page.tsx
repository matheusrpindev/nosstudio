import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { Logo } from "@/components/brand/logo";
import { Markdown } from "@/components/markdown";
import { getSessionUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import type { PublicDelivery } from "@/lib/deliveries";
import { whatsAppLink } from "@/lib/format";
import { imageSrcSet } from "@/lib/media";
import { framingVars } from "@/lib/media-framing";
import { canEverywhere } from "@/lib/permissions";
import { getDeliveryPreview, getPublicDelivery } from "@/server/deliveries/public";
import { getSiteContent } from "@/server/site/queries";
import { ThemeScript } from "@/components/theme/theme-script";
import { DeliveryItemButton, DeliveryShell, FeedbackForm, ViewSignal } from "./client";
import "./entrega.css";

/**
 * Página pública de uma entrega ("Feito por NÓS"), aberta pelo link enviado ao cliente. Só existe enquanto a
 * entrega está publicada e dentro da validade; fora disso mostra "indisponível", sem dizer o motivo. Quem está
 * logado no painel e vê Projetos enxerga a PRÉVIA em qualquer status (sem contar visita nem clique).
 * Fora dos buscadores (`noindex`) e sem `Referer` para os links de fora. Recebe só o objeto de `toPublicDelivery`.
 */
export const metadata: Metadata = {
  title: "Sua entrega · NÓS Studio",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default function DeliveryPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <>
      <ThemeScript />
      <DeliveryShell>
        <Suspense fallback={<p className="entrega__carregando">Carregando…</p>}>
          <DeliveryContent params={params} />
        </Suspense>
      </DeliveryShell>
    </>
  );
}

async function DeliveryContent({ params }: { params: Promise<{ token: string }> }) {
  await connection(); // depende do horário (validade) e de quem está logado
  const { token } = await params;
  let delivery: PublicDelivery | null = await getPublicDelivery(token, todayISO());
  let preview = false;
  if (!delivery) {
    const user = await getSessionUser();
    if (user && !user.mustChangePassword && canEverywhere(user, "projetos", "ver")) {
      delivery = await getDeliveryPreview(token);
      preview = delivery !== null;
    }
  }
  const { general } = await getSiteContent();
  const whatsapp = whatsAppLink(general.whatsapp, general.whatsappMessage);

  if (!delivery) {
    return (
      <main className="entrega__vazio">
        <Logo className="entrega__logo" tone="roxo" />
        <h1>Esta página não está disponível</h1>
        <p>O link pode ter sido encerrado ou ainda não foi liberado. Fale com a gente para receber um novo.</p>
        {whatsapp ? (
          <a className="entrega__botao entrega__botao--principal" href={whatsapp} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
            Falar com a NÓS
          </a>
        ) : null}
      </main>
    );
  }

  // na prévia nada é contado nem enviado
  const signalToken = preview ? null : token;
  const { cover } = delivery;
  return (
    <>
      <ViewSignal token={signalToken} />
      {preview ? (
        <p role="status" className="entrega__previa">
          Prévia — só você, logado no painel, vê esta página. O cliente só abre depois de publicada.
        </p>
      ) : null}
      <header className="entrega__topo">
        <Logo className="entrega__logo" tone="roxo" />
        <span className="entrega__selo">Feito por NÓS</span>
      </header>
      <main className="entrega__corpo">
        <section className="entrega__abertura" aria-labelledby="entrega-titulo">
          {delivery.greeting ? <p className="entrega__saudacao">{delivery.greeting}</p> : null}
          <h1 id="entrega-titulo">{delivery.title}</h1>
          {cover ? (
            <div className="entrega__capa" style={{ backgroundColor: cover.placeholderColor ?? undefined }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- as versões responsivas já vêm do pipeline de upload */}
              <img src={cover.url} srcSet={imageSrcSet(cover)} sizes="(min-width: 768px) 720px, 100vw" width={cover.width} height={cover.height} alt={cover.alt} fetchPriority="high" style={framingVars(cover.framing)} />
            </div>
          ) : null}
          {delivery.primary ? <DeliveryItemButton item={delivery.primary} token={signalToken} primary /> : null}
        </section>

        {delivery.items.length > 0 ? (
          <section className="entrega__materiais" aria-label="Materiais">
            {delivery.items.map((item) => (
              <DeliveryItemButton key={item.id} item={item} token={signalToken} />
            ))}
          </section>
        ) : null}

        {delivery.blocks.map((block) => (
          <section key={block.id} className="entrega__bloco" data-tipo={block.kind}>
            {block.title ? <h2>{block.title}</h2> : null}
            <Markdown className="entrega__texto">{block.text}</Markdown>
          </section>
        ))}

        {delivery.signature ? <p className="entrega__assinatura">{delivery.signature}</p> : null}

        <section className="entrega__bloco entrega__depois" aria-labelledby="entrega-avaliacao">
          <h2 id="entrega-avaliacao">Conta pra gente como foi</h2>
          <FeedbackForm token={signalToken} alreadySent={delivery.feedbackSent} />
        </section>

        <section className="entrega__fim" aria-labelledby="entrega-fim">
          <h2 id="entrega-fim">Quero criar novamente com a NÓS</h2>
          <div className="entrega__fim-acoes">
            <a className="entrega__botao entrega__botao--principal" href="/contato#formulario">
              Solicitar proposta
            </a>
            {whatsapp ? (
              <a className="entrega__botao" href={whatsapp} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
                Chamar no WhatsApp
              </a>
            ) : null}
          </div>
        </section>
      </main>
    </>
  );
}
