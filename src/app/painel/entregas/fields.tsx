"use client";

/** Campos de lista do formulário de entrega (blocos de texto e materiais) e as ferramentas do link. */
import { Check, Copy, FileDown, MessageCircle } from "lucide-react";
import { useState } from "react";
import type { DeliveryBlock, DeliveryItem } from "@/db/schema";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { ObjectListField } from "@/components/ui/list-fields";
import { toast } from "@/components/ui/toast";
import { DELIVERY_LIMITS } from "@/lib/deliveries";
import { DELIVERY_BLOCK_KIND_LABELS, DELIVERY_ITEM_KIND_LABELS, type DeliveryBlockKind, type DeliveryItemKind } from "@/lib/domain";

/** Id estável de uma linha nova (mesmo formato aceito pelo servidor). */
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

export function BlocksField({ defaultValue }: { defaultValue: DeliveryBlock[] }) {
  return (
    <ObjectListField<DeliveryBlock>
      name="blocks"
      label="Blocos de texto"
      hint="Aparecem na página na ordem daqui. Bloco sem texto não aparece para o cliente."
      defaultValue={defaultValue}
      addLabel="Adicionar bloco"
      max={DELIVERY_LIMITS.blocks}
      emptyLabel="Nenhum bloco de texto."
      createItem={() => ({ id: newId(), kind: "livre", title: "", text: "" })}
      itemLabel={(item, index) => item.title || `Bloco ${index + 1}`}
      renderItem={(item, update, index) => (
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
            <Select aria-label={`Tipo do bloco ${index + 1}`} options={DELIVERY_BLOCK_KIND_LABELS} value={item.kind} onChange={(event) => update({ kind: event.target.value as DeliveryBlockKind })} />
            <Input aria-label={`Título do bloco ${index + 1}`} placeholder="Título do bloco" maxLength={DELIVERY_LIMITS.title} value={item.title} onChange={(event) => update({ title: event.target.value })} />
          </div>
          <Textarea aria-label={`Texto do bloco ${index + 1}`} placeholder="Texto (aceita parágrafos, **negrito** e links)" rows={4} maxLength={DELIVERY_LIMITS.text} value={item.text} onChange={(event) => update({ text: event.target.value })} />
        </div>
      )}
    />
  );
}

export function ItemsField({ defaultValue }: { defaultValue: DeliveryItem[] }) {
  return (
    <ObjectListField<DeliveryItem>
      name="items"
      label="Materiais (botões)"
      hint="O primeiro material do tipo “Assistir” vira o botão principal, logo abaixo da capa. Material sem link (ou sem texto, no caso de “Copiar texto”) não aparece."
      defaultValue={defaultValue}
      addLabel="Adicionar material"
      max={DELIVERY_LIMITS.items}
      emptyLabel="Nenhum material."
      createItem={() => ({ id: newId(), kind: "link", label: "", url: "", text: "" })}
      itemLabel={(item, index) => item.label || `Material ${index + 1}`}
      renderItem={(item, update, index) => (
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
            <Select aria-label={`Tipo do material ${index + 1}`} options={DELIVERY_ITEM_KIND_LABELS} value={item.kind} onChange={(event) => update({ kind: event.target.value as DeliveryItemKind })} />
            <Input aria-label={`Texto do botão ${index + 1}`} placeholder="Texto do botão (ex.: Baixar capa)" maxLength={DELIVERY_LIMITS.label} value={item.label} onChange={(event) => update({ label: event.target.value })} />
          </div>
          {item.kind === "copiar" ? (
            <Textarea aria-label={`Texto que o cliente copia (material ${index + 1})`} placeholder="Texto que o cliente copia (ex.: a legenda pronta)" rows={4} maxLength={DELIVERY_LIMITS.text} value={item.text} onChange={(event) => update({ text: event.target.value })} />
          ) : (
            <Input
              aria-label={`Link do material ${index + 1}`}
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoComplete="off"
              placeholder="https:// (Drive, YouTube, Vimeo…)"
              maxLength={DELIVERY_LIMITS.url}
              value={item.url}
              onChange={(event) => update({ url: event.target.value })}
            />
          )}
        </div>
      )}
    />
  );
}

/** Copiar o link e abrir a mensagem pronta no WhatsApp. */
export function LinkTools({ url, whatsappHref, pdfHref, live }: { url: string; whatsappHref: string; pdfHref: string; live: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast("Link copiado.");
    } catch {
      toast.error("Não consegui copiar. Selecione o link e copie à mão.");
    }
  }
  return (
    <div className="space-y-3">
      <output data-testid="link-entrega" className="bg-superficie-alta rounded-campo text-texto block p-3 font-mono text-xs break-all select-all">
        {url}
      </output>
      <div className="flex flex-col gap-2">
        <Button variant="secondary" icon={copied ? <Check /> : <Copy />} onClick={copy}>
          {copied ? "Copiado" : "Copiar link"}
        </Button>
        {live ? (
          <ButtonLink href={whatsappHref} external variant="secondary" icon={<MessageCircle />}>
            Enviar por WhatsApp
          </ButtonLink>
        ) : null}
        <ButtonLink href={pdfHref} download variant="secondary" icon={<FileDown />}>
          Baixar PDF com o link
        </ButtonLink>
      </div>
    </div>
  );
}
