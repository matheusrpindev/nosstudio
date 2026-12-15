"use client";

import { Check, RotateCcw } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { toggleMyTaskAction } from "./actions";

/** Botão de concluir/reabrir uma tarefa da própria pessoa. */
export function TaskToggle({ taskId, done }: { taskId: number; done: boolean }) {
  return (
    <ActionForm action={toggleMyTaskAction} hidden={{ taskId, done: done ? "0" : "1" }} className="shrink-0">
      <SubmitButton variant={done ? "ghost" : "secondary"} size="sm" icon={done ? <RotateCcw /> : <Check />} pendingLabel="Salvando…">
        {done ? "Reabrir" : "Concluir"}
      </SubmitButton>
    </ActionForm>
  );
}
