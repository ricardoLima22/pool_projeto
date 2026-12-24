import { NextResponse } from "next/server";
import { getAuthenticatedRequestContext } from "@/lib/apiAuth";
import {
  getBrazilCurrentYearMonth,
  getBrazilTodayString,
  ISO_DATE_REGEX,
  PERIODO_REGEX,
} from "@/services/payments";
import {
  BillingChargeType,
  calculateCommissionSplit,
  calculatePayoutDate,
  calculateProportionalCharge,
  getEffectiveDueDateIso,
  isEmployeeRoleName,
  resolveCustomerCommissionPercent,
  roundMoney,
} from "@/lib/billingEngine";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PAYMENT_SELECT_COLUMNS =
  "id, company_id, customer_id, periodo_referencia, tipo_cobranca, data_vencimento, periodo_inicio, periodo_fim, dias_proporcionais, status, data_pagamento, valor_referencia, observacao, funcionario_id, comissao_percentual, comissao_valor, valor_empresa, data_repasse_prevista, status_repasse, repassado_em, repassado_por, repasse_observacao, confirmado_por, cancelado_por, cancelado_em, motivo_cancelamento, created_at, updated_at";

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

type ProfileRoleJoin =
  | { full_name?: string | null; roles?: { name?: string } | Array<{ name?: string }> | null }
  | Array<{ full_name?: string | null; roles?: { name?: string } | Array<{ name?: string }> | null }>
  | null;

function extractProfileRoleName(join: ProfileRoleJoin): {
  fullName: string | null;
  roleName: string;
} {
  const prof = Array.isArray(join) ? join[0] : join;
  if (!prof) return { fullName: null, roleName: "" };
  const roles = prof.roles;
  const roleObj = Array.isArray(roles) ? roles[0] : roles;
  return {
    fullName: prof.full_name ? String(prof.full_name) : null,
    roleName: roleObj?.name ? String(roleObj.name) : "",
  };
}

function normalizePaymentRow(
  p: Record<string, unknown>,
  profileMap: Map<string, string>
) {
  return {
    ...p,
    status: String(p.status ?? "confirmado"),
    tipo_cobranca: (p.tipo_cobranca === "proporcional"
      ? "proporcional"
      : "mensalidade") as BillingChargeType,
    valor_referencia:
      p.valor_referencia != null ? Number(p.valor_referencia) : null,
    dias_proporcionais:
      p.dias_proporcionais != null ? Number(p.dias_proporcionais) : null,
    comissao_percentual:
      p.comissao_percentual != null ? Number(p.comissao_percentual) : null,
    comissao_valor: p.comissao_valor != null ? Number(p.comissao_valor) : null,
    valor_empresa: p.valor_empresa != null ? Number(p.valor_empresa) : null,
    funcionario_nome: p.funcionario_id
      ? profileMap.get(String(p.funcionario_id)) ?? null
      : null,
    confirmado_por_nome: p.confirmado_por
      ? profileMap.get(String(p.confirmado_por)) ?? null
      : null,
    cancelado_por_nome: p.cancelado_por
      ? profileMap.get(String(p.cancelado_por)) ?? null
      : null,
    repassado_por_nome: p.repassado_por
      ? profileMap.get(String(p.repassado_por)) ?? null
      : null,
  };
}

