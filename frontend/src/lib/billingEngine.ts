// Motor puro de cálculo para Cobrança Proporcional (Valor Inicial), Comissões (40%/50%) e Repasses (Dia 05)
// Todas as operações monetárias utilizam inteiros em centavos para garantir precisão decimal exata.

export const COMMISSION_PERCENT_NORMAL = 40 as const;
export const COMMISSION_PERCENT_GRANDE = 50 as const;
export const COMMERCIAL_MONTH_DAYS = 30 as const;
export const PAYOUT_DAY = 5 as const;

export type BillingChargeType = "proporcional" | "mensalidade";
export type PaymentRecordStatus = "pendente" | "confirmado" | "cancelado";
export type PayoutRecordStatus = "nao_aplicavel" | "pendente" | "repassado";
export type CommissionLifecycleState =
  | "prevista"
  | "elegivel"
  | "repassada"
  | "proximo_periodo"
  | "nao_aplicavel";

const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const PERIODO_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// ─── Precision Money Helpers ──────────────────────────────────────────────────

export function toCents(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

export function roundMoney(value: number | string | null | undefined): number {
  return fromCents(toCents(value));
}

// ─── Timezone-Safe Pure Date Helpers (UTC civil dates) ────────────────────────

export function isValidIsoDateStr(value: string | null | undefined): boolean {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidPeriodoStr(value: string | null | undefined): boolean {
  return Boolean(value && PERIODO_RE.test(value));
}

export function getLastDayOfMonthUTC(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function formatIsoDateParts(
  year: number,
  month: number,
  day: number
): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function formatPeriodoParts(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function addMonthsYM(
  year: number,
  month: number,
  deltaMonths: number
): { year: number; month: number; periodo: string } {
  const dt = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + 1;
  return { year: y, month: m, periodo: formatPeriodoParts(y, m) };
}

export function addDaysIso(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return formatIsoDateParts(
    dt.getUTCFullYear(),
    dt.getUTCMonth() + 1,
    dt.getUTCDate()
  );
}

export function diffDaysInclusive(startStr: string, endStr: string): number {
  if (!isValidIsoDateStr(startStr) || !isValidIsoDateStr(endStr)) return 0;
  if (endStr < startStr) return 0;
  const [sy, sm, sd] = startStr.split("-").map(Number);
  const [ey, em, ed] = endStr.split("-").map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)) + 1;
}

export function getEffectiveDueDateIso(
  year: number,
  month: number,
  dueDay: number
): { dueDate: string; effectiveDay: number; adjusted: boolean } {
  const lastDay = getLastDayOfMonthUTC(year, month);
  const normalized = Math.trunc(dueDay);
  const clamped = Math.min(Math.max(1, normalized), lastDay);
  return {
    dueDate: formatIsoDateParts(year, month, clamped),
    effectiveDay: clamped,
    adjusted: clamped !== normalized,
  };
}

export function formatDateShortBR(isoDate: string | null | undefined): string {
  if (!isoDate || !isoDate.includes("-")) return isoDate || "";
  const [y, m, d] = isoDate.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function formatDateDayMonthBR(isoDate: string | null | undefined): string {
  if (!isoDate || !isoDate.includes("-")) return isoDate || "";
  const [, m, d] = isoDate.slice(0, 10).split("-");
  return `${d}/${m}`;
}

// ─── Commission Percentage & Split ────────────────────────────────────────────

export function isEmployeeRoleName(roleName: string | null | undefined): boolean {
  return (roleName || "").trim().toLowerCase() === "funcionario";
}

/**
 * Resolve o percentual de comissão aplicável ao cliente:
 * 1) Se o cliente possuir `comissao_percentual` explícito (40 ou 50), usa-o.
 * 2) Caso contrário (clientes antigos), preserva o padrão por `pool_size` (Normal=40%, Grande=50%).
 */
export function resolveCustomerCommissionPercent(params: {
  comissaoPercentual?: number | string | null;
  poolSize?: string | null;
}): 0 | 40 | 50 {
  if (
    params.comissaoPercentual !== null &&
    params.comissaoPercentual !== undefined &&
    params.comissaoPercentual !== ""
  ) {
    const parsed = Number(params.comissaoPercentual);
    if (parsed === 40) return 40;
    if (parsed === 50) return 50;
  }

  const size = (params.poolSize || "").trim().toLowerCase();
  if (size === "normal") return COMMISSION_PERCENT_NORMAL;
  if (size === "grande") return COMMISSION_PERCENT_GRANDE;
  return 0;
}

export type CommissionSplitResult = {
  amount: number;
  commissionPercent: 0 | 40 | 50;
  commissionValue: number;
  companyValue: number;
};

/**
 * Calcula a divisão monetária (profissional × empresa) em centavos,
 * garantindo sempre que commissionValue + companyValue === amount.
 */
export function calculateCommissionSplit(params: {
  amount: number | string | null | undefined;
  commissionPercent: number | string | null | undefined;
  isEmployee: boolean;
}): CommissionSplitResult {
  const amountCents = toCents(params.amount);
  if (amountCents <= 0) {
    return {
      amount: 0,
      commissionPercent: 0,
      commissionValue: 0,
      companyValue: 0,
    };
  }

  const parsedPct = Number(params.commissionPercent);
  const validPct: 0 | 40 | 50 =
    params.isEmployee && (parsedPct === 40 || parsedPct === 50) ? parsedPct : 0;

  if (validPct === 0) {
    return {
      amount: fromCents(amountCents),
      commissionPercent: 0,
      commissionValue: 0,
      companyValue: fromCents(amountCents),
    };
  }

  const commissionCents = Math.round((amountCents * validPct) / 100);
  const companyCents = amountCents - commissionCents;

  return {
    amount: fromCents(amountCents),
    commissionPercent: validPct,
    commissionValue: fromCents(commissionCents),
    companyValue: fromCents(companyCents),
  };
}

// ─── Proportional Charge Calculation (30-day commercial base) ─────────────────

export type ProportionalChargeCalculation = {
  hasProportional: boolean;
  reason?: "invalid_input" | "start_on_due_date" | "zero_days";
  periodoInicio: string | null;
  periodoFim: string | null;
  periodoReferencia: string | null; // YYYY-MM da cobrança proporcional
  proportionalDueDate: string | null; // Véspera do 1º vencimento (fim do período inicial)
  days: number;
  suggestedAmount: number;
  cappedAtMonthly: boolean;
  firstMonthlyDueDate: string | null;
  firstMonthlyPeriodo: string | null; // YYYY-MM da 1ª mensalidade integral
};

/**
 * Calcula a 1ª cobrança proporcional desde `startDate` (inclusive) até a véspera
 * do primeiro vencimento mensal (`dueDay`), usando base comercial fixa de 30 dias:
 *   valor = (mensalidade / 30) * dias
 *
 * Exemplo Wagner:
 * - monthlyPrice = 350, startDate = '2026-12-18', dueDay = 30
 * - periodoInicio = '2026-12-18', periodoFim = '2026-12-29', days = 12
 * - suggestedAmount = R$ 140,00
 * - firstMonthlyDueDate = '2026-12-30' (R$ 350,00)
 */
export function calculateProportionalCharge(params: {
  startDate: string | null | undefined;
  dueDay: number | null | undefined;
  monthlyPrice: number | string | null | undefined;
}): ProportionalChargeCalculation {
  const empty: ProportionalChargeCalculation = {
    hasProportional: false,
    reason: "invalid_input",
    periodoInicio: null,
    periodoFim: null,
    periodoReferencia: null,
    proportionalDueDate: null,
    days: 0,
    suggestedAmount: 0,
    cappedAtMonthly: false,
    firstMonthlyDueDate: null,
    firstMonthlyPeriodo: null,
  };

  if (!params.startDate || !isValidIsoDateStr(params.startDate)) return empty;

  const dueDayNum = Number(params.dueDay);
  if (!Number.isInteger(dueDayNum) || dueDayNum < 1 || dueDayNum > 31) {
    return empty;
  }

  const monthlyCents = toCents(params.monthlyPrice);
  if (monthlyCents <= 0) return empty;

  const [startY, startM] = params.startDate.split("-").map(Number);
  const sameMonthDue = getEffectiveDueDateIso(startY, startM, dueDayNum);

  if (params.startDate === sameMonthDue.dueDate) {
    return {
      ...empty,
      reason: "start_on_due_date",
      firstMonthlyDueDate: sameMonthDue.dueDate,
      firstMonthlyPeriodo: formatPeriodoParts(startY, startM),
    };
  }

  let firstMonthlyDueDate: string;
  let firstMonthlyPeriodo: string;

  if (params.startDate < sameMonthDue.dueDate) {
    firstMonthlyDueDate = sameMonthDue.dueDate;
    firstMonthlyPeriodo = formatPeriodoParts(startY, startM);
  } else {
    const nextYM = addMonthsYM(startY, startM, 1);
    const nextDue = getEffectiveDueDateIso(nextYM.year, nextYM.month, dueDayNum);
    firstMonthlyDueDate = nextDue.dueDate;
    firstMonthlyPeriodo = nextYM.periodo;
  }

  const periodoInicio = params.startDate;
  const periodoFim = addDaysIso(firstMonthlyDueDate, -1);
  const days = diffDaysInclusive(periodoInicio, periodoFim);

  if (days <= 0) {
    return {
      ...empty,
      reason: "zero_days",
      firstMonthlyDueDate,
      firstMonthlyPeriodo,
    };
  }

  const rawCents = Math.round((monthlyCents * days) / COMMERCIAL_MONTH_DAYS);
  const cappedAtMonthly = rawCents > monthlyCents;
  const finalCents = cappedAtMonthly ? monthlyCents : rawCents;

  return {
    hasProportional: finalCents > 0,
    periodoInicio,
    periodoFim,
    periodoReferencia: periodoInicio.slice(0, 7),
    proportionalDueDate: periodoFim,
    days,
    suggestedAmount: fromCents(finalCents),
    cappedAtMonthly,
    firstMonthlyDueDate,
    firstMonthlyPeriodo,
  };
}

// ─── Payout Cycle Calculation (Dia 05) ────────────────────────────────────────

/**
 * Calcula a data prevista de repasse (sempre dia 05):
 *
 * - Cobrança Proporcional / Valor Inicial:
 *   entra no dia 05 do mês seguinte ao término do período proporcional (`periodoFim`).
 *   Ex. Wagner: 18/12 a 29/12/2026 -> 05/01/2027.
 *
 * - Mensalidade Integral:
 *   - Para novos clientes com `data_inicio_servico` (ciclo pré-pago), quando há proporcional
 *     no mesmo mês, ou vencimentos na virada do mês (dia >= 26, como dia 30/12):
 *     o serviço da mensalidade ocorre no ciclo seguinte -> repasse em 05/(M + 2).
 *     Ex. Wagner: mensalidade 30/12/2026 -> 05/02/2027; mensalidade 30/01/2027 -> 05/03/2027.
 *   - Para clientes antigos (sem `data_inicio_servico`) com vencimento dia 1..25:
 *     repasse no dia 05 do mês seguinte (M + 1).
 */
export function calculatePayoutDate(params: {
  tipoCobranca: BillingChargeType;
  periodoReferencia: string; // YYYY-MM
  periodoFim?: string | null; // YYYY-MM-DD
  dueDate?: string | null; // YYYY-MM-DD
  dueDay?: number | null;
  hasServiceStartDate?: boolean;
  hasProportionalInSameMonth?: boolean;
}): string | null {
  if (!isValidPeriodoStr(params.periodoReferencia)) return null;

  if (params.tipoCobranca === "proporcional") {
    const baseYM =
      params.periodoFim && isValidIsoDateStr(params.periodoFim)
        ? params.periodoFim.slice(0, 7)
        : params.periodoReferencia;
    const [y, m] = baseYM.split("-").map(Number);
    const next = addMonthsYM(y, m, 1);
    return formatIsoDateParts(next.year, next.month, PAYOUT_DAY);
  }

  const baseYM =
    params.dueDate && isValidIsoDateStr(params.dueDate)
      ? params.dueDate.slice(0, 7)
      : params.periodoReferencia;
  const [y, m] = baseYM.split("-").map(Number);

  const effectiveDay =
    params.dueDay != null && Number.isInteger(Number(params.dueDay))
      ? Number(params.dueDay)
      : params.dueDate && isValidIsoDateStr(params.dueDate)
      ? Number(params.dueDate.slice(8, 10))
      : null;

  const isNextCycleMonthly =
    Boolean(params.hasProportionalInSameMonth) ||
    Boolean(params.hasServiceStartDate) ||
    (effectiveDay !== null && effectiveDay >= 26);

  const delta = isNextCycleMonthly ? 2 : 1;
  const payoutYM = addMonthsYM(y, m, delta);
  return formatIsoDateParts(payoutYM.year, payoutYM.month, PAYOUT_DAY);
}

/**
 * Retorna a data do próximo repasse (dia 05) a partir da data atual (YYYY-MM-DD).
 * Se hoje <= dia 05 -> dia 05 do mês atual; se hoje > dia 05 -> dia 05 do mês seguinte.
 */
export function getNextPayoutDateStr(todayStr: string): string {
  const [y, m, d] = todayStr.split("-").map(Number);
  if (d <= PAYOUT_DAY) {
    return formatIsoDateParts(y, m, PAYOUT_DAY);
  }
  const next = addMonthsYM(y, m, 1);
  return formatIsoDateParts(next.year, next.month, PAYOUT_DAY);
}

export function stepPayoutDate(payoutDateStr: string, deltaMonths: number): string {
  const [y, m] = payoutDateStr.split("-").map(Number);
  const next = addMonthsYM(y, m, deltaMonths);
  return formatIsoDateParts(next.year, next.month, PAYOUT_DAY);
}

export function classifyCommissionState(params: {
  paymentStatus: PaymentRecordStatus;
  repasseStatus: PayoutRecordStatus;
  payoutDate: string | null;
  referencePayoutDate: string;
  isEmployee: boolean;
}): CommissionLifecycleState {
  if (!params.isEmployee || params.repasseStatus === "nao_aplicavel") {
    return "nao_aplicavel";
  }
  if (params.repasseStatus === "repassado") {
    return "repassada";
  }
  if (params.payoutDate && params.payoutDate > params.referencePayoutDate) {
    return "proximo_periodo";
  }
  if (params.paymentStatus === "confirmado") {
    return "elegivel";
  }
  return "prevista";
}

/**
 * Verifica se a mensalidade integral de um cliente se aplica à competência `periodo` (YYYY-MM),
 * evitando gerar mensalidade em meses anteriores à data de início dos serviços de clientes novos.
 */
export function isMonthlyApplicableForPeriod(params: {
  periodo: string; // YYYY-MM
  dataInicioServico: string | null | undefined;
  diaPagamento: number | null | undefined;
}): boolean {
  if (!params.dataInicioServico || !isValidIsoDateStr(params.dataInicioServico)) {
    return true;
  }

  const startYM = params.dataInicioServico.slice(0, 7);
  if (params.periodo < startYM) {
    return false;
  }

  // Se o cliente começou no mesmo mês, mas APÓS o dia de vencimento desse mês,
  // a 1ª mensalidade integral só entra no mês seguinte (o mês atual tem apenas o proporcional).
  if (
    params.periodo === startYM &&
    params.diaPagamento != null &&
    Number.isInteger(Number(params.diaPagamento)) &&
    Number(params.diaPagamento) >= 1 &&
    Number(params.diaPagamento) <= 31
  ) {
    const [sy, sm] = params.dataInicioServico.split("-").map(Number);
    const sameMonthDue = getEffectiveDueDateIso(sy, sm, Number(params.diaPagamento));
    if (params.dataInicioServico > sameMonthDue.dueDate) {
      return false;
    }
  }

  return true;
}
