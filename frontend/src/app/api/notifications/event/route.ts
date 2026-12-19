import { NextResponse } from "next/server";
import { getAuthenticatedRequestContext } from "@/lib/apiAuth";
import {
  createAndDeliverNotifications,
  getCompanyOwnerIds,
  getSupabaseAdmin,
  NotificationInsertInput,
} from "@/lib/notificationsServer";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatScheduledDateBR(isoDate: string | null | undefined): string {
  if (!isoDate) return "data a confirmar";
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return "data a confirmar";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

/**
 * POST /api/notifications/event
 * Dispara notificações (In-App + Realtime + Web Push) para eventos do sistema:
 * - "novo_chamado": notifica o funcionário atribuído (e donos, se aberto por outro usuário)
 * - "visita_concluida": notifica os donos da empresa (e o funcionário da carteira, se concluída por outro)
 */
export async function POST(req: Request) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error || !ctx.supabase || !ctx.user || !ctx.companyId) {
      return NextResponse.json(
        { error: ctx.error || "Não autorizado." },
        { status: ctx.status || 401 }
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      console.warn(
        "[POST /api/notifications/event] SUPABASE_SERVICE_ROLE_KEY ausente; disparo ignorado."
      );
      return NextResponse.json(
        {
          success: false,
          skipped: "service_role_not_configured",
          message:
            "Configure SUPABASE_SERVICE_ROLE_KEY no ambiente do servidor para entregar notificações.",
        },
        { status: 200 }
      );
    }

    const body = await req.json().catch(() => null);
    const event = typeof body?.event === "string" ? body.event.trim() : "";

    const { user, companyId } = ctx;

    // Busca nome do autor para compor a mensagem
    const { data: actorProfile } = await admin
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .single();
    const actorName = actorProfile?.full_name?.trim() || "Um membro da equipe";

    if (event === "novo_chamado") {
      const serviceRequestId = String(body?.serviceRequestId || "").trim();
      if (!UUID_REGEX.test(serviceRequestId)) {
        return NextResponse.json(
          { error: "serviceRequestId inválido." },
          { status: 400 }
        );
      }

      const { data: sr, error: srError } = await admin
        .from("service_requests")
        .select(
          "id, company_id, customer_id, piscineiro_id, scheduled_date, description, status, customers(name), service_types(name)"
        )
        .eq("id", serviceRequestId)
        .eq("company_id", companyId)
        .single();

      if (srError || !sr) {
        return NextResponse.json(
          { error: "Chamado não encontrado para esta empresa." },
          { status: 404 }
        );
      }

      const customerRel = sr.customers as
        | { name?: string }
        | Array<{ name?: string }>
        | null;
      const customerName =
        (Array.isArray(customerRel) ? customerRel[0]?.name : customerRel?.name) ||
        "Cliente";

      const serviceRel = sr.service_types as
        | { name?: string }
        | Array<{ name?: string }>
        | null;
      const serviceName =
        (Array.isArray(serviceRel) ? serviceRel[0]?.name : serviceRel?.name) ||
        "Serviço";

      const dateLabel = formatScheduledDateBR(sr.scheduled_date);
      const ownerIds = await getCompanyOwnerIds(admin, companyId);

      // Verifica se o piscineiro atribuído está ativo na mesma empresa
      let validAssigneeId: string | null = null;
      if (sr.piscineiro_id) {
        const { data: assignee } = await admin
          .from("profiles")
          .select("id, ativo")
          .eq("id", sr.piscineiro_id)
          .eq("company_id", companyId)
          .single();

        if (assignee && assignee.ativo !== false) {
          validAssigneeId = String(assignee.id);
        }
      }

      const items: NotificationInsertInput[] = [];
      const notified = new Set<string>();

      // 1. Notifica o funcionário atribuído (se não for o próprio autor)
      if (validAssigneeId && validAssigneeId !== user.id) {
        notified.add(validAssigneeId);
        items.push({
          company_id: companyId,
          recipient_id: validAssigneeId,
          actor_id: user.id,
          type: "novo_chamado",
          title: "Novo chamado atribuído",
          body: `${customerName} • ${serviceName} (${dateLabel})`,
          url: `/chamados/${sr.id}`,
          metadata: {
            service_request_id: sr.id,
            customer_id: sr.customer_id,
            customer_name: customerName,
          },
          dedupe_key: `novo_chamado:${sr.id}:${validAssigneeId}`,
        });
      }

      // 2. Notifica os donos da empresa (exceto o próprio autor e quem já foi notificado)
      for (const ownerId of ownerIds) {
        if (ownerId === user.id || notified.has(ownerId)) continue;
        notified.add(ownerId);
        items.push({
          company_id: companyId,
          recipient_id: ownerId,
          actor_id: user.id,
          type: "novo_chamado",
          title: "Novo chamado aberto",
          body: `${actorName} abriu chamado para ${customerName} (${serviceName} • ${dateLabel})`,
          url: `/chamados/${sr.id}`,
          metadata: {
            service_request_id: sr.id,
            customer_id: sr.customer_id,
            customer_name: customerName,
          },
          dedupe_key: `novo_chamado:${sr.id}:${ownerId}`,
        });
      }

      const result = await createAndDeliverNotifications(admin, items);
      return NextResponse.json({ success: true, ...result });
    }

    if (event === "visita_concluida") {
      const customerId = String(body?.customerId || "").trim();
      const visitId =
        typeof body?.visitId === "string" && UUID_REGEX.test(body.visitId.trim())
          ? body.visitId.trim()
          : null;

      if (!UUID_REGEX.test(customerId)) {
        return NextResponse.json(
          { error: "customerId inválido." },
          { status: 400 }
        );
      }

      const { data: customer, error: custError } = await admin
        .from("customers")
        .select("id, name, funcionario_id")
        .eq("id", customerId)
        .eq("company_id", companyId)
        .single();

      if (custError || !customer) {
        return NextResponse.json(
          { error: "Cliente não encontrado para esta empresa." },
          { status: 404 }
        );
      }

      const phAntes =
        body?.phAntes !== undefined && body?.phAntes !== null && String(body.phAntes).trim() !== ""
          ? String(body.phAntes).trim()
          : null;
      const phDepois =
        body?.phDepois !== undefined && body?.phDepois !== null && String(body.phDepois).trim() !== ""
          ? String(body.phDepois).trim()
          : null;

      const phPart =
        phAntes && phDepois
          ? ` (pH ${phAntes} → ${phDepois})`
          : phDepois
          ? ` (pH final ${phDepois})`
          : "";

      const ownerIds = await getCompanyOwnerIds(admin, companyId);
      const recipients = new Set<string>();

      for (const ownerId of ownerIds) {
        if (ownerId !== user.id) recipients.add(ownerId);
      }

      // Se outro usuário (ex.: Dono) concluiu a piscina de um funcionário, avisa o funcionário também
      if (customer.funcionario_id && customer.funcionario_id !== user.id) {
        const { data: funcProfile } = await admin
          .from("profiles")
          .select("id, ativo")
          .eq("id", customer.funcionario_id)
          .eq("company_id", companyId)
          .single();

        if (funcProfile && funcProfile.ativo !== false) {
          recipients.add(String(funcProfile.id));
        }
      }

      const items: NotificationInsertInput[] = Array.from(recipients).map(
        (recipientId) => ({
          company_id: companyId,
          recipient_id: recipientId,
          actor_id: user.id,
          type: "visita_concluida",
          title: "Visita concluída",
          body: `${actorName} finalizou a piscina de ${customer.name}${phPart}.`,
          url: `/clientes/${customer.id}`,
          metadata: {
            customer_id: customer.id,
            customer_name: customer.name,
            visit_id: visitId,
            actor_name: actorName,
          },
          dedupe_key: visitId
            ? `visita_concluida:${visitId}:${recipientId}`
            : null,
        })
      );

      const result = await createAndDeliverNotifications(admin, items);
      return NextResponse.json({ success: true, ...result });
    }

    return NextResponse.json(
      { error: "Tipo de evento não suportado." },
      { status: 400 }
    );
  } catch (err) {
    console.error("[POST /api/notifications/event] Erro inesperado:", err);
    return NextResponse.json(
      { error: "Erro interno ao processar notificação do evento." },
      { status: 500 }
    );
  }
}
