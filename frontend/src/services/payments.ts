import { supabase } from "@/lib/supabase";
import {
  BillingChargeType,
  calculateCommissionSplit,
  calculatePayoutDate,
  formatDateDayMonthBR,
  isMonthlyApplicableForPeriod,
  PayoutRecordStatus,
  resolveCustomerCommissionPercent,
} from "@/lib/billingEngine";

// ─── Constants ───────────────────────────────────────────────────────────────

export const APP_TIMEZONE = "America/Sao_Paulo";

export const MONTH_NAMES_PT = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
] as const;

export const PERIODO_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
export const ISO_DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

// ─── Types ───────────────────────────────────────────────────────────────────

export type PaymentStatus =
  | "pago"
  | "vence_hoje"
  | "atrasado"
  | "pendente"
  | "sem_vencimento";

export type PaymentStatusFilter = "todos" | PaymentStatus;

export type PaymentChargeTypeFilter = "todos" | BillingChargeType;

export type PaymentSortOrder = "vencimento_asc" | "vencimento_desc" | "nome_asc";

export type CustomerPaymentRecord = {
  id: string;
  company_id: string;
  customer_id: string;
  periodo_referencia: string;
  tipo_cobranca: BillingChargeType;
  data_vencimento: string | null;
  periodo_inicio: string | null;
  periodo_fim: string | null;
  dias_proporcionais: number | null;
  status: "pendente" | "confirmado" | "cancelado";
  data_pagamento: string | null; // YYYY-MM-DD (obrigatório quando confirmado)
  valor_referencia: number | null;
  observacao: string | null;
  funcionario_id: string | null;
  funcionario_nome?: string | null;
  comissao_percentual: number | null;
  comissao_valor: number | null;
  valor_empresa: number | null;
  data_repasse_prevista: string | null;
  status_repasse: PayoutRecordStatus;
  repassado_em: string | null;
  repassado_por: string | null;
  repassado_por_nome?: string | null;
  repasse_observacao: string | null;
  confirmado_por: string | null;
  confirmado_por_nome?: string | null;
  cancelado_por: string | null;
  cancelado_por_nome?: string | null;
  cancelado_em: string | null;
  motivo_cancelamento: string | null;
  created_at: string;
  updated_at: string;
};

export type PaymentWhatsAppLog = {
  id: string;
  customer_id: string;
  periodo_referencia: string;
  payment_id?: string | null;
  tipo_cobranca?: BillingChargeType | null;
  telefone_destino: string;
  status_envio: "disparado" | "erro";
  erro_detalhe: string | null;
  created_at: string;
};

export type PaymentCustomerRaw = {
  id: string;
  name: string;
  whatsapp: string | null;
  price: number | null;
  dia_pagamento: number | null;
  address: string | null;
  pool_size?: string | null;
  funcionario_id?: string | null;
  funcionario_nome?: string | null;
  funcionario_is_employee?: boolean;
  data_inicio_servico?: string | null;
  comissao_percentual?: number | null;
};

export type CustomerPaymentViewItem = {
  /** Chave estável e única por lançamento (separa proporcional de mensalidade do mesmo cliente) */
  itemKey: string;
  customer: PaymentCustomerRaw;
  periodoReferencia: string;
  chargeType: BillingChargeType;
  /** Valor efetivo da cobrança (valor inicial para proporcional, mensalidade para mensalidade) */
  chargeAmount: number | null;
  periodoInicio: string | null;
  periodoFim: string | null;
  diasProporcionais: number | null;
  status: PaymentStatus;
  dueDate: string | null; // YYYY-MM-DD
  dueDayEffective: number | null;
  dueDayAdjusted: boolean;
  /** Registro pendente pré-criado (usado pela 1ª cobrança proporcional aguardando confirmação) */
  pendingPayment: CustomerPaymentRecord | null;
  /** Registro confirmado (pago) */
  activePayment: CustomerPaymentRecord | null;
  cancelledPayments: CustomerPaymentRecord[];
  lastWhatsAppLog: PaymentWhatsAppLog | null;
  phoneValidation: PhoneValidationResult;
  commissionPercent: number;
  commissionValue: number;
  companyValue: number;
  payoutDate: string | null;
};

