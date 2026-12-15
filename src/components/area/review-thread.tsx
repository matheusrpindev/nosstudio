import { ExternalLink } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/dates";
import { REVIEW_STATUS_LABELS, type ReviewStatus } from "@/lib/domain";
import { safeUrl } from "@/lib/format";
import { formatVideoTime, type ClientReviewVersion, type ReviewThread } from "@/lib/reviews";

export const REVIEW_STATUS_TONES: Record<ReviewStatus, BadgeTone> = { aguardando: "alerta", ajustes: "roxo", aprovado: "sucesso", substituida: "neutral" };

export function ReviewStatusBadge({ status }: { status: ReviewStatus }) {
  return <Badge tone={REVIEW_STATUS_TONES[status]}>{REVIEW_STATUS_LABELS[status]}</Badge>;
}

/** Uma versão pronta para desenhar. A do cliente (`ClientReviewVersion`) já vem neste formato, sem notas internas. */
export type DisplayComment = ClientReviewVersion["comments"][number] & { internal?: boolean };
export type DisplayVersion = Omit<ClientReviewVersion, "comments"> & { releasedByName?: string; comments: DisplayComment[] };

/** Painel e Área da Equipe: tudo, inclusive notas internas e o nome de quem escreveu. NUNCA use na Área do Cliente. */
export function toStaffVersions(thread: ReviewThread, viewerId: number, options: { hideClientNames?: boolean } = {}): DisplayVersion[] {
  // a equipe escalada não recebe o nome das pessoas do cliente (a visão dela do projeto não tem o cliente)
  const clientName = (name: string) => (options.hideClientNames ? "Cliente" : name);
  return [...thread.versions]
    .sort((a, b) => b.number - a.number)
    .map((version) => ({
      id: version.id,
      number: version.number,
      url: safeUrl(version.url),
      note: version.note,
      status: version.status,
      releasedAt: version.createdAt.getTime(),
      releasedByName: version.releasedByName,
      decidedByName: version.decidedByName ? clientName(version.decidedByName) : "",
      decidedAt: version.decidedAt ? version.decidedAt.getTime() : null,
      comments: [...version.comments]
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((comment) => ({
          id: comment.id,
          mine: comment.authorId === viewerId,
          side: comment.side,
          author: comment.side === "cliente" ? clientName(comment.authorName) : comment.authorName,
          body: comment.body,
          videoSeconds: comment.videoSeconds,
          at: comment.createdAt.getTime(),
          internal: comment.internal,
        })),
    }));
}

/** O que aconteceu com a versão, em uma linha: quem liberou, quem decidiu e quando. */
export function VersionFacts({ version, viewer }: { version: DisplayVersion; viewer: "cliente" | "nos" }) {
  const decided =
    version.decidedAt === null
      ? null
      : `${version.status === "aprovado" ? "Aprovada" : "Ajustes pedidos"} por ${version.decidedByName || (viewer === "cliente" ? "você" : "cliente")} em ${formatDateTime(new Date(version.decidedAt))}`;
  return (
    <p className="text-texto-suave text-[0.8125rem] leading-relaxed">
      Liberada em {formatDateTime(new Date(version.releasedAt))}
      {version.releasedByName ? ` por ${version.releasedByName}` : ""}
      {decided ? ` · ${decided}` : ""}
    </p>
  );
}

export function MaterialLink({ url, label = "Abrir o material" }: { url: string; label?: string }) {
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
      <ExternalLink aria-hidden="true" className="size-4" />
      {label}
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  );
}

/** Conversa de uma versão. `viewer` decide de que lado ficam os balões "meus". */
export function CommentList({ comments, empty }: { comments: DisplayComment[]; empty?: string }) {
  if (comments.length === 0) return empty ? <p className="text-texto-suave text-sm">{empty}</p> : null;
  return (
    <ol className="space-y-3">
      {comments.map((comment) => (
        <li
          key={comment.id}
          className={cn("rounded-cartao border px-4 py-3", comment.internal ? "border-alerta/40 bg-alerta-claro" : comment.mine ? "border-detalhe-medio bg-detalhe-suave" : "border-borda bg-superficie-alta")}
        >
          <p className="text-texto-suave flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold">
            <span className="text-texto">{comment.mine ? "Você" : comment.author}</span>
            <span>{formatDateTime(new Date(comment.at))}</span>
            {comment.videoSeconds !== null ? <Badge tone="roxo">no vídeo: {formatVideoTime(comment.videoSeconds)}</Badge> : null}
            {comment.internal ? <Badge tone="alerta">Nota interna · o cliente não vê</Badge> : null}
          </p>
          <p className="text-texto mt-1.5 text-[0.9375rem] leading-relaxed whitespace-pre-line break-words">{comment.body}</p>
        </li>
      ))}
    </ol>
  );
}

/** Versões anteriores, recolhidas: o histórico fica quando o material é trocado. */
export function VersionHistory({ versions, viewer }: { versions: DisplayVersion[]; viewer: "cliente" | "nos" }) {
  if (versions.length === 0) return null;
  return (
    <div className="space-y-2">
      {versions.map((version) => (
        <details key={version.id} className="border-borda rounded-cartao border">
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 px-4 py-2 text-sm font-semibold">
            <span className="text-texto">Versão {version.number}</span>
            <ReviewStatusBadge status={version.status} />
            <span className="text-texto-suave text-xs font-medium">
              {version.comments.length} {version.comments.length === 1 ? "comentário" : "comentários"}
            </span>
          </summary>
          <div className="border-borda space-y-3 border-t px-4 py-3">
            <VersionFacts version={version} viewer={viewer} />
            {version.note ? <p className="text-texto text-sm leading-relaxed whitespace-pre-line">{version.note}</p> : null}
            <MaterialLink url={version.url} label={`Abrir a versão ${version.number}`} />
            <CommentList comments={version.comments} />
          </div>
        </details>
      ))}
    </div>
  );
}
