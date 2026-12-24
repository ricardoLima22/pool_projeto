import { NextResponse } from "next/server";
import { getAuthenticatedRequestContext } from "@/lib/apiAuth";
import {
  createAndDeliverNotifications,
  getSupabaseAdmin,
} from "@/lib/notificationsServer";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RouteContext = {
  params: Promise<{ id: string }>;
};

/**
 * PATCH /api/cleaning-schedules/[id]/priority
 * Permite que Dono/Admin marque ou desmarque uma visita agendada como prioridade,
 * opcionalmente adicionando um motivo/horário (ex.: "Ir antes das 10h").
 * Ao marcar (ou atualizar) prioridade, dispara notificação In-App + Realtime + Web Push
 * para o funcionário atribuído ao cliente/visita.
 */
export async function PATCH(req: Request, context: RouteContext) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error || !ctx.supabase || !ctx.user || !ctx.companyId) {
      return NextResponse.json(
        { error: ctx.error || "Não autorizado." },
        { status: ctx.status || 401 }
      );
    }

    if (!ctx.isDono) {
      return NextResponse.json(
        { error: "Apenas administradores podem definir prioridade de visitas." },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const scheduleId = String(id || "").trim();
    if (!UUID_REGEX.test(scheduleId)) {
      return NextResponse.json(
        { error: "ID do agendamento inválido." },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body.isPriority !== "boolean") {
      return NextResponse.json(
        { error: "Informe isPriority (true ou false)." },
        { status: 400 }
      );
    }

    const isPriority = body.isPriority;
    const rawNote =
      typeof body.priorityNote === "string" ? body.priorityNote.trim() : "";
    if (rawNote.length > 200) {
      return NextResponse.json(
        { error: "O motivo da prioridade deve ter no máximo 200 caracteres." },
        { status: 400 }
      );
    }
    const cleanNote = isPriority && rawNote.length > 0 ? rawNote : null;

    const { supabase, user, companyId } = ctx;

    // Carrega o agendamento respeitando RLS da empresa
    const { data: schedule, error: schedError } = await supabase
      .from("cleaning_schedules")
      .select(
        "id, company_id, customer_id, funcionario_id, data_agendada, status, is_priority, priority_note, priority_set_at, customers(id, name, address, funcionario_id, company_id)"
      )
      .eq("id", scheduleId)
      .single();

    if (schedError || !schedule) {
      return NextResponse.json(
        { error: "Agendamento de visita não encontrado." },
        { status: 404 }
      );
    }

    const customerRel = schedule.customers as
      | {
          id?: string;
          name?: string;
          address?: string;
          funcionario_id?: string | null;
          company_id?: string | null;
        }
      | Array<{
          id?: string;
          name?: string;
          address?: string;
          funcionario_id?: string | null;
          company_id?: string | null;
        }>
      | null;
    const customer = Array.isArray(customerRel) ? customerRel[0] : customerRel;

    const effectiveCompanyId = schedule.company_id || customer?.company_id;
    if (effectiveCompanyId !== companyId) {
      return NextResponse.json(
        { error: "Agendamento não pertence à sua empresa." },
        { status: 403 }
      );
    }

    const normalizedStatus = String(schedule.status || "").toLowerCase();
    const isCompleted =
      normalizedStatus === "concluido" || normalizedStatus === "concluído";

    if (isPriority && isCompleted) {
      return NextResponse.json(
        { error: "Esta visita já foi concluída e não pode ser marcada como prioridade." },
        { status: 409 }
      );
    }

    const wasAlreadyPriority = Boolean(schedule.is_priority);
    const nowIso = new Date().toISOString();

    const updatePayload = isPriority
      ? {
          is_priority: true,
          priority_note: cleanNote,
          priority_set_at:
            wasAlreadyPriority && schedule.priority_set_at
              ? schedule.priority_set_at
              : nowIso,
          priority_set_by: user.id,
        }
      : {
          is_priority: false,
          priority_note: null,
          priority_set_at: null,
          priority_set_by: null,
        };

    const { data: updated, error: updateError } = await supabase
      .from("cleaning_schedules")
      .update(updatePayload)
      .eq("id", scheduleId)
      .select(
        "id, is_priority, priority_note, priority_set_at, priority_set_by"
      )
      .single();

    if (updateError || !updated) {
      console.error(
        "[PATCH /api/cleaning-schedules/[id]/priority] Erro ao atualizar:",
        updateError
      );
      return NextResponse.json(
        { error: "Não foi possível atualizar a prioridade da visita." },
        { status: 500 }
      );
    }

    let notified = false;
    let notifiedReason: string | null = null;
    let employeeName: string | null = null;

    if (isPriority) {
      const assignedEmployeeId =
        (customer?.funcionario_id ? String(customer.funcionario_id) : null) ||
        (schedule.funcionario_id ? String(schedule.funcionario_id) : null);

      const admin = getSupabaseAdmin();

      if (!admin) {
        notifiedReason = "service_role_not_configured";
      } else if (!assignedEmployeeId) {
        notifiedReason = "no_employee";
      } else if (assignedEmployeeId === user.id) {
        notifiedReason = "self_assigned";
      } else {
        const [employeeRes, actorRes] = await Promise.all([
          admin
            .from("profiles")
            .select("id, full_name, ativo")
            .eq("id", assignedEmployeeId)
            .eq("company_id", companyId)
            .single(),
          admin
            .from("profiles")
            .select("full_name")
            .eq("id", user.id)
            .single(),
        ]);

        const employee = employeeRes.data;
        if (!employee || employee.ativo === false) {
          notifiedReason = "inactive_employee";
        } else {
          employeeName = employee.full_name?.trim() || "o funcionário";
          const actorFullName =
            actorRes.data?.full_name?.trim() || "A administração";
          const actorFirstName = actorFullName.split(" ")[0] || actorFullName;
          const customerName = customer?.name?.trim() || "Cliente";

          const title = wasAlreadyPriority
            ? `Prioridade atualizada: ${customerName}`
            : `Prioridade hoje: ${customerName}`;

          const bodyText = cleanNote
            ? `${actorFirstName} marcou ${customerName} como prioridade: ${cleanNote}`
            : `${actorFirstName} marcou a piscina de ${customerName} como prioridade na rota de hoje.`;

          const delivery = await createAndDeliverNotifications(admin, [
            {
              company_id: companyId,
              recipient_id: String(employee.id),
              actor_id: user.id,
              type: "visita_prioritaria",
              title,
              body: bodyText,
              url: "/funcionario",
              metadata: {
                schedule_id: schedule.id,
                customer_id: schedule.customer_id,
                customer_name: customerName,
                priority_note: cleanNote,
                data_agendada: schedule.data_agendada,
                actor_name: actorFullName,
              },
              dedupe_key: null,
            },
          ]);

          notified = delivery.createdCount > 0;
          if (!notified) {
            notifiedReason = "delivery_failed";
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      schedule: updated,
      notified,
      notifiedReason,
      employeeName,
    });
  } catch (err) {
    console.error(
      "[PATCH /api/cleaning-schedules/[id]/priority] Erro inesperado:",
      err
    );
    return NextResponse.json(
      { error: "Erro interno ao atualizar prioridade da visita." },
      { status: 500 }
    );
  }
}