export type PaymentSummaryIndicators = {
  /** Total de cobranças acompanhadas no período */
  totalAcompanhados: number;
  pagos: number;
  pendentes: number;
  atrasados: number;
  vencemHoje: number;
  /** Clientes ativos sem dia_pagamento definido e sem confirmação no período */
  semVencimento: number;
  /** Total geral de lançamentos exibidos no período */
  totalCadastrados: number;
  /** Quantidade de cobranças iniciais/proporcionais no período */
  totalProporcionais: number;
};

export type MonthlyPaymentsResponse = {
  periodo: string;
  today: string;
  companyId: string;
  companyName: string;
  hasWhatsappSession: boolean;
  whatsappSession: string | null;
  customers: PaymentCustomerRaw[];
  payments: CustomerPaymentRecord[];
  whatsappLogs: PaymentWhatsAppLog[];
};

export type PhoneValidationResult = {
  valid: boolean;
  normalized: string | null;
  display: string | null;
  error?: string;
};

// ─── Timezone-safe Date & Period Helpers ─────────────────────────────────────

export function getBrazilTodayString(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function getBrazilCurrentYearMonth(now: Date = new Date()): {
  year: number;
  month: number;
  periodo: string;
} {
  const todayStr = getBrazilTodayString(now);
  const [y, m] = todayStr.split("-").map(Number);
  return {
    year: y,
    month: m,
    periodo: formatPeriodoReferencia(y, m),
  };
}

export function formatPeriodoReferencia(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function parsePeriodoReferencia(
  periodo: string
): { year: number; month: number } | null {
  if (!PERIODO_REGEX.test(periodo)) return null;
  const [y, m] = periodo.split("-").map(Number);
  return { year: y, month: m };
}

export function stepPeriodo(
  year: number,
  month: number,
  deltaMonths: number
): { year: number; month: number; periodo: string } {
  const d = new Date(year, month - 1 + deltaMonths, 1);
  const nextY = d.getFullYear();
  const nextM = d.getMonth() + 1;
  return {
    year: nextY,
    month: nextM,
    periodo: formatPeriodoReferencia(nextY, nextM),
  };
}

export function formatPeriodoLabel(periodo: string): string {
  const parsed = parsePeriodoReferencia(periodo);
  if (!parsed) return periodo;
  return `${MONTH_NAMES_PT[parsed.month - 1]} de ${parsed.year}`;
}

export function formatDateBR(isoDate: string | null | undefined): string {
  if (!isoDate || !isoDate.includes("-")) return isoDate || "";
  const [y, m, d] = isoDate.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function formatDateTimeBR(isoTimestamp: string): string {
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return isoTimestamp;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: APP_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

export function formatBRL(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return "";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  }).format(Number(value));
}

export function getLastDayOfMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function isValidPaymentDay(value: unknown): boolean {
  if (value === null || value === undefined || value === "") return true;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isInteger(num) && num >= 1 && num <= 31;
}

export function getEffectiveDueDate(
  year: number,
  month: number,
  diaPagamento: number
): { dueDate: string; effectiveDay: number; adjusted: boolean } {
  const lastDay = getLastDayOfMonth(year, month);
  const clamped = Math.min(Math.max(1, Math.trunc(diaPagamento)), lastDay);
  const adjusted = clamped !== Math.trunc(diaPagamento);
  const dueDate = `${year}-${String(month).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
  return { dueDate, effectiveDay: clamped, adjusted };
}

export function computePaymentStatus(params: {
  diaPagamento: number | null;
  year: number;
  month: number;
  isPaid: boolean;
  todayStr: string;
}): {
  status: PaymentStatus;
  dueDate: string | null;
  dueDayEffective: number | null;
  dueDayAdjusted: boolean;
} {
  const { diaPagamento, year, month, isPaid, todayStr } = params;

  const hasValidDay =
    typeof diaPagamento === "number" &&
    Number.isInteger(diaPagamento) &&
    diaPagamento >= 1 &&
    diaPagamento <= 31;

  const dueInfo = hasValidDay
    ? getEffectiveDueDate(year, month, diaPagamento)
    : null;

  if (isPaid) {
    return {
      status: "pago",
      dueDate: dueInfo?.dueDate ?? null,
      dueDayEffective: dueInfo?.effectiveDay ?? null,
      dueDayAdjusted: dueInfo?.adjusted ?? false,
    };
  }

  if (!dueInfo) {
    return {
      status: "sem_vencimento",
      dueDate: null,
      dueDayEffective: null,
      dueDayAdjusted: false,
    };
  }

  if (dueInfo.dueDate < todayStr) {
    return {
      status: "atrasado",
      dueDate: dueInfo.dueDate,
      dueDayEffective: dueInfo.effectiveDay,
      dueDayAdjusted: dueInfo.adjusted,
    };
  }

  if (dueInfo.dueDate === todayStr) {
    return {
      status: "vence_hoje",
      dueDate: dueInfo.dueDate,
      dueDayEffective: dueInfo.effectiveDay,
      dueDayAdjusted: dueInfo.adjusted,
    };
  }

  return {
    status: "pendente",
    dueDate: dueInfo.dueDate,
    dueDayEffective: dueInfo.effectiveDay,
    dueDayAdjusted: dueInfo.adjusted,
  };
}

function computeStatusFromExplicitDueDate(params: {
  dueDate: string | null;
  isPaid: boolean;
  todayStr: string;
}): PaymentStatus {
  if (params.isPaid) return "pago";
  if (!params.dueDate) return "pendente";
  if (params.dueDate < params.todayStr) return "atrasado";
  if (params.dueDate === params.todayStr) return "vence_hoje";
  return "pendente";
}

// ─── Phone Validation & Normalization ────────────────────────────────────────

export function normalizeWhatsAppPhone(
  rawPhone: string | null | undefined
): PhoneValidationResult {
  if (!rawPhone || !String(rawPhone).trim()) {
    return {
      valid: false,
      normalized: null,
      display: null,
      error: "Cliente sem telefone/WhatsApp cadastrado.",
    };
  }

  const trimmed = String(rawPhone).trim();
  const isExplicitInternational = trimmed.startsWith("+");
  const digitsOnly = trimmed.replace(/\D/g, "");

  if (digitsOnly.length < 10 || digitsOnly.length > 15) {
    return {
      valid: false,
      normalized: null,
      display: trimmed,
      error:
        "Número de WhatsApp inválido (deve conter DDD e entre 10 e 15 dígitos).",
    };
  }

  let normalized = digitsOnly;

  if (!isExplicitInternational) {
    let isBrazilian = false;
    if (normalized.length === 11) {
      if (/^[1-9][1-9]9\d{8}$/.test(normalized)) isBrazilian = true;
    } else if (normalized.length === 10) {
      if (/^[1-9][1-9][2-8]\d{7}$/.test(normalized)) isBrazilian = true;
    }

    if (isBrazilian && !normalized.startsWith("55")) {
      normalized = `55${normalized}`;
    }
  }

  let display = normalized;
  if (normalized.startsWith("55") && normalized.length === 13) {
    display = `(${normalized.slice(2, 4)}) ${normalized.slice(4, 9)}-${normalized.slice(9)}`;
  } else if (normalized.startsWith("55") && normalized.length === 12) {
    display = `(${normalized.slice(2, 4)}) ${normalized.slice(4, 8)}-${normalized.slice(8)}`;
  }

  return {
    valid: true,
    normalized,
    display,
  };
}

// ─── Billing Message Templates ───────────────────────────────────────────────

export function buildBillingMessage(params: {
  customerName: string;
  status: PaymentStatus;
  dueDate: string | null;
  pixKey?: string;
  amount?: number | null;
  chargeType?: BillingChargeType;
  periodoInicio?: string | null;
  periodoFim?: string | null;
}): string {
  const nome = params.customerName.trim() || "Cliente";
  const pix = (params.pixKey || "").trim();
  const dataVencimento = params.dueDate ? formatDateBR(params.dueDate) : "";
  const formattedAmount =
    params.amount != null &&
    Number.isFinite(Number(params.amount)) &&
    Number(params.amount) > 0
      ? formatBRL(Number(params.amount)).replace(/\u00A0/g, " ")
      : "";
  const valorPart = formattedAmount ? ` no valor de ${formattedAmount}` : "";

  if (params.chargeType === "proporcional") {
    const periodoPart =
      params.periodoInicio && params.periodoFim
        ? ` referente ao período inicial de ${formatDateDayMonthBR(params.periodoInicio)} a ${formatDateDayMonthBR(params.periodoFim)}`
        : " referente ao período inicial do atendimento";
    const pixPart = pix
      ? ` Segue nossa chave Pix para facilitar: ${pix}.`
      : "";
    return `Olá, ${nome}! Tudo bem? Passando para enviar os dados da sua primeira cobrança proporcional${periodoPart}${valorPart}.${pixPart} Obrigado!`;
  }

  if (params.status === "vence_hoje") {
    const pixPart = pix
      ? ` Segue nossa chave Pix para facilitar: ${pix}.`
      : "";
    return `Olá, ${nome}! Tudo bem? Passando para lembrar que hoje é o dia do pagamento da sua mensalidade${valorPart}.${pixPart} Obrigado!`;
  }

  if (params.status === "atrasado") {
    const vencimentoPart = dataVencimento
      ? ` com vencimento em ${dataVencimento}`
      : "";
    const pixPart = pix ? ` Segue nossa chave Pix: ${pix}.` : "";
    return `Olá, ${nome}! Tudo bem? Identificamos que o pagamento${valorPart}${vencimentoPart} ainda não foi confirmado em nosso sistema. Caso já tenha realizado o pagamento, por favor, desconsidere esta mensagem.${pixPart} Obrigado!`;
  }

  if (params.status === "pendente" && dataVencimento) {
    const pixPart = pix
      ? ` Segue nossa chave Pix para facilitar: ${pix}.`
      : "";
    return `Olá, ${nome}! Tudo bem? Passando para lembrar que o pagamento da sua mensalidade${valorPart} vence em ${dataVencimento}.${pixPart} Obrigado!`;
  }

  const pixPart = pix
    ? ` Segue nossa chave Pix para facilitar: ${pix}.`
    : "";
  return `Olá, ${nome}! Tudo bem? Passando para falar sobre o pagamento da sua mensalidade${valorPart}.${pixPart} Obrigado!`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function applyPixKeyToBillingMessage(params: {
  currentMessage: string;
  manuallyEdited: boolean;
  previousPixKey: string;
  nextPixKey: string;
  customerName: string;
  status: PaymentStatus;
  dueDate: string | null;
  amount?: number | null;
  chargeType?: BillingChargeType;
  periodoInicio?: string | null;
  periodoFim?: string | null;
}): string {
  const prev = params.previousPixKey.trim();
  const next = params.nextPixKey.trim();

  if (!params.manuallyEdited) {
    return buildBillingMessage({
      customerName: params.customerName,
      status: params.status,
      dueDate: params.dueDate,
      pixKey: next,
      amount: params.amount,
      chargeType: params.chargeType,
      periodoInicio: params.periodoInicio,
      periodoFim: params.periodoFim,
    });
  }

  if (prev === next) {
    return params.currentMessage;
  }

  const current = params.currentMessage;

  if (prev && next) {
    if (current.includes(prev)) {
      return current.split(prev).join(next);
    }
    if (current.includes(next)) {
      return current;
    }
  }

  if (prev && !next) {
    const escapedPrev = escapeRegExp(prev);
    const fullSentenceRegex = new RegExp(
      `\\s*Segue nossa chave Pix(?: para facilitar)?:\\s*${escapedPrev}\\.?`,
      "g"
    );
    let cleaned = current.replace(fullSentenceRegex, "");
    if (cleaned === current && current.includes(prev)) {
      cleaned = current.split(prev).join("");
    }
    return cleaned.replace(/\s{2,}/g, " ").trim();
  }

  if (next) {
    if (current.includes(next)) {
      return current;
    }
    const pixSentence =
      params.status === "atrasado"
        ? `Segue nossa chave Pix: ${next}.`
        : `Segue nossa chave Pix para facilitar: ${next}.`;

    const trimmed = current.trimEnd();
    const obrigadoMatch = trimmed.match(/(\s+Obrigado!?)$/i);
    if (obrigadoMatch && obrigadoMatch.index !== undefined) {
      const before = trimmed.slice(0, obrigadoMatch.index).trimEnd();
      const suffix = obrigadoMatch[1].trimStart();
      return `${before} ${pixSentence} ${suffix}`;
    }

    return trimmed ? `${trimmed} ${pixSentence}` : pixSentence;
  }

  return current;
}

// ─── View Model Builder, Indicators & Filtering ──────────────────────────────

export function buildMonthlyPaymentItems(
  data: MonthlyPaymentsResponse
): CustomerPaymentViewItem[] {
  const parsed = parsePeriodoReferencia(data.periodo);
  if (!parsed) return [];

  const activeMonthlyByCustomer = new Map<string, CustomerPaymentRecord>();
  const cancelledMonthlyByCustomer = new Map<string, CustomerPaymentRecord[]>();

  const activePropByCustomer = new Map<string, CustomerPaymentRecord>();
  const pendingPropByCustomer = new Map<string, CustomerPaymentRecord>();
  const cancelledPropByCustomer = new Map<string, CustomerPaymentRecord[]>();

  for (const pay of data.payments) {
    const isProp = pay.tipo_cobranca === "proporcional";
    if (isProp) {
      if (pay.status === "confirmado") {
        activePropByCustomer.set(pay.customer_id, pay);
      } else if (pay.status === "pendente") {
        pendingPropByCustomer.set(pay.customer_id, pay);
      } else {
        const list = cancelledPropByCustomer.get(pay.customer_id) ?? [];
        list.push(pay);
        cancelledPropByCustomer.set(pay.customer_id, list);
      }
    } else {
      if (pay.status === "confirmado") {
        activeMonthlyByCustomer.set(pay.customer_id, pay);
      } else if (pay.status === "cancelado") {
        const list = cancelledMonthlyByCustomer.get(pay.customer_id) ?? [];
        list.push(pay);
        cancelledMonthlyByCustomer.set(pay.customer_id, list);
      }
    }
  }

  const lastLogByKey = new Map<string, PaymentWhatsAppLog>();
  for (const log of data.whatsappLogs) {
    const tipoKey: BillingChargeType =
      log.tipo_cobranca === "proporcional" ? "proporcional" : "mensalidade";
    const key = `${log.customer_id}:${tipoKey}`;
    const existing = lastLogByKey.get(key);
    if (!existing || log.created_at > existing.created_at) {
      lastLogByKey.set(key, log);
    }
  }

  const items: CustomerPaymentViewItem[] = [];

  for (const customer of data.customers) {
    const phoneValidation = normalizeWhatsAppPhone(customer.whatsapp);
    const isEmployee = Boolean(
      customer.funcionario_id && customer.funcionario_is_employee
    );
    const currentPct = resolveCustomerCommissionPercent({
      comissaoPercentual: customer.comissao_percentual,
      poolSize: customer.pool_size,
    });

    // 1) Lançamento independente: 1ª Cobrança Inicial / Proporcional (quando existir no período)
    const propActive = activePropByCustomer.get(customer.id) ?? null;
    const propPending = pendingPropByCustomer.get(customer.id) ?? null;
    const propRecord = propActive ?? propPending;
    const propCancelled = (cancelledPropByCustomer.get(customer.id) ?? []).sort(
      (a, b) =>
        (b.cancelado_em || b.updated_at).localeCompare(
          a.cancelado_em || a.updated_at
        )
    );

    if (propRecord) {
      const dueDate =
        propRecord.data_vencimento || propRecord.periodo_fim || null;
      const dueDayNum = dueDate ? Number(dueDate.slice(8, 10)) : null;
      const status = computeStatusFromExplicitDueDate({
        dueDate,
        isPaid: Boolean(propActive),
        todayStr: data.today,
      });

      const amount = propRecord.valor_referencia ?? 0;
      const fallbackSplit = calculateCommissionSplit({
        amount,
        commissionPercent: propRecord.comissao_percentual ?? currentPct,
        isEmployee,
      });

      items.push({
        itemKey: `proporcional:${propRecord.id}`,
        customer,
        periodoReferencia: data.periodo,
        chargeType: "proporcional",
        chargeAmount: propRecord.valor_referencia,
        periodoInicio: propRecord.periodo_inicio,
        periodoFim: propRecord.periodo_fim,
        diasProporcionais: propRecord.dias_proporcionais,
        status,
        dueDate,
        dueDayEffective: dueDayNum,
        dueDayAdjusted: false,
        pendingPayment: propPending,
        activePayment: propActive,
        cancelledPayments: propCancelled,
        lastWhatsAppLog: lastLogByKey.get(`${customer.id}:proporcional`) ?? null,
        phoneValidation,
        commissionPercent:
          propRecord.comissao_percentual ?? fallbackSplit.commissionPercent,
        commissionValue:
          propRecord.comissao_valor ?? fallbackSplit.commissionValue,
        companyValue: propRecord.valor_empresa ?? fallbackSplit.companyValue,
        payoutDate:
          propRecord.data_repasse_prevista ??
          (isEmployee
            ? calculatePayoutDate({
                tipoCobranca: "proporcional",
                periodoReferencia: data.periodo,
                periodoFim: propRecord.periodo_fim,
              })
            : null),
      });
    }

    // 2) Lançamento independente: Mensalidade integral do mês
    const activeMonthly = activeMonthlyByCustomer.get(customer.id) ?? null;
    const cancelledMonthly = (
      cancelledMonthlyByCustomer.get(customer.id) ?? []
    ).sort((a, b) =>
      (b.cancelado_em || b.updated_at).localeCompare(
        a.cancelado_em || a.updated_at
      )
    );

    const monthlyApplies =
      Boolean(activeMonthly) ||
      cancelledMonthly.length > 0 ||
      isMonthlyApplicableForPeriod({
        periodo: data.periodo,
        dataInicioServico: customer.data_inicio_servico,
        diaPagamento: customer.dia_pagamento,
      });

    if (monthlyApplies) {
      const computed = computePaymentStatus({
        diaPagamento: customer.dia_pagamento,
        year: parsed.year,
        month: parsed.month,
        isPaid: Boolean(activeMonthly),
        todayStr: data.today,
      });

      const chargeAmount =
        activeMonthly?.valor_referencia ?? customer.price ?? null;
      const fallbackSplit = calculateCommissionSplit({
        amount: chargeAmount ?? 0,
        commissionPercent: activeMonthly?.comissao_percentual ?? currentPct,
        isEmployee,
      });
      const payoutDate =
        activeMonthly?.data_repasse_prevista ??
        (isEmployee
          ? calculatePayoutDate({
              tipoCobranca: "mensalidade",
              periodoReferencia: data.periodo,
              dueDate: computed.dueDate,
              dueDay: customer.dia_pagamento,
              hasServiceStartDate: Boolean(customer.data_inicio_servico),
              hasProportionalInSameMonth: Boolean(propRecord),
            })
          : null);

      items.push({
        itemKey: `mensalidade:${customer.id}:${data.periodo}`,
        customer,
        periodoReferencia: data.periodo,
        chargeType: "mensalidade",
        chargeAmount,
        periodoInicio: null,
        periodoFim: null,
        diasProporcionais: null,
        status: computed.status,
        dueDate: activeMonthly?.data_vencimento ?? computed.dueDate,
        dueDayEffective: computed.dueDayEffective,
        dueDayAdjusted: computed.dueDayAdjusted,
        pendingPayment: null,
        activePayment: activeMonthly,
        cancelledPayments: cancelledMonthly,
        lastWhatsAppLog: lastLogByKey.get(`${customer.id}:mensalidade`) ?? null,
        phoneValidation,
        commissionPercent:
          activeMonthly?.comissao_percentual ?? fallbackSplit.commissionPercent,
        commissionValue:
          activeMonthly?.comissao_valor ?? fallbackSplit.commissionValue,
        companyValue:
          activeMonthly?.valor_empresa ?? fallbackSplit.companyValue,
        payoutDate,
      });
    }
  }

  return items;
}

export function computePaymentSummary(
  items: CustomerPaymentViewItem[]
): PaymentSummaryIndicators {
  let pagos = 0;
  let pendentes = 0;
  let atrasados = 0;
  let vencemHoje = 0;
  let semVencimento = 0;
  let totalProporcionais = 0;

  for (const item of items) {
    if (item.chargeType === "proporcional") {
      totalProporcionais += 1;
    }
    switch (item.status) {
      case "pago":
        pagos += 1;
        break;
      case "pendente":
        pendentes += 1;
        break;
      case "atrasado":
        atrasados += 1;
        break;
      case "vence_hoje":
        vencemHoje += 1;
        break;
      case "sem_vencimento":
        semVencimento += 1;
        break;
    }
  }

  return {
    totalAcompanhados: pagos + pendentes + atrasados + vencemHoje,
    pagos,
    pendentes,
    atrasados,
    vencemHoje,
    semVencimento,
    totalCadastrados: items.length,
    totalProporcionais,
  };
}

export function filterAndSortPaymentItems(
  items: CustomerPaymentViewItem[],
  options: {
    search: string;
    statusFilter: PaymentStatusFilter;
    chargeTypeFilter?: PaymentChargeTypeFilter;
    sortOrder: PaymentSortOrder;
  }
): CustomerPaymentViewItem[] {
  const query = options.search.trim().toLowerCase();
  const typeFilter = options.chargeTypeFilter ?? "todos";

  const filtered = items.filter((item) => {
    const matchName =
      !query || item.customer.name.toLowerCase().includes(query);
    const matchStatus =
      options.statusFilter === "todos" || item.status === options.statusFilter;
    const matchType =
      typeFilter === "todos" || item.chargeType === typeFilter;
    return matchName && matchStatus && matchType;
  });

  return [...filtered].sort((a, b) => {
    if (options.sortOrder === "nome_asc") {
      const nameCmp = a.customer.name.localeCompare(b.customer.name, "pt-BR");
      if (nameCmp !== 0) return nameCmp;
      if (a.chargeType !== b.chargeType) {
        return a.chargeType === "proporcional" ? -1 : 1;
      }
      return 0;
    }

    const dayA = a.dueDayEffective;
    const dayB = b.dueDayEffective;

    if (dayA === null && dayB === null) {
      return a.customer.name.localeCompare(b.customer.name, "pt-BR");
    }
    if (dayA === null) return 1;
    if (dayB === null) return -1;

    const diff =
      options.sortOrder === "vencimento_desc" ? dayB - dayA : dayA - dayB;
    if (diff !== 0) return diff;

    const nameCmp = a.customer.name.localeCompare(b.customer.name, "pt-BR");
    if (nameCmp !== 0) return nameCmp;
    if (a.chargeType !== b.chargeType) {
      return a.chargeType === "proporcional" ? -1 : 1;
    }
    return 0;
  });
}

// ─── Authenticated Client API Calls ──────────────────────────────────────────

async function getAccessToken(): Promise<string> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.access_token) {
    throw new Error("Sessão expirada. Faça login novamente.");
  }

  return session.access_token;
}

export async function fetchMonthlyPayments(
  periodo: string
): Promise<MonthlyPaymentsResponse> {
  const token = await getAccessToken();
  const res = await fetch(
    `/api/pagamentos?periodo=${encodeURIComponent(periodo)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    }
  );

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      json?.error || "Não foi possível carregar o controle de pagamentos."
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return json as MonthlyPaymentsResponse;
}

export async function fetchCustomerProportionalCharge(
  customerId: string
): Promise<{
  activeProportional: CustomerPaymentRecord | null;
  payments: CustomerPaymentRecord[];
}> {
  const token = await getAccessToken();
  const res = await fetch(
    `/api/pagamentos?customerId=${encodeURIComponent(customerId)}&tipo=proporcional`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    }
  );

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      json?.error || "Não foi possível consultar a primeira cobrança do cliente."
    );
  }

  return {
    activeProportional: (json.activeProportional ?? null) as CustomerPaymentRecord | null,
    payments: (json.payments ?? []) as CustomerPaymentRecord[],
  };
}

