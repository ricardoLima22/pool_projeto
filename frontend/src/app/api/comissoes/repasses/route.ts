import { NextResponse } from "next/server";
import { getAuthenticatedRequestContext } from "@/lib/apiAuth";
import { getBrazilTodayString } from "@/services/payments";
import {
  addMonthsYM,
  BillingChargeType,
  calculateCommissionSplit,
  calculatePayoutDate,
  classifyCommissionState,
  CommissionLifecycleState,
  fromCents,
  getEffectiveDueDateIso,
  getNextPayoutDateStr,
  isEmployeeRoleName,
  isMonthlyApplicableForPeriod,
  isValidIsoDateStr,
  PayoutRecordStatus,
  resolveCustomerCommissionPercent,
  stepPayoutDate,
  toCents,
} from "@/lib/billingEngine";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ProfileJoin =
  | {
      full_name?: string | null;
      roles?: { name?: string } | Array<{ name?: string }> | null;
    }
  | Array<{
      full_name?: string | null;
      roles?: { name?: string } | Array<{ name?: string }> | null;
    }>
  | null;

function extractProfileInfo(join: ProfileJoin): {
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

export type CommissionPayoutItemDTO = {
  itemKey: string;
  paymentId: string | null;
  customerId: string;
  customerName: string;
  funcionarioId: string;
  funcionarioName: string;
  tipoCobranca: BillingChargeType;
  periodoReferencia: string;
  periodoInicio: string | null;
  periodoFim: string | null;
  diasProporcionais: number | null;
  dataVencimento: string | null;
  dataPagamento: string | null;
  valorCobranca: number;
  comissaoPercentual: number;
  comissaoValor: number;
  valorEmpresa: number;
  dataRepassePrevista: string;
  paymentStatus: "pendente" | "confirmado";
  statusRepasse: PayoutRecordStatus;
  repassadoEm: string | null;
  repassadoPorNome: string | null;
  commissionState: CommissionLifecycleState;
};

/**
 * GET /api/comissoes/repasses?repasse=YYYY-MM-05
 * Organiza comissões por data prevista de repasse (dia 05) e por profissional,
 * separando claramente: prevista, elegível, já repassada e próximo período.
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
            "Acesso negado: apenas Dono/Admin pode gerenciar repasses de comissões.",
        },
        { status: 403 }
      );
    }

    const { supabase, companyId } = ctx;
    const todayStr = getBrazilTodayString();
    const defaultPayoutDate = getNextPayoutDateStr(todayStr);

    const { searchParams } = new URL(req.url);
    const rawRepasse = searchParams.get("repasse")?.trim() || defaultPayoutDate;
    const selectedPayoutDate = isValidIsoDateStr(rawRepasse)
      ? `${rawRepasse.slice(0, 7)}-05`
      : defaultPayoutDate;

    const nextPayoutDate = stepPayoutDate(selectedPayoutDate, 1);

    // Janela de competências relevantes para cobrir o repasse selecionado e o próximo período
    const [selY, selM] = selectedPayoutDate.split("-").map(Number);
    const minPeriodo = addMonthsYM(selY, selM, -3).periodo;
    const maxPeriodo = addMonthsYM(selY, selM, 1).periodo;

    const [customersRes, paymentsRes, profilesRes] = await Promise.all([
      supabase
        .from("customers")
        .select(
          "id, name, price, dia_pagamento, pool_size, comissao_percentual, data_inicio_servico, funcionario_id, profiles!customers_funcionario_id_fkey(full_name, roles(name))"
        )
        .eq("company_id", companyId)
        .order("name", { ascending: true }),
      supabase
        .from("customer_payments")
        .select(
          "id, customer_id, periodo_referencia, tipo_cobranca, data_vencimento, periodo_inicio, periodo_fim, dias_proporcionais, status, data_pagamento, valor_referencia, funcionario_id, comissao_percentual, comissao_valor, valor_empresa, data_repasse_prevista, status_repasse, repassado_em, repassado_por"
        )
        .eq("company_id", companyId)
        .in("status", ["pendente", "confirmado"])
        .gte("periodo_referencia", minPeriodo)
        .lte("periodo_referencia", maxPeriodo)
        .order("created_at", { ascending: true }),
      supabase
        .from("profiles")
        .select("id, full_name, roles(name)")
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

    const profileMap = new Map<string, { fullName: string; isEmployee: boolean }>();
    for (const p of profilesRes.data ?? []) {
      const roles = p.roles as
        | { name?: string }
        | Array<{ name?: string }>
        | null;
      const roleName = Array.isArray(roles) ? roles[0]?.name : roles?.name;
      profileMap.set(String(p.id), {
        fullName: String(p.full_name || "Profissional"),
        isEmployee: isEmployeeRoleName(roleName),
      });
    }

    const customerMap = new Map<
      string,
      {
        id: string;
        name: string;
        price: number;
        dia_pagamento: number | null;
        pool_size: string | null;
        comissao_percentual: number | null;
        data_inicio_servico: string | null;
        funcionario_id: string | null;
        funcionario_name: string | null;
        isEmployee: boolean;
      }
    >();

    for (const c of customersRes.data ?? []) {
      const profInfo = extractProfileInfo(c.profiles as unknown as ProfileJoin);
      const isEmp =
        Boolean(c.funcionario_id) && isEmployeeRoleName(profInfo.roleName);
      customerMap.set(String(c.id), {
        id: String(c.id),
        name: String(c.name || "Cliente"),
        price: c.price != null ? Number(c.price) : 0,
        dia_pagamento:
          c.dia_pagamento != null ? Number(c.dia_pagamento) : null,
        pool_size: c.pool_size ? String(c.pool_size) : null,
        comissao_percentual:
          c.comissao_percentual != null ? Number(c.comissao_percentual) : null,
        data_inicio_servico: c.data_inicio_servico
          ? String(c.data_inicio_servico)
          : null,
        funcionario_id: c.funcionario_id ? String(c.funcionario_id) : null,
        funcionario_name: profInfo.fullName,
        isEmployee: isEmp,
      });
    }

    // Mapeia clientes que possuem proporcional no período (para cálculo de repasse da mensalidade do mesmo mês)
    const proportionalPeriodKeys = new Set<string>();
    for (const p of paymentsRes.data ?? []) {
      if (p.tipo_cobranca === "proporcional") {
        proportionalPeriodKeys.add(
          `${String(p.customer_id)}:${String(p.periodo_referencia)}`
        );
      }
    }

    const recordedKeys = new Set<string>();
    const allItems: CommissionPayoutItemDTO[] = [];

    // 1. Lançamentos reais já persistidos em customer_payments (usando snapshot imutável quando disponível)
    for (const row of paymentsRes.data ?? []) {
      const customerId = String(row.customer_id);
      const cust = customerMap.get(customerId);
      const tipo: BillingChargeType =
        row.tipo_cobranca === "proporcional" ? "proporcional" : "mensalidade";
      const periodo = String(row.periodo_referencia);

      recordedKeys.add(`${customerId}:${periodo}:${tipo}`);

      const funcId = row.funcionario_id
        ? String(row.funcionario_id)
        : cust?.isEmployee && cust.funcionario_id
        ? cust.funcionario_id
        : null;

      if (!funcId) continue;

      const funcProfile = profileMap.get(funcId);
      const isEmp = funcProfile ? funcProfile.isEmployee : Boolean(cust?.isEmployee);
      if (!isEmp) continue;

      const amount =
        row.valor_referencia != null
          ? Number(row.valor_referencia)
          : cust?.price ?? 0;
      if (amount <= 0) continue;

      const pct =
        row.comissao_percentual != null
          ? Number(row.comissao_percentual)
          : resolveCustomerCommissionPercent({
              comissaoPercentual: cust?.comissao_percentual,
              poolSize: cust?.pool_size,
            });

      const split = calculateCommissionSplit({
        amount,
        commissionPercent: pct,
        isEmployee: true,
      });

      const comissaoValor =
        row.comissao_valor != null
          ? Number(row.comissao_valor)
          : split.commissionValue;
      const valorEmpresa =
        row.valor_empresa != null
          ? Number(row.valor_empresa)
          : split.companyValue;

      if (comissaoValor <= 0) continue;

      const derivedPayoutDate =
        row.data_repasse_prevista ||
        calculatePayoutDate({
          tipoCobranca: tipo,
          periodoReferencia: periodo,
          periodoFim: row.periodo_fim ? String(row.periodo_fim) : null,
          dueDate: row.data_vencimento ? String(row.data_vencimento) : null,
          dueDay: cust?.dia_pagamento ?? null,
          hasServiceStartDate: Boolean(cust?.data_inicio_servico),
          hasProportionalInSameMonth: proportionalPeriodKeys.has(
            `${customerId}:${periodo}`
          ),
        });

      if (!derivedPayoutDate) continue;

      // Mantém itens do repasse selecionado e de repasses futuros próximos (descarta repasses antigos já passados fora do filtro)
      if (derivedPayoutDate < selectedPayoutDate) continue;

      const payStatus =
        row.status === "confirmado" ? "confirmado" : "pendente";
      const repasseStatus: PayoutRecordStatus =
        row.status_repasse === "repassado"
          ? "repassado"
          : row.status_repasse === "nao_aplicavel"
          ? "nao_aplicavel"
          : "pendente";

      const state = classifyCommissionState({
        paymentStatus: payStatus,
        repasseStatus,
        payoutDate: derivedPayoutDate,
        referencePayoutDate: selectedPayoutDate,
        isEmployee: true,
      });

      allItems.push({
        itemKey: `payment:${row.id}`,
        paymentId: String(row.id),
        customerId,
        customerName: cust?.name || "Cliente",
        funcionarioId: funcId,
        funcionarioName: funcProfile?.fullName || cust?.funcionario_name || "Profissional",
        tipoCobranca: tipo,
        periodoReferencia: periodo,
        periodoInicio: row.periodo_inicio ? String(row.periodo_inicio) : null,
        periodoFim: row.periodo_fim ? String(row.periodo_fim) : null,
        diasProporcionais:
          row.dias_proporcionais != null ? Number(row.dias_proporcionais) : null,
        dataVencimento: row.data_vencimento ? String(row.data_vencimento) : null,
        dataPagamento: row.data_pagamento ? String(row.data_pagamento) : null,
        valorCobranca: amount,
        comissaoPercentual: pct,
        comissaoValor,
        valorEmpresa,
        dataRepassePrevista: derivedPayoutDate,
        paymentStatus: payStatus,
        statusRepasse: repasseStatus,
        repassadoEm: row.repassado_em ? String(row.repassado_em) : null,
        repassadoPorNome: row.repassado_por
          ? profileMap.get(String(row.repassado_por))?.fullName ?? null
          : null,
        commissionState: state,
      });
    }

    // 2. Mensalidades ainda em aberto (previstas) que caem no repasse selecionado ou no próximo período
    const targetPayoutDates = new Set([selectedPayoutDate, nextPayoutDate]);
    const candidatePeriods = Array.from(
      new Set([
        addMonthsYM(selY, selM, -2).periodo,
        addMonthsYM(selY, selM, -1).periodo,
        addMonthsYM(selY, selM, 0).periodo,
      ])
    );

    for (const cust of customerMap.values()) {
      if (!cust.isEmployee || !cust.funcionario_id || cust.price <= 0) continue;

      const pct = resolveCustomerCommissionPercent({
        comissaoPercentual: cust.comissao_percentual,
        poolSize: cust.pool_size,
      });
      if (pct <= 0) continue;

      for (const periodo of candidatePeriods) {
        const key = `${cust.id}:${periodo}:mensalidade`;
        if (recordedKeys.has(key)) continue;

        if (
          !isMonthlyApplicableForPeriod({
            periodo,
            dataInicioServico: cust.data_inicio_servico,
            diaPagamento: cust.dia_pagamento,
          })
        ) {
          continue;
        }

        const [py, pm] = periodo.split("-").map(Number);
        const dueDate =
          cust.dia_pagamento != null
            ? getEffectiveDueDateIso(py, pm, cust.dia_pagamento).dueDate
            : null;

        const payoutDate = calculatePayoutDate({
          tipoCobranca: "mensalidade",
          periodoReferencia: periodo,
          dueDate,
          dueDay: cust.dia_pagamento,
          hasServiceStartDate: Boolean(cust.data_inicio_servico),
          hasProportionalInSameMonth: proportionalPeriodKeys.has(
            `${cust.id}:${periodo}`
          ),
        });

        if (!payoutDate || !targetPayoutDates.has(payoutDate)) continue;

        const split = calculateCommissionSplit({
          amount: cust.price,
          commissionPercent: pct,
          isEmployee: true,
        });
        if (split.commissionValue <= 0) continue;

        recordedKeys.add(key);

        const state = classifyCommissionState({
          paymentStatus: "pendente",
          repasseStatus: "pendente",
          payoutDate,
          referencePayoutDate: selectedPayoutDate,
          isEmployee: true,
        });

        allItems.push({
          itemKey: `forecast:${cust.id}:${periodo}:mensalidade`,
          paymentId: null,
          customerId: cust.id,
          customerName: cust.name,
          funcionarioId: cust.funcionario_id,
          funcionarioName: cust.funcionario_name || "Profissional",
          tipoCobranca: "mensalidade",
          periodoReferencia: periodo,
          periodoInicio: null,
          periodoFim: null,
          diasProporcionais: null,
          dataVencimento: dueDate,
          dataPagamento: null,
          valorCobranca: split.amount,
          comissaoPercentual: split.commissionPercent,
          comissaoValor: split.commissionValue,
          valorEmpresa: split.companyValue,
          dataRepassePrevista: payoutDate,
          paymentStatus: "pendente",
          statusRepasse: "pendente",
          repassadoEm: null,
          repassadoPorNome: null,
          commissionState: state,
        });
      }
    }

    // Ordena itens: proporcional antes de mensalidade, depois cliente A-Z
    allItems.sort((a, b) => {
      if (a.dataRepassePrevista !== b.dataRepassePrevista) {
        return a.dataRepassePrevista.localeCompare(b.dataRepassePrevista);
      }
      if (a.funcionarioName !== b.funcionarioName) {
        return a.funcionarioName.localeCompare(b.funcionarioName, "pt-BR");
      }
      if (a.tipoCobranca !== b.tipoCobranca) {
        return a.tipoCobranca === "proporcional" ? -1 : 1;
      }
      return a.customerName.localeCompare(b.customerName, "pt-BR");
    });

    const selectedItems = allItems.filter(
      (i) => i.dataRepassePrevista === selectedPayoutDate
    );
    const futureItems = allItems.filter(
      (i) => i.dataRepassePrevista > selectedPayoutDate
    );

    const sumCents = (arr: CommissionPayoutItemDTO[]) =>
      fromCents(arr.reduce((acc, item) => acc + toCents(item.comissaoValor), 0));

    const summary = {
      elegivel: sumCents(
        selectedItems.filter((i) => i.commissionState === "elegivel")
      ),
      prevista: sumCents(
        selectedItems.filter((i) => i.commissionState === "prevista")
      ),
      repassada: sumCents(
        selectedItems.filter((i) => i.commissionState === "repassada")
      ),
      proximoPeriodo: sumCents(futureItems),
      totalSelecionado: sumCents(selectedItems),
    };

    return NextResponse.json({
      today: todayStr,
      defaultPayoutDate,
      selectedPayoutDate,
      nextPayoutDate,
      summary,
      selectedItems,
      futureItems,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro interno no servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * PATCH /api/comissoes/repasses
 * Confirma manualmente o repasse de uma ou mais comissões elegíveis
 * (somente cobranças com pagamento do cliente já confirmado).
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
            "Acesso negado: apenas Dono/Admin pode confirmar repasses de comissões.",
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

    const rawIds: unknown[] = Array.isArray(body.payment_ids)
      ? body.payment_ids
      : body.payment_id
      ? [body.payment_id]
      : [];

    const paymentIds = Array.from(
      new Set(
        rawIds
          .map((id) => String(id || "").trim())
          .filter((id) => UUID_REGEX.test(id))
      )
    );

    if (paymentIds.length === 0) {
      return NextResponse.json(
        { error: "Informe ao menos um lançamento válido para confirmar o repasse." },
        { status: 400 }
      );
    }

    const observacao =
      body.observacao != null
        ? String(body.observacao).trim().slice(0, 300) || null
        : null;

    // Verifica que TODOS os lançamentos pertencem à empresa, estão confirmados (pagos) e ainda pendentes de repasse
    const { data: rows, error: fetchErr } = await supabase
      .from("customer_payments")
      .select("id, status, status_repasse, funcionario_id")
      .eq("company_id", companyId)
      .in("id", paymentIds);

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 400 });
    }

    const foundMap = new Map((rows ?? []).map((r) => [String(r.id), r]));
    const eligibleIds: string[] = [];

    for (const id of paymentIds) {
      const row = foundMap.get(id);
      if (!row) {
        return NextResponse.json(
          { error: "Um ou mais lançamentos não foram encontrados para esta empresa." },
          { status: 404 }
        );
      }
      if (row.status !== "confirmado") {
        return NextResponse.json(
          {
            error:
              "Não é possível repassar comissão de uma cobrança cujo pagamento ainda não foi confirmado.",
          },
          { status: 409 }
        );
      }
      if (row.status_repasse === "repassado") {
        continue; // já repassado anteriormente, preserva intacto
      }
      if (row.status_repasse === "nao_aplicavel" || !row.funcionario_id) {
        continue;
      }
      eligibleIds.push(id);
    }

    if (eligibleIds.length === 0) {
      return NextResponse.json(
        { error: "Nenhuma comissão elegível pendente para confirmar repasse." },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error: updateErr } = await supabase
      .from("customer_payments")
      .update({
        status_repasse: "repassado",
        repassado_em: nowIso,
        repassado_por: user.id,
        repasse_observacao: observacao,
      })
      .eq("company_id", companyId)
      .eq("status", "confirmado")
      .eq("status_repasse", "pendente")
      .in("id", eligibleIds)
      .select("id, status_repasse, repassado_em");

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      updatedCount: updated?.length ?? 0,
      repassadoEm: nowIso,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro interno no servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
