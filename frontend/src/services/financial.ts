import { supabase } from "@/lib/supabase";
import { resolveCustomerCommissionPercent } from "@/lib/billingEngine";

// ─── Types ───────────────────────────────────────────────────────────────────

export type ExpenseCategory = {
  id: string;
  name: string;
  color: string;
  icon: string;
  company_id: string;
  created_at: string;
};

export type Expense = {
  id: string;
  category_id: string | null;
  description: string;
  value: number;
  expense_date: string;
  recurrence: "unico" | "mensal";
  notes: string | null;
  company_id: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  expense_categories?: ExpenseCategory | null;
};

export type ExpenseWithOccurrences = Expense & {
  /** Quantidade de meses em que este lançamento incide dentro do período selecionado */
  periodOccurrences: number;
  /** Valor total deste lançamento dentro do período selecionado (value * periodOccurrences) */
  periodTotal: number;
};

export type ExpenseCreate = Omit<
  Expense,
  "id" | "created_at" | "updated_at" | "expense_categories"
>;

export type ExpenseUpdate = Partial<
  Omit<Expense, "id" | "created_at" | "updated_at" | "expense_categories">
>;

export type ExpenseCategoryCreate = Omit<
  ExpenseCategory,
  "id" | "created_at"
>;

export type PeriodPreset =
  | "current_month"
  | "prev_month"
  | "last_3_months"
  | "last_6_months"
  | "current_year"
  | "custom";

export type PeriodRange = {
  preset: PeriodPreset;
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  label: string;
  months: string[]; // ["YYYY-MM", ...]
  isSingleMonth: boolean;
  /** Mês/ano de referência quando isSingleMonth === true */
  refMonth?: number;
  refYear?: number;
};

export type MonthlySummary = {
  month: string; // "YYYY-MM"
  total: number;
  recorrente: number;
  unico: number;
};

export type CategorySummary = {
  category_id: string;
  category_name: string;
  color: string;
  total: number;
};

export type FinancialPeriodSnapshot = {
  range: PeriodRange;
  previousRange: PeriodRange;
  /** Lançamentos do período selecionado (com quantidade de incidências e total no período) */
  expenses: ExpenseWithOccurrences[];
  /** Total de despesas do período (recorrente + único), calculado sem filtro de categoria */
  totalDespesas: number;
  totalRecorrente: number;
  totalUnico: number;
  /** Total de despesas no período imediatamente anterior equivalente */
  previousTotalDespesas: number;
  /** Distribuição por categoria consistente com totalDespesas */
  categorySummary: CategorySummary[];
  /** Série temporal mensal contínua (com zeros) para gráficos de linha e barras */
  monthlySummary: MonthlySummary[];
  /** Comissões mensais estimadas (apenas perfis com role Funcionario) */
  totalComissoes: number;
};

// ─── Constants ───────────────────────────────────────────────────────────────

export const COMMISSION_RATE_NORMAL = 0.4;
export const COMMISSION_RATE_GRANDE = 0.5;

const MONTH_NAMES = [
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
];

// ─── Monetary Helpers (precision in cents) ───────────────────────────────────

