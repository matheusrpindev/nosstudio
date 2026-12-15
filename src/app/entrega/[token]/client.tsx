"use client";

/** Partes interativas da página de entrega: tema, registro de visita/clique, copiar texto e avaliação. */
import { useEffect, useState, type ReactNode } from "react";
import type { PublicDeliveryItem } from "@/lib/deliveries";
import { deliveryFeedbackAction, deliverySignalAction } from "./actions";

type Theme = "claro" | "escuro";
const THEME_KEY = "nos-entrega-tema";

/** Raiz da página: aplica o tema (padrão = o do aparelho; a escolha da pessoa fica guardada no navegador). */
export function DeliveryShell({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- preferência guardada só existe no navegador
      if (saved === "claro" || saved === "escuro") setTheme(saved);
    } catch {
      /* sem armazenamento (aba privada): fica o tema do aparelho */
    }
  }, []);
  const toggle = () => {
    const current: Theme = theme ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro");
    const next: Theme = current === "escuro" ? "claro" : "escuro";
    setTheme(next);
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      /* ignora */
    }
  };
  return (
    <div className="entrega" data-tema={theme ?? "auto"}>
      <button type="button" className="entrega__tema" onClick={toggle} aria-label="Alternar entre tema claro e escuro">
        <span aria-hidden="true" className="entrega__tema-icone" />
        Tema
      </button>
      {children}
    </div>
  );
}

/** Conta a visualização uma vez por aba (recarregar não conta de novo). Sem `token` (prévia), não faz nada. */
export function ViewSignal({ token }: { token: string | null }) {
  useEffect(() => {
    if (!token) return;
    const key = `nos-entrega-vista:${token.slice(0, 8)}`;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, "1");
    } catch {
      /* sem armazenamento: conta assim mesmo */
    }
    void deliverySignalAction({ token, kind: "visita" });
  }, [token]);
  return null;
}

export function DeliveryItemButton({ item, token, primary = false }: { item: PublicDeliveryItem; token: string | null; primary?: boolean }) {
  const [copied, setCopied] = useState(false);
  const track = () => {
    if (token) void deliverySignalAction({ token, kind: "clique", itemId: item.id });
  };
  const className = primary ? "entrega__botao entrega__botao--principal" : "entrega__botao";

  if (item.kind === "copiar") {
    const copy = async () => {
      track();
      try {
        await navigator.clipboard.writeText(item.text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      } catch {
        setCopied(false);
      }
    };
    return (
      <div className="entrega__copiar">
        <button type="button" className={className} onClick={copy}>
          {copied ? "Copiado!" : item.label}
        </button>
        <span role="status" className="entrega__sr">
          {copied ? "Texto copiado." : ""}
        </span>
        {/* o texto fica visível: se o navegador não deixar copiar, dá para selecionar à mão */}
        <p className="entrega__copiar-texto">{item.text}</p>
      </div>
    );
  }
  return (
    // sem `Referer`: o endereço desta página (que é o segredo do link) não vai para o Drive/YouTube
    <a className={className} href={item.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={track}>
      {item.label}
    </a>
  );
}

export function FeedbackForm({ token, alreadySent }: { token: string | null; alreadySent: boolean }) {
  const [rating, setRating] = useState(0);
  const [text, setText] = useState("");
  const [allowTestimonial, setAllowTestimonial] = useState(false);
  const [allowPortfolio, setAllowPortfolio] = useState(false);
  const [state, setState] = useState<{ pending: boolean; done: boolean; message: string }>({ pending: false, done: alreadySent, message: alreadySent ? "Você já avaliou esta entrega. Obrigado!" : "" });

  if (state.done) {
    return (
      <p role="status" className="entrega__obrigado">
        {state.message}
      </p>
    );
  }
  const submit = async () => {
    if (!token) return setState({ pending: false, done: false, message: "Na prévia a avaliação não é enviada." });
    if (rating < 1) return setState({ pending: false, done: false, message: "Escolha uma nota de 1 a 5." });
    setState({ pending: true, done: false, message: "" });
    const result = await deliveryFeedbackAction(token, { rating, text, allowTestimonial, allowPortfolio }).catch(() => ({ ok: false, message: "Não foi possível enviar agora. Tente de novo." }));
    setState({ pending: false, done: result.ok, message: result.message });
  };
  return (
    <form
      className="entrega__avaliacao"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <fieldset className="entrega__nota">
        <legend>Que nota você dá para este trabalho?</legend>
        <div className="entrega__nota-opcoes">
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} data-marcada={rating === value ? "" : undefined}>
              <input type="radio" name="nota" value={value} checked={rating === value} onChange={() => setRating(value)} />
              <span>{value}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="entrega__campo">
        <span>Quer deixar um depoimento? (opcional)</span>
        <textarea rows={4} maxLength={1500} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <label className="entrega__check">
        <input type="checkbox" checked={allowTestimonial} onChange={(event) => setAllowTestimonial(event.target.checked)} />
        <span>Autorizo a NÓS a publicar este depoimento.</span>
      </label>
      <label className="entrega__check">
        <input type="checkbox" checked={allowPortfolio} onChange={(event) => setAllowPortfolio(event.target.checked)} />
        <span>Autorizo a NÓS a usar as imagens deste trabalho no portfólio.</span>
      </label>
      <p className="entrega__nota-legal">As duas autorizações são opcionais e independentes. Nada é publicado sem revisão da NÓS.</p>
      <button type="submit" className="entrega__botao entrega__botao--principal" disabled={state.pending}>
        {state.pending ? "Enviando…" : "Enviar avaliação"}
      </button>
      {state.message ? (
        <p role="alert" className="entrega__erro">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
