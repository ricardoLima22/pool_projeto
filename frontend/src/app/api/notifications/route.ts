import { NextResponse } from "next/server";
import { getAuthenticatedRequestContext } from "@/lib/apiAuth";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/notifications?limit=30
 * Lista as notificações mais recentes do usuário autenticado e retorna o total de não lidas.
 */
export async function GET(req: Request) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error || !ctx.supabase || !ctx.user || !ctx.companyId) {
      return NextResponse.json(
        { error: ctx.error || "Não autorizado." },
        { status: ctx.status || 401 }
      );
    }

    const { supabase, user, companyId } = ctx;
    const { searchParams } = new URL(req.url);
    const rawLimit = Number(searchParams.get("limit") || "30");
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(Math.trunc(rawLimit), 1), 50)
      : 30;

    const [listRes, unreadRes] = await Promise.all([
      supabase
        .from("notifications")
        .select(
          "id, company_id, recipient_id, actor_id, type, title, body, url, metadata, read_at, created_at"
        )
        .eq("company_id", companyId)
        .eq("recipient_id", user.id)
        .order("created_at", { ascending: false })
        .limit(limit),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("recipient_id", user.id)
        .is("read_at", null),
    ]);

    if (listRes.error) {
      return NextResponse.json(
        { error: listRes.error.message },
        { status: 400 }
      );
    }

    return NextResponse.json({
      notifications: listRes.data ?? [],
      unreadCount: unreadRes.count ?? 0,
    });
  } catch (err) {
    console.error("[GET /api/notifications] Erro inesperado:", err);
    return NextResponse.json(
      { error: "Erro interno ao carregar notificações." },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/notifications
 * Marca uma notificação específica como lida (`{ notificationId }`) ou todas (`{ markAll: true }`).
 */
export async function PATCH(req: Request) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error || !ctx.supabase || !ctx.user || !ctx.companyId) {
      return NextResponse.json(
        { error: ctx.error || "Não autorizado." },
        { status: ctx.status || 401 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Payload inválido." }, { status: 400 });
    }

    const { supabase, user, companyId } = ctx;
    const nowIso = new Date().toISOString();

    if (body.markAll === true) {
      const { error } = await supabase
        .from("notifications")
        .update({ read_at: nowIso })
        .eq("company_id", companyId)
        .eq("recipient_id", user.id)
        .is("read_at", null);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      return NextResponse.json({ success: true, read_at: nowIso });
    }

    const notificationId = String(body.notificationId || "").trim();
    if (!UUID_REGEX.test(notificationId)) {
      return NextResponse.json(
        { error: "ID da notificação inválido." },
        { status: 400 }
      );
    }

    const { error } = await supabase
      .from("notifications")
      .update({ read_at: nowIso })
      .eq("id", notificationId)
      .eq("company_id", companyId)
      .eq("recipient_id", user.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, id: notificationId, read_at: nowIso });
  } catch (err) {
    console.error("[PATCH /api/notifications] Erro inesperado:", err);
    return NextResponse.json(
      { error: "Erro interno ao atualizar notificação." },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/notifications?id=<uuid> ou ?clearRead=true
 */
export async function DELETE(req: Request) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error || !ctx.supabase || !ctx.user || !ctx.companyId) {
      return NextResponse.json(
        { error: ctx.error || "Não autorizado." },
        { status: ctx.status || 401 }
      );
    }

    const { supabase, user, companyId } = ctx;
    const { searchParams } = new URL(req.url);
    const clearRead = searchParams.get("clearRead") === "true";
    const id = searchParams.get("id")?.trim() || "";

    if (clearRead) {
      const { error } = await supabase
        .from("notifications")
        .delete()
        .eq("company_id", companyId)
        .eq("recipient_id", user.id)
        .not("read_at", "is", null);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ success: true });
    }

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Informe um ID válido ou clearRead=true." },
        { status: 400 }
      );
    }

    const { error } = await supabase
      .from("notifications")
      .delete()
      .eq("id", id)
      .eq("company_id", companyId)
      .eq("recipient_id", user.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, id });
  } catch (err) {
    console.error("[DELETE /api/notifications] Erro inesperado:", err);
    return NextResponse.json(
      { error: "Erro interno ao excluir notificação." },
      { status: 500 }
    );
  }
}
