import { NextResponse } from "next/server";
import { getAuthenticatedRequestContext } from "@/lib/apiAuth";
import { getSupabaseAdmin } from "@/lib/notificationsServer";

/**
 * POST /api/notifications/subscribe
 * Registra ou atualiza a inscrição Web Push do dispositivo atual para o usuário autenticado.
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

    const body = await req.json().catch(() => null);
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";
    const p256dh = typeof body?.keys?.p256dh === "string" ? body.keys.p256dh.trim() : "";
    const auth = typeof body?.keys?.auth === "string" ? body.keys.auth.trim() : "";
    const userAgent =
      typeof body?.userAgent === "string"
        ? body.userAgent.trim().slice(0, 500)
        : req.headers.get("user-agent")?.slice(0, 500) ?? null;

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json(
        { error: "Inscrição de push inválida (endpoint e chaves são obrigatórios)." },
        { status: 400 }
      );
    }

    try {
      const parsed = new URL(endpoint);
      if (parsed.protocol !== "https:") {
        return NextResponse.json(
          { error: "Endpoint de push deve usar HTTPS." },
          { status: 400 }
        );
      }
    } catch {
      return NextResponse.json(
        { error: "URL do endpoint de push inválida." },
        { status: 400 }
      );
    }

    const { supabase, user, companyId } = ctx;
    // Se outro usuário usou o mesmo navegador anteriormente, o service_role transfere o endpoint com segurança.
    const db = getSupabaseAdmin() ?? supabase;

    const { error } = await db.from("push_subscriptions").upsert(
      {
        company_id: companyId,
        user_id: user.id,
        endpoint,
        p256dh,
        auth,
        user_agent: userAgent,
        last_used_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" }
    );

    if (error) {
      console.error("[POST /api/notifications/subscribe] Erro ao salvar:", error);
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[POST /api/notifications/subscribe] Erro inesperado:", err);
    return NextResponse.json(
      { error: "Erro interno ao registrar dispositivo para notificações." },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/notifications/subscribe
 * Remove a inscrição Web Push do dispositivo atual (ao desativar ou fazer logout).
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

    const body = await req.json().catch(() => null);
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";

    if (!endpoint) {
      return NextResponse.json(
        { error: "Endpoint é obrigatório para remover a inscrição." },
        { status: 400 }
      );
    }

    const { supabase, user, companyId } = ctx;
    const { error } = await supabase
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", endpoint)
      .eq("user_id", user.id)
      .eq("company_id", companyId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[DELETE /api/notifications/subscribe] Erro inesperado:", err);
    return NextResponse.json(
      { error: "Erro interno ao remover inscrição." },
      { status: 500 }
    );
  }
}