export async function upsertProportionalCharge(params: {
  customerId: string;
  valorInicial: number;
  dataInicioServico: string;
  diaPagamento?: number | null;
  observacao?: string | null;
}): Promise<CustomerPaymentRecord> {
  const token = await getAccessToken();
  const res = await fetch("/api/pagamentos", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: "upsert_proportional",
      customer_id: params.customerId,
      valor_inicial: params.valorInicial,
      data_inicio_servico: params.dataInicioServico,
      dia_pagamento: params.diaPagamento ?? null,
      observacao: params.observacao?.trim() || null,
    }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      json?.error || "Erro ao registrar a primeira cobrança inicial."
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return json.payment as CustomerPaymentRecord;
}

export async function confirmCustomerPayment(params: {
  customerId: string;
  periodoReferencia: string;
  dataPagamento: string;
  observacao?: string;
  paymentId?: string | null;
}): Promise<CustomerPaymentRecord> {
  const token = await getAccessToken();
  const res = await fetch("/api/pagamentos", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: "confirm",
      payment_id: params.paymentId || undefined,
      customer_id: params.customerId,
      periodo_referencia: params.periodoReferencia,
      data_pagamento: params.dataPagamento,
      observacao: params.observacao?.trim() || null,
    }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      json?.error || "Erro ao confirmar o pagamento."
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return json.payment as CustomerPaymentRecord;
}

