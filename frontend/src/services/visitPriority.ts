import { supabase } from "@/lib/supabase";

export type UpdateVisitPriorityResult = {
  success: boolean;
  schedule: {
    id: string;
    is_priority: boolean;
    priority_note: string | null;
    priority_set_at: string | null;
    priority_set_by: string | null;
  };
  notified: boolean;
  notifiedReason: string | null;
  employeeName: string | null;
};

export async function updateVisitPriority(params: {
  scheduleId: string;
  isPriority: boolean;
  priorityNote?: string | null;
}): Promise<UpdateVisitPriorityResult> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error("Sessão expirada. Faça login novamente.");
  }

  const res = await fetch(
    `/api/cleaning-schedules/${encodeURIComponent(params.scheduleId)}/priority`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        isPriority: params.isPriority,
        priorityNote: params.priorityNote ?? null,
      }),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      data?.error || "Não foi possível atualizar a prioridade da visita."
    );
  }

  return data as UpdateVisitPriorityResult;
}

type SortableVisit = {
  status?: string | null;
  is_priority?: boolean | null;
  priority_set_at?: string | null;
  created_at?: string | null;
};

function isCompletedStatus(status?: string | null): boolean {
  const normalized = (status || "").toLowerCase();
  return (
    normalized === "concluido" ||
    normalized === "concluído" ||
    normalized === "confirmada" ||
    normalized === "em_execucao"
  );
}

/**
 * Ordena a lista de "Visitas de Hoje":
 * 1. Pendentes marcadas como prioridade (primeiro quem foi priorizado antes)
 * 2. Pendentes normais (ordem de criação)
 * 3. Concluídas (ordem de criação)
 */
export function sortTodayVisits<T extends SortableVisit>(visits: T[]): T[] {
  return [...visits].sort((a, b) => {
    const aDone = isCompletedStatus(a.status);
    const bDone = isCompletedStatus(b.status);

    const aRank = aDone ? 2 : a.is_priority ? 0 : 1;
    const bRank = bDone ? 2 : b.is_priority ? 0 : 1;

    if (aRank !== bRank) return aRank - bRank;

    if (aRank === 0) {
      const aTime = a.priority_set_at ? Date.parse(a.priority_set_at) : 0;
      const bTime = b.priority_set_at ? Date.parse(b.priority_set_at) : 0;
      if (aTime !== bTime) return aTime - bTime;
    }

    const aCreated = a.created_at ? Date.parse(a.created_at) : 0;
    const bCreated = b.created_at ? Date.parse(b.created_at) : 0;
    return aCreated - bCreated;
  });
}
