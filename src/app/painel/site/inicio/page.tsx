import { ExternalLink, Minimize2, RotateCcw, Undo2 } from "lucide-react";
import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { canEverywhere } from "@/lib/permissions";
import { HOME_SECTION_INFO, isShortHomeLayout } from "@/lib/site/home-layout";
import { getHomeLayoutForEdit, hasHomeLayoutBackup } from "@/server/site/home-layout";
import { applyShortHomeAction, moveHomeSectionAction, reorderHomeSectionsAction, resetHomeLayoutAction, restoreHomeBackupAction, toggleHomeSectionAction } from "./actions";
import { SectionsEditor, type SectionRow } from "./sections-editor";
import { getHomeSectionStatus } from "./status";

export const metadata: Metadata = { title: "Página inicial do site" };
export const instant = false;

/**
 * Ordem e visibilidade das seções da página inicial (briefing v2, seção 03: "permitir reorganizar e ocultar
 * seções"). O topo e o rodapé são fixos; o conteúdo de cada seção é editado na tela indicada em "Conteúdo".
 */
export default async function HomeLayoutPage() {
  const user = await requirePermission("site", "ver");
  const canEdit = canEverywhere(user, "site", "editar");
  const [{ layout, customized }, status, hasBackup] = await Promise.all([getHomeLayoutForEdit(), getHomeSectionStatus(), hasHomeLayoutBackup()]);
  const isShort = isShortHomeLayout(layout);

  const rows: SectionRow[] = layout.map((item) => ({
    id: item.id,
    visible: item.visible,
    ...HOME_SECTION_INFO[item.id],
    ...status[item.id],
  }));
  const waiting = rows.filter((row) => row.visible && !row.hasContent).length;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Página inicial"
        description="Escolha a ordem das seções da página inicial e quais aparecem. Arraste pela alça ou use as setas; a chave liga e desliga. O site muda na hora."
        actions={
          <ButtonLink href="/" external variant="secondary" icon={<ExternalLink />}>
            Ver a página inicial
          </ButtonLink>
        }
      />

      <Alert tone="info" title="O que fica fixo" className="mb-5">
        A barra de avisos, o menu, o topo da página (onde entrará o carrossel de banners) e o rodapé não entram nesta lista: ficam sempre no mesmo lugar. Seção ligada
        mas sem conteúdo publicado não aparece no site{waiting > 0 ? ` — hoje ${waiting === 1 ? "há 1 nessa situação" : `há ${waiting} nessa situação`}` : ""}.
      </Alert>

      {canEdit ? (
        <Card as="section" aria-labelledby="versao-curta" className="mb-5">
          <CardHeader
            id="versao-curta"
            title="Versão curta"
            description={
              isShort
                ? "A página inicial está na versão curta: só o topo (banners) e o rodapé. Os conteúdos continuam nas páginas internas (Sobre, Serviços, Planos e Contato)."
                : "Deixa a página inicial só com o topo (banners) e o rodapé. Nada é apagado: as seções ficam desligadas e os conteúdos continuam nas páginas internas (Sobre, Serviços, Planos e Contato). A página de agora fica guardada para restaurar."
            }
            action={
              <div className="flex flex-wrap gap-2">
                {hasBackup ? (
                  <ConfirmDialog
                    trigger={
                      <Button variant="secondary" icon={<Undo2 />}>
                        Restaurar página anterior
                      </Button>
                    }
                    title="Restaurar a página inicial anterior?"
                    description="A página inicial volta a ter as seções e a ordem de antes da versão curta. O site muda na hora."
                    confirmLabel="Restaurar página anterior"
                    tone="primary"
                    action={restoreHomeBackupAction}
                  />
                ) : null}
                {!isShort ? (
                  <ConfirmDialog
                    trigger={<Button icon={<Minimize2 />}>Aplicar versão curta</Button>}
                    title="Aplicar a versão curta?"
                    description="Todas as seções abaixo saem da página inicial e ficam só o topo e o rodapé. O site muda na hora. Dá para voltar em “Restaurar página anterior”."
                    confirmLabel="Aplicar versão curta"
                    tone="primary"
                    action={applyShortHomeAction}
                  />
                ) : null}
              </div>
            }
          />
        </Card>
      ) : null}

      <SectionsEditor rows={rows} canEdit={canEdit} moveAction={moveHomeSectionAction} reorderAction={reorderHomeSectionsAction} toggleAction={toggleHomeSectionAction} />

      {canEdit ? (
        <Card as="section" aria-labelledby="restaurar-ordem" className="mt-6">
          <CardHeader
            id="restaurar-ordem"
            title="Voltar à ordem original"
            description={
              customized
                ? "A ordem ou a visibilidade foi alterada. Restaurar devolve a sequência combinada no briefing, com todas as seções ligadas."
                : "A página inicial está na ordem combinada no briefing, com todas as seções ligadas."
            }
            action={
              customized ? (
                <ConfirmDialog
                  trigger={
                    <Button variant="danger-ghost" icon={<RotateCcw />}>
                      Restaurar ordem original
                    </Button>
                  }
                  title="Restaurar a ordem original?"
                  description="A página inicial volta à sequência do briefing e todas as seções são ligadas de novo. Os textos não mudam."
                  confirmLabel="Restaurar ordem original"
                  action={resetHomeLayoutAction}
                />
              ) : null
            }
          />
        </Card>
      ) : null}
    </div>
  );
}