export async function cancelCustomerPayment(params: {
  paymentId: string;
  motivoCancelamento?: string;
  reabrirPendente?: boolean;
}): Promise<CustomerPaymentRecord> {
  const token = await getAccessToken();
  const res = await fetch("/api/pagamentos", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      payment_id: params.paymentId,
      motivo_cancelamento: params.motivoCancelamento?.trim() || null,
      reabrir_pendente: params.reabrirPendente,
    }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      json?.error || "Erro ao estornar a confirmação de pagamento."
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return json.payment as CustomerPaymentRecord;
}

const WHATSAPP_DUPLICATE_COOLDOWN_MS = 60 * 1000;

export async function sendPaymentWhatsApp(params: {
  companyId: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  periodoReferencia: string;
  mensagemTexto: string;
  sessionId: string | null;
  paymentId?: string | null;
  tipoCobranca?: BillingChargeType;
}): Promise<{
  success: boolean;
  message: string;
}> {
  const sessionId = (params.sessionId || "").trim();
  if (!sessionId) {
    throw new Error(
      "A empresa não possui uma sessão de WhatsApp configurada para envio."
    );
  }

  const trimmedMessage = params.mensagemTexto.trim();
  if (!trimmedMessage) {
    throw new Error("A mensagem de cobrança não pode estar vazia.");
  }

  if (trimmedMessage.length > 1500) {
    throw new Error("A mensagem excede o limite de 1500 caracteres.");
  }

  const phoneCheck = normalizeWhatsAppPhone(params.customerPhone);
  if (!phoneCheck.valid || !phoneCheck.normalized) {
    throw new Error(
      phoneCheck.error ||
        "Número de WhatsApp do cliente inválido ou não cadastrado."
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error("Sessão expirada. Faça login novamente.");
  }

  const cooldownSince = new Date(
    Date.now() - WHATSAPP_DUPLICATE_COOLDOWN_MS
  ).toISOString();

  let cooldownQuery = supabase
    .from("payment_whatsapp_logs")
    .select("id")
    .eq("company_id", params.companyId)
    .eq("customer_id", params.customerId)
    .eq("periodo_referencia", params.periodoReferencia)
    .eq("status_envio", "disparado")
    .gte("created_at", cooldownSince)
    .limit(1);

  if (params.tipoCobranca) {
    cooldownQuery = cooldownQuery.eq("tipo_cobranca", params.tipoCobranca);
  }

  const { data: recentDispatch } = await cooldownQuery;

  if (recentDispatch && recentDispatch.length > 0) {
    throw new Error(
      "Uma cobrança já foi enviada para este cliente há poucos instantes. Aguarde 1 minuto antes de enviar novamente."
    );
  }

  const botResponse = await fetch("/api/trigger-bot", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cliente_nome: params.customerName,
      numero_whatsapp: phoneCheck.normalized,
      mensagem_texto: trimmedMessage,
      session_id: sessionId,
    }),
  });

  const responseData = await botResponse.json().catch(() => ({}));

  if (!botResponse.ok || !responseData?.success) {
    const errorMsg =
      responseData?.details ||
      responseData?.error ||
      "Falha ao acionar o serviço de WhatsApp.";

    await supabase
      .from("payment_whatsapp_logs")
      .insert({
        company_id: params.companyId,
        customer_id: params.customerId,
        periodo_referencia: params.periodoReferencia,
        payment_id: params.paymentId ?? null,
        tipo_cobranca: params.tipoCobranca ?? "mensalidade",
        telefone_destino: phoneCheck.normalized,
        mensagem: trimmedMessage,
        status_envio: "erro",
        erro_detalhe: String(errorMsg),
        enviado_por: user.id,
      })
      .then(() => undefined, () => undefined);

    throw new Error(errorMsg);
  }

  await supabase
    .from("payment_whatsapp_logs")
    .insert({
      company_id: params.companyId,
      customer_id: params.customerId,
      periodo_referencia: params.periodoReferencia,
      payment_id: params.paymentId ?? null,
      tipo_cobranca: params.tipoCobranca ?? "mensalidade",
      telefone_destino: phoneCheck.normalized,
      mensagem: trimmedMessage,
      status_envio: "disparado",
      erro_detalhe: null,
      enviado_por: user.id,
    })
    .then(() => undefined, () => undefined);

  return {
    success: true,
    message:
      "Cobrança acionada! A mensagem será enviada pelo WhatsApp da empresa em instantes.",
  };
}
