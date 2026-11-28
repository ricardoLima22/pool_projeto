import { NextResponse } from "next/server";
import { getAuthenticatedRequestContext } from "@/lib/apiAuth";
import {
  getBrazilCurrentYearMonth,
  getBrazilTodayString,
  ISO_DATE_REGEX,
  PERIODO_REGEX,
} from "@/services/payments";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidIsoDate(dateStr: string): boolean {
  if (!ISO_DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * GET /api/pagamentos?periodo=YYYY-MM
 * Retorna os clientes da empresa e seus registros de pagamento para o período mensal informado.
 * Restrito a Dono/Admin e isolado por company_id.
 */
export async function GET(req: Request) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    if (!ctx.isDono) {
      return NextResponse.json(
        {
          error:
            "Acesso negado: apenas o Dono/Admin pode acessar o Controle de Pagamentos.",
        },
        { status: 403 }
      );
    }

    const { supabase, companyId } = ctx;
    const { searchParams } = new URL(req.url);
    const requestedPeriodo =
      searchParams.get("periodo")?.trim() ||
      getBrazilCurrentYearMonth().periodo;

    if (!PERIODO_REGEX.test(requestedPeriodo)) {
      return NextResponse.json(
        { error: "Período de referência inválido. Use o formato YYYY-MM." },
        { status: 400 }
      );
    }

    const [customersRes, paymentsRes, logsRes, companyRes, profilesRes] =
      await Promise.all([
        supabase
          .from("customers")
          .select("id, name, whatsapp, price, dia_pagamento, address")
          .eq("company_id", companyId)
          .order("name", { ascending: true }),
        supabase
          .from("customer_payments")
          .select(
            "id, company_id, customer_id, periodo_referencia, status, data_pagamento, valor_referencia, observacao, confirmado_por, cancelado_por, cancelado_em, motivo_cancelamento, created_at, updated_at"
          )
          .eq("company_id", companyId)
          .eq("periodo_referencia", requestedPeriodo)
          .order("created_at", { ascending: false }),
        supabase
          .from("payment_whatsapp_logs")
          .select(
            "id, customer_id, periodo_referencia, telefone_destino, status_envio, erro_detalhe, created_at"
          )
          .eq("company_id", companyId)
          .eq("periodo_referencia", requestedPeriodo)
          .order("created_at", { ascending: false }),
        supabase
          .from("companies")
          .select("id, name, whatsapp_session")
          .eq("id", companyId)
          .single(),
        supabase
          .from("profiles")
          .select("id, full_name")
          .eq("company_id", companyId),
      ]);

    if (customersRes.error) {
      return NextResponse.json(
        { error: customersRes.error.message },
        { status: 400 }
      );
    }
    if (paymentsRes.error) {
      return NextResponse.json(
        { error: paymentsRes.error.message },
        { status: 400 }
      );
    }
    if (logsRes.error) {
      return NextResponse.json(
        { error: logsRes.error.message },
        { status: 400 }
      );
    }

    const profileMap = new Map<string, string>();
    for (const p of profilesRes.data ?? []) {
      profileMap.set(String(p.id), String(p.full_name ?? ""));
    }

    const enrichedPayments = (paymentsRes.data ?? []).map((p) => ({
      ...p,
      valor_referencia:
        p.valor_referencia != null ? Number(p.valor_referencia) : null,
      confirmado_por_nome: p.confirmado_por
        ? profileMap.get(String(p.confirmado_por)) ?? null
        : null,
      cancelado_por_nome: p.cancelado_por
        ? profileMap.get(String(p.cancelado_por)) ?? null
        : null,
    }));

    const customers = (customersRes.data ?? []).map((c) => ({
      id: String(c.id),
      name: String(c.name ?? ""),
      whatsapp: c.whatsapp ? String(c.whatsapp) : null,
      price: c.price != null ? Number(c.price) : null,
      dia_pagamento:
        c.dia_pagamento != null ? Number(c.dia_pagamento) : null,
      address: c.address ? String(c.address) : null,
    }));

    const whatsappSession = companyRes.data?.whatsapp_session?.trim() || null;

    return NextResponse.json({
      periodo: requestedPeriodo,
      today: getBrazilTodayString(),
      companyId,
      companyName: companyRes.data?.name || "",
      hasWhatsappSession: Boolean(whatsappSession),
      whatsappSession,
      customers,
      payments: enrichedPayments,
      whatsappLogs: logsRes.data ?? [],
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro interno no servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * POST /api/pagamentos
 * Registra a confirmação manual de pagamento de um cliente para um período mensal (YYYY-MM).
 * Impede confirmações duplicadas para o mesmo cliente e período.
 */
export async function POST(req: Request) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    if (!ctx.isDono) {
      return NextResponse.json(
        {
          error:
            "Acesso negado: apenas o Dono/Admin pode confirmar pagamentos.",
        },
        { status: 403 }
      );
    }

    const { supabase, companyId, user } = ctx;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Corpo da requisição inválido." },
        { status: 400 }
      );
    }

    const customerId = String(body.customer_id || "").trim();
    const periodoReferencia = String(body.periodo_referencia || "").trim();
    const dataPagamento = String(
      body.data_pagamento || getBrazilTodayString()
    ).trim();
    const observacao =
      body.observacao != null ? String(body.observacao).trim().slice(0, 300) : null;

    if (!UUID_REGEX.test(customerId)) {
      return NextResponse.json(
        { error: "Identificador do cliente inválido." },
        { status: 400 }
      );
    }

    if (!PERIODO_REGEX.test(periodoReferencia)) {
      return NextResponse.json(
        { error: "Período de referência inválido. Use o formato YYYY-MM." },
        { status: 400 }
      );
    }

    if (!isValidIsoDate(dataPagamento)) {
      return NextResponse.json(
        { error: "Data do pagamento inválida. Use o formato YYYY-MM-DD." },
        { status: 400 }
      );
    }

    // Valida pertencimento estrito à empresa (isolamento multiempresa)
    const { data: customer, error: customerErr } = await supabase
      .from("customers")
      .select("id, company_id, price")
      .eq("id", customerId)
      .eq("company_id", companyId)
      .single();

    if (customerErr || !customer) {
      return NextResponse.json(
        { error: "Cliente não encontrado para esta empresa." },
        { status: 404 }
      );
    }

    // Verifica confirmação ativa existente antes da inserção
    const { data: existing } = await supabase
      .from("customer_payments")
      .select("id")
      .eq("company_id", companyId)
      .eq("customer_id", customerId)
      .eq("periodo_referencia", periodoReferencia)
      .eq("status", "confirmado")
      .maybeSingle();

    if (existing) {
      return NextResponse.json(
        {
          error:
            "Este cliente já possui pagamento confirmado neste período.",
        },
        { status: 409 }
      );
    }

    const { data: inserted, error: insertErr } = await supabase
      .from("customer_payments")
      .insert({
        company_id: companyId,
        customer_id: customerId,
        periodo_referencia: periodoReferencia,
        status: "confirmado",
        data_pagamento: dataPagamento,
        valor_referencia:
          customer.price != null ? Number(Number(customer.price).toFixed(2)) : null,
        observacao: observacao || null,
        confirmado_por: user.id,
      })
      .select(
        "id, company_id, customer_id, periodo_referencia, status, data_pagamento, valor_referencia, observacao, confirmado_por, cancelado_por, cancelado_em, motivo_cancelamento, created_at, updated_at"
      )
      .single();

    if (insertErr) {
      if (insertErr.code === "23505") {
        return NextResponse.json(
          {
            error:
              "Este cliente já possui pagamento confirmado neste período.",
          },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: insertErr.message }, { status: 400 });
    }

    return NextResponse.json({ payment: inserted }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro interno no servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * PATCH /api/pagamentos
 * Realiza estorno/cancelamento lógico de uma confirmação feita por engano,
 * preservando o histórico no banco de dados (sem exclusão definitiva).
 */
export async function PATCH(req: Request) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    if (!ctx.isDono) {
      return NextResponse.json(
        {
          error:
            "Acesso negado: apenas o Dono/Admin pode estornar confirmações de pagamento.",
        },
        { status: 403 }
      );
    }

    const { supabase, companyId, user } = ctx;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Corpo da requisição inválido." },
        { status: 400 }
      );
    }

    const paymentId = String(body.payment_id || "").trim();
    const motivoCancelamento =
      body.motivo_cancelamento != null
        ? String(body.motivo_cancelamento).trim().slice(0, 300)
        : null;

    if (!UUID_REGEX.test(paymentId)) {
      return NextResponse.json(
        { error: "Identificador do pagamento inválido." },
        { status: 400 }
      );
    }

    const { data: existing, error: fetchErr } = await supabase
      .from("customer_payments")
      .select("id, status, company_id")
      .eq("id", paymentId)
      .eq("company_id", companyId)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json(
        { error: "Registro de pagamento não encontrado para esta empresa." },
        { status: 404 }
      );
    }

    if (existing.status === "cancelado") {
      return NextResponse.json(
        { error: "Esta confirmação de pagamento já foi estornada." },
        { status: 409 }
      );
    }

    const { data: updated, error: updateErr } = await supabase
      .from("customer_payments")
      .update({
        status: "cancelado",
        cancelado_por: user.id,
        cancelado_em: new Date().toISOString(),
        motivo_cancelamento: motivoCancelamento || "Estorno manual",
      })
      .eq("id", paymentId)
      .eq("company_id", companyId)
      .eq("status", "confirmado")
      .select(
        "id, company_id, customer_id, periodo_referencia, status, data_pagamento, valor_referencia, observacao, confirmado_por, cancelado_por, cancelado_em, motivo_cancelamento, created_at, updated_at"
      )
      .single();

    if (updateErr || !updated) {
      return NextResponse.json(
        {
          error:
            updateErr?.message ||
            "Não foi possível estornar a confirmação de pagamento.",
        },
        { status: 400 }
      );
    }

    return NextResponse.json({ payment: updated }, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro interno no servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