export function toCents(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

/**
 * Converte entradas monetárias no formato brasileiro ou internacional em número.
 * Exemplos:
 * - "1.250,50" -> 1250.5
 * - "1.250"    -> 1250 (separador de milhar BR, não 1.25!)
 * - "1250,50"  -> 1250.5
 * - "1250.50"  -> 1250.5
 */
export function parseBRLInput(raw: string): number {
  const cleaned = raw.replace(/[R$\s]/g, "").trim();
  if (!cleaned) return NaN;

  const hasComma = cleaned.includes(",");
  const hasDot = cleaned.includes(".");

  let normalized = cleaned;

  if (hasComma && hasDot) {
    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    if (lastComma > lastDot) {
      // Formato BR: 1.250,50
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      // Formato US: 1,250.50
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (hasComma) {
    const commaCount = (cleaned.match(/,/g) ?? []).length;
    if (commaCount > 1) return NaN;
    normalized = cleaned.replace(",", ".");
  } else if (hasDot) {
    // Se seguir padrão estrito de milhar BR (ex: 1.200 ou 1.200.000), remove os pontos
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      normalized = cleaned.replace(/\./g, "");
    } else {
      const dotCount = (cleaned.match(/\./g) ?? []).length;
      if (dotCount > 1) return NaN;
    }
  }

  if (!/^\d+(\.\d+)?$/.test(normalized)) return NaN;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return NaN;
  return fromCents(toCents(parsed));
}

// ─── Local Date & Period Helpers (timezone-safe, no day-31 overflow) ─────────

export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getTodayLocal(): string {
  return formatLocalDate(new Date());
}

export function formatDateBR(dateStr: string): string {
  if (!dateStr || !dateStr.includes("-")) return dateStr;
  const [y, m, d] = dateStr.split("-");
  return `${d}/${m}/${y}`;
}

export function getLastDayOfMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function formatYearMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function getMonthBounds(
  year: number,
  month: number
): { from: string; to: string } {
  const mm = String(month).padStart(2, "0");
  const lastDay = String(getLastDayOfMonth(year, month)).padStart(2, "0");
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${lastDay}`,
  };
}

export function addMonths(
  year: number,
  month: number,
  delta: number
): { year: number; month: number } {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

export function enumerateMonthsInRange(from: string, to: string): string[] {
  if (!from || !to || from > to) return [];
  const [startY, startM] = from.slice(0, 7).split("-").map(Number);
  const [endY, endM] = to.slice(0, 7).split("-").map(Number);

  const months: string[] = [];
  let y = startY;
  let m = startM;
  while (y < endY || (y === endY && m <= endM)) {
    months.push(formatYearMonth(y, m));
    const next = addMonths(y, m, 1);
    y = next.year;
    m = next.month;
    if (months.length > 120) break; // safety guard (10 years)
  }
  return months;
}

export function buildSingleMonthRange(
  year: number,
  month: number,
  preset: PeriodPreset = "current_month"
): PeriodRange {
  const { from, to } = getMonthBounds(year, month);
  return {
    preset,
    from,
    to,
    label: `${MONTH_NAMES[month - 1]} de ${year}`,
    months: [formatYearMonth(year, month)],
    isSingleMonth: true,
    refMonth: month,
    refYear: year,
  };
}

export function resolvePeriodRange(
  preset: PeriodPreset,
  options?: {
    refMonth?: number;
    refYear?: number;
    customFrom?: string;
    customTo?: string;
    now?: Date;
  }
): PeriodRange {
  const now = options?.now ?? new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;

  if (preset === "current_month") {
    const y = options?.refYear ?? curYear;
    const m = options?.refMonth ?? curMonth;
    return buildSingleMonthRange(y, m, "current_month");
  }

  if (preset === "prev_month") {
    const prev = addMonths(curYear, curMonth, -1);
    return buildSingleMonthRange(prev.year, prev.month, "prev_month");
  }

  if (preset === "last_3_months" || preset === "last_6_months") {
    const count = preset === "last_3_months" ? 3 : 6;
    const start = addMonths(curYear, curMonth, -(count - 1));
    const from = getMonthBounds(start.year, start.month).from;
    const to = getMonthBounds(curYear, curMonth).to;
    return {
      preset,
      from,
      to,
      label: `Últimos ${count} meses`,
      months: enumerateMonthsInRange(from, to),
      isSingleMonth: false,
    };
  }

  if (preset === "current_year") {
    const from = `${curYear}-01-01`;
    const to = getMonthBounds(curYear, curMonth).to;
    return {
      preset,
      from,
      to,
      label: `Ano de ${curYear} (até ${MONTH_NAMES[curMonth - 1]})`,
      months: enumerateMonthsInRange(from, to),
      isSingleMonth: curMonth === 1,
      refMonth: curMonth === 1 ? 1 : undefined,
      refYear: curMonth === 1 ? curYear : undefined,
    };
  }

  // custom
  const fallback = getMonthBounds(curYear, curMonth);
  let from = options?.customFrom || fallback.from;
  let to = options?.customTo || fallback.to;
  if (from > to) {
    const tmp = from;
    from = to;
    to = tmp;
  }
  const months = enumerateMonthsInRange(from, to);
  const isSingleMonth = months.length === 1;
  const [y, m] = months[0]?.split("-").map(Number) ?? [curYear, curMonth];
  return {
    preset: "custom",
    from,
    to,
    label: `${formatDateBR(from)} a ${formatDateBR(to)}`,
    months,
    isSingleMonth,
    refMonth: isSingleMonth ? m : undefined,
    refYear: isSingleMonth ? y : undefined,
  };
}

export function getPreviousPeriodRange(range: PeriodRange): PeriodRange {
  if (range.isSingleMonth && range.refYear && range.refMonth) {
    const prev = addMonths(range.refYear, range.refMonth, -1);
    return buildSingleMonthRange(prev.year, prev.month, "prev_month");
  }

  if (range.preset === "last_3_months" || range.preset === "last_6_months") {
    const count = range.months.length;
    const [firstY, firstM] = range.from.slice(0, 7).split("-").map(Number);
    const prevEnd = addMonths(firstY, firstM, -1);
    const prevStart = addMonths(firstY, firstM, -count);
    const from = getMonthBounds(prevStart.year, prevStart.month).from;
    const to = getMonthBounds(prevEnd.year, prevEnd.month).to;
    return {
      preset: "custom",
      from,
      to,
      label: `${formatDateBR(from)} a ${formatDateBR(to)}`,
      months: enumerateMonthsInRange(from, to),
      isSingleMonth: false,
    };
  }

  if (range.preset === "current_year") {
    const [y] = range.from.split("-").map(Number);
    const prevYear = y - 1;
    const from = `${prevYear}${range.from.slice(4)}`;
    const to = `${prevYear}${range.to.slice(4)}`;
    return {
      preset: "custom",
      from,
      to,
      label: `Ano de ${prevYear} (período equivalente)`,
      months: enumerateMonthsInRange(from, to),
      isSingleMonth: false,
    };
  }

  // Custom: mesma duração em dias imediatamente anterior
  const [fy, fm, fd] = range.from.split("-").map(Number);
  const [ty, tm, td] = range.to.split("-").map(Number);
  const startDt = new Date(fy, fm - 1, fd);
  const endDt = new Date(ty, tm - 1, td);
  const diffDays = Math.max(
    1,
    Math.round((endDt.getTime() - startDt.getTime()) / (1000 * 60 * 60 * 24)) + 1
  );
  const prevEndDt = new Date(fy, fm - 1, fd - 1);
  const prevStartDt = new Date(
    prevEndDt.getFullYear(),
    prevEndDt.getMonth(),
    prevEndDt.getDate() - (diffDays - 1)
  );
  const from = formatLocalDate(prevStartDt);
  const to = formatLocalDate(prevEndDt);
  const months = enumerateMonthsInRange(from, to);
  return {
    preset: "custom",
    from,
    to,
    label: `${formatDateBR(from)} a ${formatDateBR(to)}`,
    months,
    isSingleMonth: months.length === 1,
  };
}

// ─── Expense Categories ───────────────────────────────────────────────────────

export async function getExpenseCategories(companyId: string) {
  const { data, error } = await supabase
    .from("expense_categories")
    .select("*")
    .eq("company_id", companyId)
    .order("name");

  if (error) throw error;
  return data as ExpenseCategory[];
}

export async function createExpenseCategory(payload: ExpenseCategoryCreate) {
  const { data, error } = await supabase
    .from("expense_categories")
    .insert(payload)
    .select()
    .single();

  if (error) throw error;
  return data as ExpenseCategory;
}

export async function deleteExpenseCategory(id: string, companyId?: string) {
  let query = supabase.from("expense_categories").delete().eq("id", id);
  if (companyId) {
    query = query.eq("company_id", companyId);
  }
  const { error } = await query;
  if (error) throw error;
}

// ─── Expenses CRUD ────────────────────────────────────────────────────────────

export type ExpenseFilters = {
  month?: number; // 1–12
  year?: number;
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD
  categoryId?: string;
  recurrence?: "unico" | "mensal";
};

export async function getExpenses(
  companyId: string,
  filters?: ExpenseFilters
): Promise<Expense[]> {
  let from = filters?.from;
  let to = filters?.to;

  if (!from && !to && filters?.month && filters?.year) {
    const bounds = getMonthBounds(filters.year, filters.month);
    from = bounds.from;
    to = bounds.to;
  }

  const fetchUnico = !filters?.recurrence || filters.recurrence === "unico";
  const fetchMensal = !filters?.recurrence || filters.recurrence === "mensal";

  const promises: Promise<{ data: Expense[] | null; error: unknown }>[] = [];

  if (fetchUnico) {
    let unicoQuery = supabase
      .from("expenses")
      .select("*, expense_categories(id, name, color, icon)")
      .eq("company_id", companyId)
      .eq("recurrence", "unico")
      .order("expense_date", { ascending: false });

    if (filters?.categoryId) {
      unicoQuery = unicoQuery.eq("category_id", filters.categoryId);
    }
    if (from) unicoQuery = unicoQuery.gte("expense_date", from);
    if (to) unicoQuery = unicoQuery.lte("expense_date", to);

    promises.push(unicoQuery as unknown as Promise<{ data: Expense[] | null; error: unknown }>);
  }

  if (fetchMensal) {
    let mensalQuery = supabase
      .from("expenses")
      .select("*, expense_categories(id, name, color, icon)")
      .eq("company_id", companyId)
      .eq("recurrence", "mensal")
      .order("expense_date", { ascending: false });

    if (filters?.categoryId) {
      mensalQuery = mensalQuery.eq("category_id", filters.categoryId);
    }
    // Gastos mensais só contam a partir da sua data inicial (nunca em meses anteriores)
    if (to) {
      mensalQuery = mensalQuery.lte("expense_date", to);
    }

    promises.push(mensalQuery as unknown as Promise<{ data: Expense[] | null; error: unknown }>);
  }

  const results = await Promise.all(promises);
  const merged: Expense[] = [];
  for (const res of results) {
    if (res.error) throw res.error;
    if (res.data) merged.push(...res.data);
  }

  return merged.sort((a, b) => b.expense_date.localeCompare(a.expense_date));
}

export async function createExpense(payload: ExpenseCreate) {
  const { data, error } = await supabase
    .from("expenses")
    .insert({
      ...payload,
      value: fromCents(toCents(payload.value)),
    })
    .select("*, expense_categories(id, name, color, icon)")
    .single();

  if (error) throw error;
  return data as Expense;
}

export async function updateExpense(
  id: string,
  payload: ExpenseUpdate,
  companyId?: string
) {
  const sanitized: ExpenseUpdate = {
    ...payload,
    ...(payload.value !== undefined
      ? { value: fromCents(toCents(payload.value)) }
      : {}),
  };

  let query = supabase.from("expenses").update(sanitized).eq("id", id);
  if (companyId) {
    query = query.eq("company_id", companyId);
  }

  const { data, error } = await query
    .select("*, expense_categories(id, name, color, icon)")
    .single();

  if (error) throw error;
  return data as Expense;
}

export async function deleteExpense(id: string, companyId?: string) {
  let query = supabase.from("expenses").delete().eq("id", id);
  if (companyId) {
    query = query.eq("company_id", companyId);
  }
  const { error } = await query;
  if (error) throw error;
}

// ─── Pure Aggregation Engine (single source of truth) ────────────────────────

function aggregateRange(
  unicos: Expense[],
  mensais: Expense[],
  range: PeriodRange
): {
  expenses: ExpenseWithOccurrences[];
  totalCents: number;
  recorrenteCents: number;
  unicoCents: number;
  categorySummary: CategorySummary[];
  monthlySummary: MonthlySummary[];
} {
  const monthBuckets: Record<
    string,
    { totalCents: number; recorrenteCents: number; unicoCents: number }
  > = {};

  for (const ym of range.months) {
    monthBuckets[ym] = { totalCents: 0, recorrenteCents: 0, unicoCents: 0 };
  }

  const categoryBuckets: Record<
    string,
    { category_id: string; category_name: string; color: string; cents: number }
  > = {};

  const addToCategory = (exp: Expense, cents: number) => {
    const cat = exp.expense_categories ?? null;
    const key = cat?.id ?? "sem-categoria";
    if (!categoryBuckets[key]) {
      categoryBuckets[key] = {
        category_id: key,
        category_name: cat?.name ?? "Sem Categoria",
        color: cat?.color ?? "#6B7280",
        cents: 0,
      };
    }
    categoryBuckets[key].cents += cents;
  };

  const periodExpenses: ExpenseWithOccurrences[] = [];
  let totalCents = 0;
  let recorrenteCents = 0;
  let unicoCents = 0;

  // 1. Gastos únicos dentro de [range.from, range.to]
  for (const exp of unicos) {
    if (exp.expense_date < range.from || exp.expense_date > range.to) continue;
    const ym = exp.expense_date.slice(0, 7);
    const cents = toCents(exp.value);
    if (monthBuckets[ym]) {
      monthBuckets[ym].totalCents += cents;
      monthBuckets[ym].unicoCents += cents;
    }
    totalCents += cents;
    unicoCents += cents;
    addToCategory(exp, cents);
    periodExpenses.push({
      ...exp,
      periodOccurrences: 1,
      periodTotal: fromCents(cents),
    });
  }

  // 2. Gastos mensais: incidem uma vez em cada mês M do intervalo onde expense_date <= fimEfetivo(M)
  for (const exp of mensais) {
    const unitCents = toCents(exp.value);
    let occurrences = 0;

    for (const ym of range.months) {
      const [y, m] = ym.split("-").map(Number);
      const monthEnd = getMonthBounds(y, m).to;
      const effectiveEnd = monthEnd < range.to ? monthEnd : range.to;

      if (exp.expense_date <= effectiveEnd) {
        monthBuckets[ym].totalCents += unitCents;
        monthBuckets[ym].recorrenteCents += unitCents;
        occurrences += 1;
      }
    }

    if (occurrences > 0) {
      const expPeriodCents = unitCents * occurrences;
      totalCents += expPeriodCents;
      recorrenteCents += expPeriodCents;
      addToCategory(exp, expPeriodCents);
      periodExpenses.push({
        ...exp,
        periodOccurrences: occurrences,
        periodTotal: fromCents(expPeriodCents),
      });
    }
  }

  periodExpenses.sort((a, b) => b.expense_date.localeCompare(a.expense_date));

  const monthlySummary: MonthlySummary[] = range.months.map((ym) => ({
    month: ym,
    total: fromCents(monthBuckets[ym].totalCents),
    recorrente: fromCents(monthBuckets[ym].recorrenteCents),
    unico: fromCents(monthBuckets[ym].unicoCents),
  }));

  const categorySummary: CategorySummary[] = Object.values(categoryBuckets)
    .filter((c) => c.cents > 0)
    .map((c) => ({
      category_id: c.category_id,
      category_name: c.category_name,
      color: c.color,
      total: fromCents(c.cents),
    }))
    .sort((a, b) => b.total - a.total);

  return {
    expenses: periodExpenses,
    totalCents,
    recorrenteCents,
    unicoCents,
    categorySummary,
    monthlySummary,
  };
}

// ─── Unified Period Snapshot (KPIs + Charts + Table from one source) ─────────

export async function getFinancialPeriodSnapshot(
  companyId: string,
  range: PeriodRange
): Promise<FinancialPeriodSnapshot> {
  const previousRange = getPreviousPeriodRange(range);

  // Para modo 1 mês, os gráficos temporais exibem os 6 meses encerrando no mês selecionado
  let chartRange: PeriodRange = range;
  if (range.isSingleMonth && range.refYear && range.refMonth) {
    const start6 = addMonths(range.refYear, range.refMonth, -5);
    const chartFrom = getMonthBounds(start6.year, start6.month).from;
    const chartTo = range.to;
    chartRange = {
      preset: "last_6_months",
      from: chartFrom,
      to: chartTo,
      label: `6 meses até ${range.label}`,
      months: enumerateMonthsInRange(chartFrom, chartTo),
      isSingleMonth: false,
    };
  }

  const earliestDate = [range.from, previousRange.from, chartRange.from].sort()[0];
  const latestDate = [range.to, previousRange.to, chartRange.to].sort().pop()!;

  const [unicoRes, mensalRes, totalComissoes] = await Promise.all([
    supabase
      .from("expenses")
      .select("*, expense_categories(id, name, color, icon)")
      .eq("company_id", companyId)
      .eq("recurrence", "unico")
      .gte("expense_date", earliestDate)
      .lte("expense_date", latestDate)
      .order("expense_date", { ascending: false }),
    supabase
      .from("expenses")
      .select("*, expense_categories(id, name, color, icon)")
      .eq("company_id", companyId)
      .eq("recurrence", "mensal")
      .lte("expense_date", latestDate)
      .order("expense_date", { ascending: false }),
    getTotalCommissions(companyId),
  ]);

  if (unicoRes.error) throw unicoRes.error;
  if (mensalRes.error) throw mensalRes.error;

  const unicos = (unicoRes.data ?? []) as Expense[];
  const mensais = (mensalRes.data ?? []) as Expense[];

  const currentAgg = aggregateRange(unicos, mensais, range);
  const previousAgg = aggregateRange(unicos, mensais, previousRange);
  const chartAgg =
    chartRange === range
      ? currentAgg
      : aggregateRange(unicos, mensais, chartRange);

  return {
    range,
    previousRange,
    expenses: currentAgg.expenses,
    totalDespesas: fromCents(currentAgg.totalCents),
    totalRecorrente: fromCents(currentAgg.recorrenteCents),
    totalUnico: fromCents(currentAgg.unicoCents),
    previousTotalDespesas: fromCents(previousAgg.totalCents),
    categorySummary: currentAgg.categorySummary,
    monthlySummary: chartAgg.monthlySummary,
    totalComissoes,
  };
}

// ─── Legacy-compatible Aggregations (using the same corrected engine) ────────

export async function getMonthlyTotals(
  companyId: string,
  months: number = 6,
  refYear?: number,
  refMonth?: number
): Promise<MonthlySummary[]> {
  const now = new Date();
  const endY = refYear ?? now.getFullYear();
  const endM = refMonth ?? now.getMonth() + 1;
  const start = addMonths(endY, endM, -(months - 1));
  const from = getMonthBounds(start.year, start.month).from;
  const to = getMonthBounds(endY, endM).to;

  const range: PeriodRange = {
    preset: "custom",
    from,
    to,
    label: `Últimos ${months} meses`,
    months: enumerateMonthsInRange(from, to),
    isSingleMonth: months === 1,
  };

  const [unicoRes, mensalRes] = await Promise.all([
    supabase
      .from("expenses")
      .select("*, expense_categories(id, name, color, icon)")
      .eq("company_id", companyId)
      .eq("recurrence", "unico")
      .gte("expense_date", from)
      .lte("expense_date", to),
    supabase
      .from("expenses")
      .select("*, expense_categories(id, name, color, icon)")
      .eq("company_id", companyId)
      .eq("recurrence", "mensal")
      .lte("expense_date", to),
  ]);

  if (unicoRes.error) throw unicoRes.error;
  if (mensalRes.error) throw mensalRes.error;

  return aggregateRange(
    (unicoRes.data ?? []) as Expense[],
    (mensalRes.data ?? []) as Expense[],
    range
  ).monthlySummary;
}

export async function getCategoryTotals(
  companyId: string,
  month: number,
  year: number
): Promise<CategorySummary[]> {
  const range = buildSingleMonthRange(year, month);
  const [unicoRes, mensalRes] = await Promise.all([
    supabase
      .from("expenses")
      .select("*, expense_categories(id, name, color, icon)")
      .eq("company_id", companyId)
      .eq("recurrence", "unico")
      .gte("expense_date", range.from)
      .lte("expense_date", range.to),
    supabase
      .from("expenses")
      .select("*, expense_categories(id, name, color, icon)")
      .eq("company_id", companyId)
      .eq("recurrence", "mensal")
      .lte("expense_date", range.to),
  ]);

  if (unicoRes.error) throw unicoRes.error;
  if (mensalRes.error) throw mensalRes.error;

  return aggregateRange(
    (unicoRes.data ?? []) as Expense[],
    (mensalRes.data ?? []) as Expense[],
    range
  ).categorySummary;
}

// ─── Commissions (Comissões dos Funcionários — exclui Dono/Admin) ────────────

type CustomerCommissionRow = {
  funcionario_id: string | null;
  pool_size: string | null;
  comissao_percentual?: number | string | null;
  price: number | string | null;
  profiles?:
    | {
        roles?: { name: string } | Array<{ name: string }> | null;
      }
    | Array<{
        roles?: { name: string } | Array<{ name: string }> | null;
      }>
    | null;
};

function extractAssignedRoleName(row: CustomerCommissionRow): string {
  const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
  const roles = profile?.roles;
  const roleObj = Array.isArray(roles) ? roles[0] : roles;
  return roleObj?.name?.toLowerCase() ?? "";
}

export function calculateCommissionForCustomer(
  price: number | string | null | undefined,
  poolSize: string | null | undefined,
  comissaoPercentual?: number | string | null
): number {
  const priceCents = toCents(price);
  if (priceCents <= 0) return 0;
  const pct = resolveCustomerCommissionPercent({
    comissaoPercentual,
    poolSize,
  });
  if (pct <= 0) return 0;
  return fromCents(Math.round((priceCents * pct) / 100));
}

export async function getTotalCommissions(companyId: string): Promise<number> {
  const { data: clientes, error } = await supabase
    .from("customers")
    .select(
      "funcionario_id, pool_size, comissao_percentual, price, profiles!customers_funcionario_id_fkey(roles(name))"
    )
    .eq("company_id", companyId)
    .not("funcionario_id", "is", null);

  if (error) throw error;

  let totalCents = 0;
  for (const row of (clientes ?? []) as unknown as CustomerCommissionRow[]) {
    // Apenas perfis com role Funcionario geram comissão a pagar (exclui Dono/Admin)
    if (extractAssignedRoleName(row) !== "funcionario") continue;

    const priceCents = toCents(row.price);
    if (priceCents <= 0) continue;

    const pct = resolveCustomerCommissionPercent({
      comissaoPercentual: row.comissao_percentual,
      poolSize: row.pool_size,
    });
    if (pct > 0) {
      totalCents += Math.round((priceCents * pct) / 100);
    }
  }

  return fromCents(totalCents);
}
