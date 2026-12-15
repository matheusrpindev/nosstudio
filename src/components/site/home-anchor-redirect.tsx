"use client";

/**
 * Links antigos para seções da página inicial (ex.: `/#faq`, `/#como-funciona`) continuam funcionando quando a
 * seção está desligada (versão curta): se a âncora da URL não existe na página, leva para a página interna onde
 * o conteúdo passou a morar (`HOME_ANCHOR_DESTINATIONS`). Com a seção ligada, nada acontece.
 */
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { HOME_ANCHOR_DESTINATIONS } from "@/lib/site/home-layout";

export function HomeAnchorRedirect() {
  const router = useRouter();
  useEffect(() => {
    const check = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const destination = id ? HOME_ANCHOR_DESTINATIONS[id] : undefined;
      if (destination && !document.getElementById(id)) router.replace(destination);
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, [router]);
  return null;
}