/**
 * GET /api/pagamentos?periodo=YYYY-MM
 * ou GET /api/pagamentos?customerId=<uuid>&tipo=proporcional
 *
 * Retorna os clientes da empresa e seus lançamentos (proporcional + mensalidade)
 * de forma independente, restrito a Dono/Admin e isolado por company_id.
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
    const customerIdParam = searchParams.get("customerId")?.trim() || "";
    const tipoParam = searchParams.get("tipo")?.trim() || "";

    // Consulta pontual da 1ª cobrança inicial/proporcional de um cliente específico (usado em /clientes/[id])
    if (customerIdParam) {
      if (!UUID_REGEX.test(customerIdParam)) {
        return NextResponse.json(
          { error: "Identificador do cliente inválido." },
          { status: 400 }
        );
      }

      let query = supabase
        .from("customer_payments")
        .select(PAYMENT_SELECT_COLUMNS)
        .eq("company_id", companyId)
        .eq("customer_id", customerIdParam)
        .order("created_at", { ascending: false });

      if (tipoParam === "proporcional" || tipoParam === "mensalidade") {
        query = query.eq("tipo_cobranca", tipoParam);
      }

      const [paymentsRes, profilesRes] = await Promise.all([
        query,
        supabase
          .from("profiles")
          .select("id, full_name")
          .eq("company_id", companyId),
      ]);

      if (paymentsRes.error) {
        return NextResponse.json(
          { error: paymentsRes.error.message },
          { status: 400 }
        );
      }

      const profileMap = new Map<string, string>();
      for (const p of profilesRes.data ?? []) {
        profileMap.set(String(p.id), String(p.full_name ?? ""));
      }

      const list = (paymentsRes.data ?? []).map((p) =>
        normalizePaymentRow(p as unknown as Record<string, unknown>, profileMap)
      );
      const activeProportional =
        list.find(
          (p) =>
            p.tipo_cobranca === "proporcional" &&
            (p.status === "pendente" || p.status === "confirmado")
        ) ?? null;

      return NextResponse.json({
        payments: list,
        activeProportional,
      });
    }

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
          .select(
            "id, name, whatsapp, price, dia_pagamento, address, pool_size, funcionario_id, data_inicio_servico, comissao_percentual, profiles!customers_funcionario_id_fkey(full_name, roles(name))"
          )
          .eq("company_id", companyId)
          .order("name", { ascending: true }),
        supabase
          .from("customer_payments")
          .select(PAYMENT_SELECT_COLUMNS)
          .eq("company_id", companyId)
          .eq("periodo_referencia", requestedPeriodo)
          .order("created_at", { ascending: false }),
        supabase
          .from("payment_whatsapp_logs")
          .select(
            "id, customer_id, periodo_referencia, payment_id, tipo_cobranca, telefone_destino, status_envio, erro_detalhe, created_at"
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

    const enrichedPayments = (paymentsRes.data ?? []).map((p) =>
      normalizePaymentRow(p as unknown as Record<string, unknown>, profileMap)
    );

    const customers = (customersRes.data ?? []).map((c) => {
      const profInfo = extractProfileRoleName(
        c.profiles as unknown as ProfileRoleJoin
      );
      return {
        id: String(c.id),
        name: String(c.name ?? ""),
        whatsapp: c.whatsapp ? String(c.whatsapp) : null,
        price: c.price != null ? Number(c.price) : null,
        dia_pagamento:
          c.dia_pagamento != null ? Number(c.dia_pagamento) : null,
        address: c.address ? String(c.address) : null,
        pool_size: c.pool_size ? String(c.pool_size) : null,
        funcionario_id: c.funcionario_id ? String(c.funcionario_id) : null,
        funcionario_nome: profInfo.fullName,
        funcionario_is_employee: isEmployeeRoleName(profInfo.roleName),
        data_inicio_servico: c.data_inicio_servico
          ? String(c.data_inicio_servico)
          : null,
        comissao_percentual:
          c.comissao_percentual != null ? Number(c.comissao_percentual) : null,
      };
    });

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
 *
 * Modos suportados:
 * 1) `action: "upsert_proportional"`:
 *    Cria ou atualiza a 1ª cobrança inicial/proporcional com status 'pendente' (nunca gera baixa automática).
 *    Aceita valor inicial calculado automaticamente ou editado manualmente (> 0).
 *
 * 2) Confirmação manual de pagamento (padrão):
 *    - Se `payment_id` for informado (ex.: cobrança proporcional pendente): confirma aquele lançamento individual.
 *    - Caso contrário: confirma a mensalidade integral do cliente na competência `periodo_referencia`,
 *      gravando snapshot imutável de comissão e data de repasse prevista (sem interferir no proporcional).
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
            "Acesso negado: apenas o Dono/Admin pode gerenciar ou confirmar pagamentos.",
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

    const action = typeof body.action === "string" ? body.action.trim() : "confirm";

    // ── MODO 1: Criar ou atualizar 1ª cobrança inicial/proporcional (pendente) ──
    if (action === "upsert_proportional") {
      const customerId = String(body.customer_id || "").trim();
      if (!UUID_REGEX.test(customerId)) {
        return NextResponse.json(
          { error: "Identificador do cliente inválido." },
          { status: 400 }
        );
      }

      const rawValor = body.valor_inicial;
      const valorInicial = roundMoney(rawValor);
      if (!Number.isFinite(valorInicial) || valorInicial <= 0) {
        return NextResponse.json(
          { error: "Informe um valor inicial maior que zero." },
          { status: 400 }
        );
      }

      const { data: customer, error: customerErr } = await supabase
        .from("customers")
        .select(
          "id, company_id, price, dia_pagamento, pool_size, funcionario_id, data_inicio_servico, comissao_percentual, profiles!customers_funcionario_id_fkey(full_name, roles(name))"
        )
        .eq("id", customerId)
        .eq("company_id", companyId)
        .single();

      if (customerErr || !customer) {
        return NextResponse.json(
          { error: "Cliente não encontrado para esta empresa." },
          { status: 404 }
        );
      }

      const startDateRaw =
        typeof body.data_inicio_servico === "string" &&
        body.data_inicio_servico.trim()
          ? body.data_inicio_servico.trim()
          : customer.data_inicio_servico
          ? String(customer.data_inicio_servico)
          : getBrazilTodayString();

      if (!isValidIsoDate(startDateRaw)) {
        return NextResponse.json(
          { error: "Data de início inválida. Use o formato YYYY-MM-DD." },
          { status: 400 }
        );
      }

      const dueDay =
        body.dia_pagamento != null && body.dia_pagamento !== ""
          ? Number(body.dia_pagamento)
          : customer.dia_pagamento != null
          ? Number(customer.dia_pagamento)
          : null;

      // Calcula período proporcional (18/12 a 29/12, 12 dias, etc.) quando houver vencimento válido
      const calc = calculateProportionalCharge({
        startDate: startDateRaw,
        dueDay,
        monthlyPrice: customer.price ?? valorInicial,
      });

      const periodoInicio = calc.periodoInicio || startDateRaw;
      const periodoFim = calc.periodoFim || startDateRaw;
      const diasProporcionais = calc.hasProportional ? calc.days : null;
      const periodoReferencia =
        calc.periodoReferencia || periodoInicio.slice(0, 7);
      const dataVencimento = calc.proportionalDueDate || periodoFim;

      // Verifica se já existe cobrança proporcional ativa para este cliente
      const { data: existingProp } = await supabase
        .from("customer_payments")
        .select("id, status, status_repasse")
        .eq("company_id", companyId)
        .eq("customer_id", customerId)
        .eq("tipo_cobranca", "proporcional")
        .in("status", ["pendente", "confirmado"])
        .maybeSingle();

      if (existingProp && existingProp.status === "confirmado") {
        return NextResponse.json(
          {
            error:
              "A primeira cobrança inicial deste cliente já foi paga e não pode ser alterada.",
          },
          { status: 409 }
        );
      }

      const profInfo = extractProfileRoleName(
        customer.profiles as unknown as ProfileRoleJoin
      );
      const isEmployee =
        Boolean(customer.funcionario_id) &&
        isEmployeeRoleName(profInfo.roleName);
      const commissionPct = resolveCustomerCommissionPercent({
        comissaoPercentual: customer.comissao_percentual,
        poolSize: customer.pool_size,
      });
      const split = calculateCommissionSplit({
        amount: valorInicial,
        commissionPercent: commissionPct,
        isEmployee,
      });
      const dataRepassePrevista = calculatePayoutDate({
        tipoCobranca: "proporcional",
        periodoReferencia,
        periodoFim,
      });
      const observacao =
        body.observacao != null
          ? String(body.observacao).trim().slice(0, 300) || null
          : null;

      const payloadData = {
        periodo_referencia: periodoReferencia,
        tipo_cobranca: "proporcional" as const,
        data_vencimento: dataVencimento,
        periodo_inicio: periodoInicio,
        periodo_fim: periodoFim,
        dias_proporcionais: diasProporcionais,
        valor_referencia: split.amount,
        observacao,
        funcionario_id: isEmployee ? customer.funcionario_id : null,
        comissao_percentual: split.commissionPercent,
        comissao_valor: split.commissionValue,
        valor_empresa: split.companyValue,
        data_repasse_prevista: isEmployee ? dataRepassePrevista : null,
        status_repasse: isEmployee ? "pendente" : "nao_aplicavel",
      };

      if (existingProp && existingProp.status === "pendente") {
        const { data: updated, error: updateErr } = await supabase
          .from("customer_payments")
          .update(payloadData)
          .eq("id", existingProp.id)
          .eq("company_id", companyId)
          .eq("status", "pendente")
          .select(PAYMENT_SELECT_COLUMNS)
          .single();

        if (updateErr || !updated) {
          return NextResponse.json(
            {
              error:
                updateErr?.message ||
                "Não foi possível atualizar o valor inicial.",
            },
            { status: 400 }
          );
        }

        return NextResponse.json({ payment: updated, updated: true }, { status: 200 });
      }

      const { data: inserted, error: insertErr } = await supabase
        .from("customer_payments")
        .insert({
          company_id: companyId,
          customer_id: customerId,
          status: "pendente",
          data_pagamento: null,
          ...payloadData,
        })
        .select(PAYMENT_SELECT_COLUMNS)
        .single();

      if (insertErr) {
        if (insertErr.code === "23505") {
          return NextResponse.json(
            {
              error:
                "Este cliente já possui uma primeira cobrança inicial ativa.",
            },
            { status: 409 }
          );
        }
        return NextResponse.json({ error: insertErr.message }, { status: 400 });
      }

      return NextResponse.json({ payment: inserted, created: true }, { status: 201 });
    }

    // ── MODO 2: Confirmação manual de pagamento (proporcional pendente OU mensalidade) ──
    const paymentId =
      typeof body.payment_id === "string" ? body.payment_id.trim() : "";
    const dataPagamento = String(
      body.data_pagamento || getBrazilTodayString()
    ).trim();
    const observacao =
      body.observacao != null
        ? String(body.observacao).trim().slice(0, 300)
        : null;

    if (!isValidIsoDate(dataPagamento)) {
      return NextResponse.json(
        { error: "Data do pagamento inválida. Use o formato YYYY-MM-DD." },
        { status: 400 }
      );
    }

    // 2A: Confirmar um lançamento pendente já existente (ex.: 1ª cobrança proporcional)
    if (paymentId) {
      if (!UUID_REGEX.test(paymentId)) {
        return NextResponse.json(
          { error: "Identificador do lançamento inválido." },
          { status: 400 }
        );
      }

      const { data: pendingRow, error: fetchErr } = await supabase
        .from("customer_payments")
        .select(PAYMENT_SELECT_COLUMNS)
        .eq("id", paymentId)
        .eq("company_id", companyId)
        .single();

      if (fetchErr || !pendingRow) {
        return NextResponse.json(
          { error: "Lançamento de cobrança não encontrado." },
          { status: 404 }
        );
      }

      if (pendingRow.status === "confirmado") {
        return NextResponse.json(
          { error: "Este pagamento já foi confirmado." },
          { status: 409 }
        );
      }

      if (pendingRow.status !== "pendente") {
        return NextResponse.json(
          { error: "Apenas cobranças pendentes podem ser confirmadas por este fluxo." },
          { status: 409 }
        );
      }

      const { data: confirmed, error: confirmErr } = await supabase
        .from("customer_payments")
        .update({
          status: "confirmado",
          data_pagamento: dataPagamento,
          observacao: observacao || pendingRow.observacao || null,
          confirmado_por: user.id,
        })
        .eq("id", paymentId)
        .eq("company_id", companyId)
        .eq("status", "pendente")
        .select(PAYMENT_SELECT_COLUMNS)
        .single();

      if (confirmErr || !confirmed) {
        return NextResponse.json(
          {
            error:
              confirmErr?.message || "Não foi possível confirmar o pagamento.",
          },
          { status: 400 }
        );
      }

      return NextResponse.json({ payment: confirmed }, { status: 200 });
    }

    // 2B: Confirmar mensalidade integral para (customer_id, periodo_referencia)
    const customerId = String(body.customer_id || "").trim();
    const periodoReferencia = String(body.periodo_referencia || "").trim();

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

    // Valida pertencimento estrito à empresa e carrega dados para snapshot de comissão
    const { data: customer, error: customerErr } = await supabase
      .from("customers")
      .select(
        "id, company_id, price, dia_pagamento, pool_size, funcionario_id, data_inicio_servico, comissao_percentual, profiles!customers_funcionario_id_fkey(full_name, roles(name))"
      )
      .eq("id", customerId)
      .eq("company_id", companyId)
      .single();

    if (customerErr || !customer) {
      return NextResponse.json(
        { error: "Cliente não encontrado para esta empresa." },
        { status: 404 }
      );
    }

    // Verifica se já existe mensalidade ativa no mesmo mês (não conflita com proporcional!)
    const [existingMonthlyRes, sameMonthPropRes] = await Promise.all([
      supabase
        .from("customer_payments")
        .select("id")
        .eq("company_id", companyId)
        .eq("customer_id", customerId)
        .eq("periodo_referencia", periodoReferencia)
        .eq("tipo_cobranca", "mensalidade")
        .in("status", ["pendente", "confirmado"])
        .maybeSingle(),
      supabase
        .from("customer_payments")
        .select("id")
        .eq("company_id", companyId)
        .eq("customer_id", customerId)
        .eq("periodo_referencia", periodoReferencia)
        .eq("tipo_cobranca", "proporcional")
        .in("status", ["pendente", "confirmado"])
        .maybeSingle(),
    ]);

    if (existingMonthlyRes.data) {
      return NextResponse.json(
        {
          error:
            "Este cliente já possui mensalidade confirmada neste período.",
        },
        { status: 409 }
      );
    }

    const [refY, refM] = periodoReferencia.split("-").map(Number);
    const dueDate =
      customer.dia_pagamento != null
        ? getEffectiveDueDateIso(refY, refM, Number(customer.dia_pagamento)).dueDate
        : null;

    const monthlyAmount =
      customer.price != null ? roundMoney(customer.price) : null;

    const profInfo = extractProfileRoleName(
      customer.profiles as unknown as ProfileRoleJoin
    );
    const isEmployee =
      Boolean(customer.funcionario_id) && isEmployeeRoleName(profInfo.roleName);
    const commissionPct = resolveCustomerCommissionPercent({
      comissaoPercentual: customer.comissao_percentual,
      poolSize: customer.pool_size,
    });
    const split = calculateCommissionSplit({
      amount: monthlyAmount ?? 0,
      commissionPercent: commissionPct,
      isEmployee,
    });

    const dataRepassePrevista = calculatePayoutDate({
      tipoCobranca: "mensalidade",
      periodoReferencia,
      dueDate,
      dueDay: customer.dia_pagamento != null ? Number(customer.dia_pagamento) : null,
      hasServiceStartDate: Boolean(customer.data_inicio_servico),
      hasProportionalInSameMonth: Boolean(sameMonthPropRes.data),
    });

    const { data: inserted, error: insertErr } = await supabase
      .from("customer_payments")
      .insert({
        company_id: companyId,
        customer_id: customerId,
        periodo_referencia: periodoReferencia,
        tipo_cobranca: "mensalidade",
        data_vencimento: dueDate,
        status: "confirmado",
        data_pagamento: dataPagamento,
        valor_referencia: monthlyAmount,
        observacao: observacao || null,
        confirmado_por: user.id,
        funcionario_id: isEmployee ? customer.funcionario_id : null,
        comissao_percentual: split.commissionPercent,
        comissao_valor: split.commissionValue,
        valor_empresa: split.companyValue,
        data_repasse_prevista: isEmployee ? dataRepassePrevista : null,
        status_repasse: isEmployee ? "pendente" : "nao_aplicavel",
      })
      .select(PAYMENT_SELECT_COLUMNS)
      .single();

    if (insertErr) {
      if (insertErr.code === "23505") {
        return NextResponse.json(
          {
            error:
              "Este cliente já possui mensalidade confirmada neste período.",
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
 * Realiza estorno/cancelamento lógico preservando o histórico no banco de dados.
 * - Bloqueia estorno se a comissão já foi marcada como repassada.
 * - Ao estornar uma cobrança proporcional confirmada (e `reabrir_pendente !== false`),
 *   preserva o registro estornado no histórico e reabre a cobrança proporcional como pendente.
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
    const reabrirPendente = body.reabrir_pendente !== false;

    if (!UUID_REGEX.test(paymentId)) {
      return NextResponse.json(
        { error: "Identificador do pagamento inválido." },
        { status: 400 }
      );
    }

    const { data: existing, error: fetchErr } = await supabase
      .from("customer_payments")
      .select(PAYMENT_SELECT_COLUMNS)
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
        { error: "Este lançamento já foi cancelado/estornado." },
        { status: 409 }
      );
    }

    if (existing.status_repasse === "repassado") {
      return NextResponse.json(
        {
          error:
            "A comissão deste pagamento já foi repassada ao profissional. Não é possível estornar um pagamento já repassado.",
        },
        { status: 409 }
      );
    }

    const wasConfirmedProportional =
      existing.tipo_cobranca === "proporcional" &&
      existing.status === "confirmado";

    const { data: updated, error: updateErr } = await supabase
      .from("customer_payments")
      .update({
        status: "cancelado",
        cancelado_por: user.id,
        cancelado_em: new Date().toISOString(),
        motivo_cancelamento:
          motivoCancelamento ||
          (existing.status === "pendente"
            ? "Cobrança inicial removida antes do pagamento"
            : "Estorno manual"),
      })
      .eq("id", paymentId)
      .eq("company_id", companyId)
      .in("status", ["pendente", "confirmado"])
      .select(PAYMENT_SELECT_COLUMNS)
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

    // Se estornou uma 1ª cobrança proporcional que estava confirmada, reabre como pendente para nova baixa futura
    let reopenedPending = null;
    if (wasConfirmedProportional && reabrirPendente) {
      const { data: reopened } = await supabase
        .from("customer_payments")
        .insert({
          company_id: existing.company_id,
          customer_id: existing.customer_id,
          periodo_referencia: existing.periodo_referencia,
          tipo_cobranca: "proporcional",
          data_vencimento: existing.data_vencimento,
          periodo_inicio: existing.periodo_inicio,
          periodo_fim: existing.periodo_fim,
          dias_proporcionais: existing.dias_proporcionais,
          status: "pendente",
          data_pagamento: null,
          valor_referencia: existing.valor_referencia,
          observacao: null,
          funcionario_id: existing.funcionario_id,
          comissao_percentual: existing.comissao_percentual,
          comissao_valor: existing.comissao_valor,
          valor_empresa: existing.valor_empresa,
          data_repasse_prevista: existing.data_repasse_prevista,
          status_repasse: existing.funcionario_id ? "pendente" : "nao_aplicavel",
        })
        .select(PAYMENT_SELECT_COLUMNS)
        .single();
      reopenedPending = reopened ?? null;
    }

    return NextResponse.json(
      { payment: updated, reopenedPending },
      { status: 200 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro interno no servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
