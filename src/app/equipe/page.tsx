import { ArrowRight, CheckCircle2, ClipboardList } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { requireTeamUser } from "@/lib/auth";
import { formatDate, formatRelativeDay, todayISO } from "@/lib/dates";
import { PROJECT_STAGE_LABELS, SERVICE_INTEREST_LABELS, TASK_PRIORITY_LABELS } from "@/lib/domain";
import { listTeamProjectViews } from "@/server/access";
import { listMyTasks } from "@/server/team";
import { TaskToggle } from "./task-toggle";

export const metadata: Metadata = { title: "Meu trabalho" };
export const instant = false;

/** "Meu trabalho": as tarefas da pessoa por prazo e os projetos em que ela está escalada — nada além disso. */
export default async function EquipeHomePage() {
  const user = await requireTeamUser();
  const today = todayISO();
  const [tasks, projects] = await Promise.all([listMyTasks(user), listTeamProjectViews(user)]);
  const open = tasks.filter((task) => !task.done);
  const active = projects.filter((project) => project.stage !== "cancelado");

  if (active.length === 0 && open.length === 0) {
    return <EmptyState icon={<ClipboardList />} title="Meu trabalho" description="Você ainda não está escalado em nenhum projeto. Quando a gestão incluir você em um, ele aparece aqui." />;
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-texto text-2xl leading-tight font-extrabold tracking-tight sm:text-[1.75rem]">Meu trabalho</h1>
        <p className="text-texto-suave mt-1.5 text-sm leading-relaxed sm:text-[0.9375rem]">Suas tarefas por prazo e os projetos em que você está.</p>
      </header>

      <Card as="section" flush aria-labelledby="tarefas-titulo">
        <div className="px-4 pt-4 sm:px-5 sm:pt-5">
          <CardHeader id="tarefas-titulo" title="Tarefas" description="Da mais urgente para a menos urgente." />
        </div>
        {open.length === 0 ? (
          <p className="text-texto-suave flex items-center gap-2 px-4 pb-5 text-sm sm:px-5">
            <CheckCircle2 aria-hidden="true" className="text-sucesso size-4 shrink-0" />
            Nenhuma tarefa aberta com você.
          </p>
        ) : (
          <ul className="divide-borda border-borda divide-y border-t">
            {open.map((task) => (
              <li key={task.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                <span className="min-w-0 flex-1">
                  <span className="text-texto block font-semibold break-words">{task.title}</span>
                  <span className="text-texto-suave mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem]">
                    <Link href={`/equipe/projetos/${task.projectId}`} className="link font-semibold">
                      {task.projectTitle}
                    </Link>
                    {task.dueDate ? (
                      <Badge tone={task.dueDate < today ? "perigo" : task.dueDate === today ? "alerta" : "neutral"}>
                        {formatDate(task.dueDate)} · {formatRelativeDay(task.dueDate, today)}
                      </Badge>
                    ) : (
                      <span>sem prazo</span>
                    )}
                    {task.priority === "alta" ? <Badge tone="roxo">Prioridade {TASK_PRIORITY_LABELS[task.priority].toLowerCase()}</Badge> : null}
                  </span>
                  {task.description ? <span className="text-texto-suave mt-1.5 block text-sm leading-relaxed whitespace-pre-line break-words">{task.description}</span> : null}
                </span>
                <TaskToggle taskId={task.id} done={false} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <section aria-labelledby="projetos-titulo">
        <h2 id="projetos-titulo" className="text-texto mb-3 text-lg font-extrabold tracking-tight">
          Meus projetos
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {active.map((project) => (
            <li key={project.id}>
              <Link href={`/equipe/projetos/${project.id}`} className="card hover:border-detalhe flex h-full items-center gap-3 p-4 sm:p-5">
                <span className="min-w-0 flex-1">
                  <span className="text-texto block font-bold break-words">{project.title}</span>
                  <span className="text-texto-suave mt-0.5 block text-[0.8125rem]">
                    {SERVICE_INTEREST_LABELS[project.serviceType]}
                    {project.membership.role ? ` · ${project.membership.role}` : ""}
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-2">
                    <Badge tone={project.stage === "entregue" ? "sucesso" : "roxo"}>{PROJECT_STAGE_LABELS[project.stage]}</Badge>
                    {project.eventDate ? <span className="text-texto-suave text-[0.8125rem]">Data: {formatDate(project.eventDate)}</span> : null}
                  </span>
                </span>
                <ArrowRight aria-hidden="true" className="text-texto-suave size-4 shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
