import { ExternalLink, Star, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { StatusBadge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { DescriptionList } from "@/components/ui/description-list";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ActionForm, Field, FieldRow, FormActions, SubmitButton } from "@/components/ui/form";
import { DateInput, Input, Select, Textarea } from "@/components/ui/input";
import { ImageField } from "@/components/ui/media-fields";
import { PageHeader } from "@/components/ui/page-header";
import { DateText } from "@/components/ui/text";
import { requirePermission } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { DELIVERY_LIMITS, DELIVERY_TRANSITIONS, deliveryPath, deliveryPublishBlockers, deliveryWhatsAppMessage, effectiveDeliveryStatus } from "@/lib/deliveries";
import { DELIVERY_STATUS_LABELS, DELIVERY_TEMPLATE_LABELS } from "@/lib/domain";
import { env } from "@/lib/env";
import { whatsAppLink } from "@/lib/format";
import { canEverywhere } from "@/lib/permissions";
import { getDelivery } from "@/server/deliveries/admin";
import { getMediaValue } from "@/server/media";
import { getClientOptions, getProjectOptions } from "@/server/options";
import { deleteDeliveryAction, rotateDeliveryLinkAction, updateDeliveryAction, updateDeliveryStatusAction } from "../actions";
import { BlocksField, ItemsField, LinkTools } from "../fields";
import { DELIVERY_STATUS_ACTIONS, DELIVERY_STATUS_TONES } from "../ui";

export const metadata: Metadata = { title: "Entrega" };
export const instant = false;

const asOptions = (list: { value: number; label: string }[]) => list.map((o) => ({ value: String(o.value), label: o.label }));

export default async function DeliveryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("projetos", "ver");
  const id = Number((await params).id);
  const delivery = Number.isInteger(id) && id > 0 ? await getDelivery(id) : null;
  if (!delivery) notFound();

  const canEdit = canEverywhere(user, "projetos", "editar");
  const canShare = canEverywhere(user, "projetos", "compartilhar");
  const canDelete = canEverywhere(user, "projetos", "excluir");
  const today = todayISO();
  const status = effectiveDeliveryStatus(delivery, today);
  const live = status === "publicado";
  const [clients, projects, cover] = await Promise.all([getClientOptions(), getProjectOptions(), getMediaValue(delivery.coverMediaId)]);
  const url = `${env.siteUrl}${deliveryPath(delivery.token)}`;
  // com o WhatsApp do cliente cadastrado a conversa já abre nele; sem, o WhatsApp pede para escolher o contato
  const message = deliveryWhatsAppMessage(delivery, url);
  const whatsappHref = whatsAppLink(delivery.client?.whatsapp, message) || `https://wa.me/?text=${encodeURIComponent(message)}`;
  const blockers = deliveryPublishBlockers(delivery, today);
  const nextSteps = (status === "expirado" ? ["revogado" as const] : DELIVERY_TRANSITIONS[delivery.status === "expirado" ? "publicado" : delivery.status]).filter(
    (next) => (next === "publicado" || next === "revogado" ? canShare : canEdit),
  );
  const clicked = delivery.items.map((item) => ({ item, click: delivery.clicks[item.id] })).filter((row) => row.click);

  return (
    <>
      <PageHeader
        title={delivery.name}
        description={`${DELIVERY_TEMPLATE_LABELS[delivery.template]}${delivery.client ? ` · ${delivery.client.name}` : ""}${delivery.project ? ` · ${delivery.project.title}` : ""}`}
        back={{ href: "/painel/entregas", label: "Entregas" }}
        badge={<StatusBadge value={status} labels={DELIVERY_STATUS_LABELS} tones={DELIVERY_STATUS_TONES} />}
        actions={
          <ButtonLink href={deliveryPath(delivery.token)} external variant="secondary" icon={<ExternalLink />}>
            {live ? "Abrir página" : "Pré-visualizar"}
          </ButtonLink>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="min-w-0">
          {canEdit ? (
            <ActionForm action={updateDeliveryAction} hidden={{ id: delivery.id }} className="space-y-4">
              <Card as="section" aria-labelledby="dados-titulo" className="space-y-5">
                <CardHeader id="dados-titulo" title="Dados" />
                <Field name="name" label="Nome interno" hint="Só aparece no painel." required>
                  <Input autoComplete="off" maxLength={120} defaultValue={delivery.name} />
                </Field>
                <FieldRow>
                  <Field name="clientId" label="Cliente" required>
                    <Select options={asOptions(clients)} placeholder="Selecione" defaultValue={delivery.clientId ? String(delivery.clientId) : ""} />
                  </Field>
                  <Field name="projectId" label="Projeto" optional>
                    <Select options={asOptions(projects)} placeholder="Sem projeto" defaultValue={delivery.projectId ? String(delivery.projectId) : ""} />
                  </Field>
                </FieldRow>
                <Field name="expiresAt" label="Válida até" hint="Último dia em que o link abre. Vazio = sem validade." optional>
                  <DateInput defaultValue={delivery.expiresAt ?? ""} />
                </Field>
              </Card>

              <Card as="section" aria-labelledby="abertura-titulo" className="space-y-5">
                <CardHeader id="abertura-titulo" title="Abertura" description="O que o cliente vê primeiro. Campo vazio não aparece." />
                <Field name="title" label="Título" hint="Ex.: Seu Reels está pronto!" optional>
                  <Input autoComplete="off" maxLength={DELIVERY_LIMITS.title} defaultValue={delivery.title} />
                </Field>
                <Field name="greeting" label="Saudação" hint="Uma linha acima do título. Ex.: Oi, pessoal!" optional>
                  <Input autoComplete="off" maxLength={DELIVERY_LIMITS.greeting} defaultValue={delivery.greeting} />
                </Field>
                <ImageField name="coverMediaId" label="Capa" hint="Foto do trabalho ou da equipe. Fica pública só enquanto a entrega estiver publicada." defaultValue={cover} aspect="16/9" framing={{ desktop: "16/9", mobile: "4/5" }} />
              </Card>

              <Card as="section" aria-labelledby="materiais-titulo" className="space-y-5">
                <CardHeader id="materiais-titulo" title="Materiais" description="Os arquivos ficam no Drive (ou no YouTube/Vimeo): aqui entram os links. Um clique registra a intenção, não confirma o download." />
                <ItemsField defaultValue={delivery.items} />
              </Card>

              <Card as="section" aria-labelledby="textos-titulo" className="space-y-5">
                <CardHeader id="textos-titulo" title="Textos" />
                <BlocksField defaultValue={delivery.blocks} />
                <Field name="signature" label="Assinatura" hint="Ex.: Pedro e Laura · NÓS Studio" optional>
                  <Input autoComplete="off" maxLength={DELIVERY_LIMITS.signature} defaultValue={delivery.signature} />
                </Field>
              </Card>

              <Card as="section" aria-labelledby="notas-titulo" className="space-y-5">
                <CardHeader id="notas-titulo" title="Observações internas" description="Nunca aparecem para o cliente." />
                <Field name="internalNotes" label="Observações" hideLabel optional>
                  <Textarea rows={3} maxLength={4000} defaultValue={delivery.internalNotes} />
                </Field>
              </Card>

              <FormActions>
                <SubmitButton pendingLabel="Salvando…">Salvar entrega</SubmitButton>
              </FormActions>
            </ActionForm>
          ) : (
            <Alert tone="info">Você pode ver esta entrega, mas não editar.</Alert>
          )}
        </div>

        <aside className="space-y-4">
          <Card as="section" aria-labelledby="publicacao-titulo" className="space-y-4">
            <CardHeader
              id="publicacao-titulo"
              title="Publicação"
              description={
                live
                  ? "O link está aberto para quem o receber."
                  : status === "expirado"
                    ? "A validade passou: o link não abre. Mude a data em “Válida até” e salve, ou revogue."
                    : status === "revogado"
                      ? "O link foi revogado e não abre."
                      : "O cliente ainda não consegue abrir o link."
              }
            />
            {!live && blockers.length > 0 && delivery.status !== "revogado" ? (
              <Alert tone="alerta" title="Antes de publicar">
                <ul className="list-disc space-y-1 pl-4">
                  {blockers.map((blocker) => (
                    <li key={blocker}>{blocker}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}
            <div className="flex flex-col gap-2">
              {nextSteps.map((next) =>
                next === "publicado" || next === "revogado" ? (
                  <ConfirmDialog
                    key={next}
                    trigger={<Button variant={next === "revogado" ? "danger-ghost" : "primary"}>{DELIVERY_STATUS_ACTIONS[next]}</Button>}
                    title={next === "publicado" ? "Publicar esta entrega?" : "Revogar o link?"}
                    description={
                      next === "publicado"
                        ? "Quem tiver o link passa a ver a página. Salve as alterações do formulário antes de publicar."
                        : "A página deixa de abrir na hora, para todo mundo que tem o link. Dá para voltar a rascunho e publicar de novo depois."
                    }
                    confirmLabel={next === "publicado" ? "Publicar" : "Revogar"}
                    tone={next === "publicado" ? "primary" : "danger"}
                    action={updateDeliveryStatusAction}
                    hidden={{ id: delivery.id, status: next }}
                  />
                ) : (
                  <ActionForm key={next} action={updateDeliveryStatusAction} hidden={{ id: delivery.id, status: next }}>
                    <SubmitButton variant="secondary" block pendingLabel="Salvando…">
                      {DELIVERY_STATUS_ACTIONS[next]}
                    </SubmitButton>
                  </ActionForm>
                ),
              )}
            </div>
          </Card>

          <Card as="section" aria-labelledby="link-titulo" className="space-y-4">
            <CardHeader id="link-titulo" title="Link da entrega" description={live ? "Envie só para o cliente: quem tiver o link abre a página." : "O link só abre para o cliente depois de publicar. Logado no painel, você vê a prévia."} />
            <LinkTools url={url} whatsappHref={whatsappHref} pdfHref={`/painel/entregas/${delivery.id}/pdf`} live={live} />
            {canShare ? (
              <ConfirmDialog
                trigger={<Button variant="ghost">Trocar o link</Button>}
                title="Trocar o link desta entrega?"
                description="Um endereço novo é gerado e o antigo para de abrir na hora. Use se o link foi parar com quem não devia; depois envie o novo ao cliente."
                confirmLabel="Trocar o link"
                tone="primary"
                action={rotateDeliveryLinkAction}
                hidden={{ id: delivery.id }}
              />
            ) : null}
          </Card>

          <Card as="section" aria-labelledby="acompanhamento-titulo" className="space-y-4">
            <CardHeader id="acompanhamento-titulo" title="Acompanhamento" description="Só totais: não guardamos quem abriu. Um clique não confirma que o download terminou." />
            <DescriptionList
              items={[
                { label: "Visualizações", value: String(delivery.viewCount) },
                { label: "Último acesso", value: delivery.lastViewedAt ? <DateText value={delivery.lastViewedAt} format="datetime" /> : "—" },
                { label: "Publicada em", value: delivery.publishedAt ? <DateText value={delivery.publishedAt} format="datetime" /> : "—" },
              ]}
            />
            {clicked.length > 0 ? (
              <ul className="divide-borda divide-y text-sm">
                {clicked.map(({ item, click }) => (
                  <li key={item.id} className="flex items-baseline justify-between gap-3 py-2">
                    <span className="text-texto min-w-0 break-words">{item.label || "Material sem nome"}</span>
                    <span className="text-texto-suave shrink-0 tabular-nums">
                      {click.count} {click.count === 1 ? "clique" : "cliques"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-texto-suave text-sm">Nenhum clique nos materiais por enquanto.</p>
            )}
          </Card>

          <Card as="section" aria-labelledby="avaliacao-titulo" className="space-y-3">
            <CardHeader id="avaliacao-titulo" title="Avaliação do cliente" />
            {delivery.feedbackAt ? (
              <>
                <p className="text-texto flex items-center gap-1.5 text-sm font-semibold">
                  <Star aria-hidden="true" className="text-detalhe size-4" />
                  Nota {delivery.feedbackRating} de 5 · <DateText value={delivery.feedbackAt} />
                </p>
                {delivery.feedbackText ? <p className="text-texto text-sm leading-relaxed whitespace-pre-line">{delivery.feedbackText}</p> : <p className="text-texto-suave text-sm">Sem texto.</p>}
                <ul className="text-texto-suave space-y-1 text-sm">
                  <li>Publicar o depoimento: <strong className="text-texto">{delivery.feedbackAllowTestimonial ? "autorizado" : "não autorizado"}</strong></li>
                  <li>Usar as imagens no portfólio: <strong className="text-texto">{delivery.feedbackAllowPortfolio ? "autorizado" : "não autorizado"}</strong></li>
                </ul>
                <p className="text-texto-suave text-xs leading-relaxed">
                  Nada é publicado sozinho. Com a autorização, cadastre o depoimento em <Link className="link" href="/painel/site/depoimentos">Editar site › Depoimentos</Link> e revise antes de publicar.
                </p>
              </>
            ) : (
              <p className="text-texto-suave text-sm">O cliente ainda não avaliou. O pedido de nota aparece no fim da página da entrega.</p>
            )}
          </Card>

          {canDelete ? (
            <ConfirmDialog
              trigger={
                <Button variant="danger-ghost" icon={<Trash2 />}>
                  Excluir entrega
                </Button>
              }
              title="Excluir esta entrega?"
              description="A página deixa de existir e o link para de abrir. A avaliação do cliente e os totais de acesso também são apagados. Não dá para desfazer."
              confirmLabel="Excluir entrega"
              action={deleteDeliveryAction}
              hidden={{ id: delivery.id }}
            />
          ) : null}
        </aside>
      </div>
    </>
  );
}
