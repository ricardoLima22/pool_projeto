"use client";

import { useState } from "react";
import {
  Tooltip,
  Legend,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  BarChart,
  Bar,
  ResponsiveContainer,
} from "recharts";
import {
  MonthlySummary,
  CategorySummary,
  formatBRL,
} from "@/services/financial";

type Props = {
  monthlySummary: MonthlySummary[];
  categorySummary: CategorySummary[];
  totalDespesas: number;
  totalComissoes?: number;
  isSingleMonth: boolean;
  periodLabel: string;
  loading?: boolean;
};

// ─── Formatadores ─────────────────────────────────────────────────────────────

function shortBRL(v: number) {
  if (!Number.isFinite(v) || v === 0) return "R$0";
  const abs = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (abs < 1000) return `${sign}R$${Math.round(abs)}`;
  if (abs < 10000) {
    return `${sign}R$${(abs / 1000).toFixed(1).replace(".", ",")}k`;
  }
  return `${sign}R$${Math.round(abs / 1000)}k`;
}

function formatMonthLabel(yyyymm: string) {
  const [y, m] = yyyymm.split("-");
  const months = [
    "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
    "Jul", "Ago", "Set", "Out", "Nov", "Dez",
  ];
  const idx = parseInt(m, 10) - 1;
  return `${months[idx] ?? m}/${y.slice(2)}`;
}

// ─── Estilos reutilizáveis (tokens CSS → inline para recharts) ────────────────

const axisTick = { fill: "hsl(200 10% 50%)", fontSize: 11 };
const tooltipStyle: React.CSSProperties = {
  background: "hsl(0 0% 100%)",
  border: "1px solid hsl(200 20% 90%)",
  borderRadius: 12,
  fontSize: 12,
  color: "hsl(200 50% 10%)",
  boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
};
const gridStroke = "hsl(200 20% 90%)";

// ─── Skeleton ─────────────────────────────────────────────────────────────────

function SkeletonChart() {
  return (
    <div className="bg-card border border-border rounded-2xl p-5 shadow-sm animate-pulse">
      <div className="h-4 bg-muted rounded w-1/3 mb-4" />
      <div className="h-52 bg-muted rounded-xl" />
    </div>
  );
}

// ─── Empty Chart ──────────────────────────────────────────────────────────────

function EmptyChart({ message = "Sem dados no período." }: { message?: string }) {
  return (
    <div className="h-[240px] flex items-center justify-center text-sm text-muted-foreground text-center px-4">
      {message}
    </div>
  );
}

// ─── Chart Card ───────────────────────────────────────────────────────────────

function ChartCard({
  title,
  subtitle,
  action,
  footer,
  className = "",
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col min-w-0 ${className}`}
    >
      <div className="flex items-start justify-between gap-2 flex-wrap mb-4">
        <div className="min-w-0">
          <h3 className="font-semibold text-card-foreground text-sm">
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs text-muted-foreground mt-0.5 truncate">
              {subtitle}
            </p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className="flex-1 min-w-0">{children}</div>
      {footer && (
        <div className="mt-4 pt-3 border-t border-border/60">{footer}</div>
      )}
    </div>
  );
}

// ─── Custom Tooltip for Line/Bar ──────────────────────────────────────────────

const CustomTooltip = ({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name: string; value: number; color?: string; fill?: string }>;
  label?: string;
}) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={tooltipStyle} className="px-3 py-2 max-w-[220px]">
      {label && (
        <p className="text-xs font-medium text-muted-foreground mb-1">{label}</p>
      )}
      <div className="space-y-0.5">
        {payload.map((p, i) => (
          <p
            key={i}
            className="text-xs sm:text-sm font-semibold flex items-center justify-between gap-3"
            style={{ color: p.color ?? p.fill }}
          >
            <span className="truncate">{p.name}:</span>
            <span className="whitespace-nowrap">{formatBRL(Number(p.value) || 0)}</span>
          </p>
        ))}
      </div>
    </div>
  );
};

// ─── Main Dashboard ───────────────────────────────────────────────────────────

export function ExpenseDashboard({
  monthlySummary,
  categorySummary,
  totalDespesas,
  totalComissoes = 0,
  isSingleMonth,
  periodLabel,
  loading,
}: Props) {
  const [includeCommissions, setIncludeCommissions] = useState(false);

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SkeletonChart />
        <SkeletonChart />
        <SkeletonChart />
      </div>
    );
  }

  // ── 1. Distribuição por Categoria (barras horizontais ordenadas) ──────────
  const showCommissionsInDist =
    isSingleMonth && includeCommissions && totalComissoes > 0;

  const rawDistData = categorySummary.map((c) => ({
    id: c.category_id,
    name: c.category_name,
    value: c.total,
    color: c.color,
  }));

  if (showCommissionsInDist) {
    rawDistData.push({
      id: "__comissoes__",
      name: "Comissões (Funcionários)",
      value: totalComissoes,
      color: "#4f46e5",
    });
  }

  rawDistData.sort((a, b) => b.value - a.value);

  const distTotal = rawDistData.reduce((s, item) => s + item.value, 0);
  const maxItemValue = rawDistData.length > 0 ? rawDistData[0].value : 0;
  const distData = rawDistData.map((d) => ({
    ...d,
    percent: distTotal > 0 ? (d.value / distTotal) * 100 : 0,
    barWidth: maxItemValue > 0 ? (d.value / maxItemValue) * 100 : 0,
  }));

  // ── 2. Evolução Mensal (série contínua com meses zerados) ─────────────────
  const lineData = monthlySummary.map((m) => ({
    label: formatMonthLabel(m.month),
    total: m.total,
    Recorrente: m.recorrente,
    Único: m.unico,
  }));

  const hasAnyMonthlyMovement = monthlySummary.some((m) => m.total > 0);
  const lineSubtitle = isSingleMonth
    ? `6 meses até ${periodLabel}`
    : `${periodLabel} (${monthlySummary.length} ${
        monthlySummary.length === 1 ? "mês" : "meses"
      })`;

  // ── 3. Recorrente × Único (meses contínuos do período ou últimos 4 no modo mensal)
  const barSource = isSingleMonth
    ? monthlySummary.slice(-4)
    : monthlySummary;

  const barData = barSource.map((m) => ({
    label: formatMonthLabel(m.month),
    Recorrente: m.recorrente,
    Único: m.unico,
  }));

  const barSubtitle = isSingleMonth
    ? `Últimos ${barData.length} meses até ${periodLabel}`
    : periodLabel;

  return (
    <div className="space-y-5">
      {/* Linha 1: Evolução (largura maior) + Distribuição por Categoria */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* ── Gráfico 1: Linha — Evolução Mensal ────────────────────────── */}
        <ChartCard
          title="Evolução de Despesas"
          subtitle={lineSubtitle}
          className="lg:col-span-7"
        >
          {lineData.length === 0 || !hasAnyMonthlyMovement ? (
            <EmptyChart message="Nenhuma despesa registrada nesta janela." />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <LineChart
                data={lineData}
                margin={{ top: 8, right: 8, left: -4, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis
                  dataKey="label"
                  tick={axisTick}
                  stroke={gridStroke}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={14}
                />
                <YAxis
                  tickFormatter={shortBRL}
                  tick={axisTick}
                  stroke={gridStroke}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <Tooltip content={<CustomTooltip />} />
                <Legend
                  iconType="circle"
                  wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                  formatter={(value) => (
                    <span className="text-xs text-card-foreground">{value}</span>
                  )}
                />
                <Line
                  type="monotone"
                  dataKey="total"
                  stroke="hsl(187 80% 42%)"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "hsl(187 80% 42%)" }}
                  activeDot={{ r: 6 }}
                  name="Total Despesas"
                />
                <Line
                  type="monotone"
                  dataKey="Recorrente"
                  stroke="#a855f7"
                  strokeWidth={2}
                  strokeDasharray="4 2"
                  dot={{ r: 3, fill: "#a855f7" }}
                  name="Recorrente"
                />
                <Line
                  type="monotone"
                  dataKey="Único"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#f59e0b" }}
                  name="Único"
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* ── Gráfico 2: Barras Horizontais — Despesas por Categoria ────── */}
        <ChartCard
          title={
            showCommissionsInDist
              ? "Distribuição de Saídas"
              : "Despesas por Categoria"
          }
          subtitle={periodLabel}
          className="lg:col-span-5"
          action={
            isSingleMonth && totalComissoes > 0 ? (
              <button
                type="button"
                onClick={() => setIncludeCommissions((prev) => !prev)}
                className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border transition-colors ${
                  includeCommissions
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-muted/60 text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                {includeCommissions ? "Com comissões" : "+ Comissões"}
              </button>
            ) : null
          }
          footer={
            distData.length > 0 ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground font-medium">
                  {showCommissionsInDist
                    ? "Total (Despesas + Comissões)"
                    : "Total de Despesas no Período"}
                </span>
                <span className="font-bold text-card-foreground shrink-0 whitespace-nowrap">
                  {formatBRL(showCommissionsInDist ? distTotal : totalDespesas)}
                </span>
              </div>
            ) : undefined
          }
        >
          {distData.length === 0 ? (
            <EmptyChart message="Sem despesas categorizadas no período." />
          ) : (
            <div className="space-y-3.5 max-h-[260px] overflow-y-auto pr-1">
              {distData.map((item) => (
                <div key={item.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="font-semibold text-card-foreground truncate">
                        {item.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                      <span className="font-bold text-card-foreground">
                        {formatBRL(item.value)}
                      </span>
                      <span className="text-muted-foreground w-11 text-right">
                        {item.percent.toFixed(1).replace(".", ",")}%
                      </span>
                    </div>
                  </div>
                  <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(item.barWidth, 2)}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </ChartCard>
      </div>

      {/* Linha 2: Gráfico de Barras — Recorrente × Único */}
      <ChartCard title="Recorrente × Único" subtitle={barSubtitle}>
        {barData.length === 0 || !hasAnyMonthlyMovement ? (
          <EmptyChart message="Nenhuma despesa registrada nesta janela." />
        ) : (
          <ResponsiveContainer width="100%" height={240}>
            <BarChart
              data={barData}
              margin={{ top: 8, right: 8, left: -4, bottom: 5 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke={gridStroke}
                vertical={false}
              />
              <XAxis
                dataKey="label"
                tick={axisTick}
                stroke={gridStroke}
                axisLine={false}
                tickLine={false}
                minTickGap={14}
              />
              <YAxis
                tickFormatter={shortBRL}
                tick={axisTick}
                stroke={gridStroke}
                axisLine={false}
                tickLine={false}
                width={48}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend
                iconType="circle"
                wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                formatter={(value) => (
                  <span className="text-xs text-card-foreground">{value}</span>
                )}
              />
              <Bar
                dataKey="Recorrente"
                fill="#a855f7"
                radius={[6, 6, 0, 0]}
                maxBarSize={36}
              />
              <Bar
                dataKey="Único"
                fill="#f59e0b"
                radius={[6, 6, 0, 0]}
                maxBarSize={36}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </ChartCard>
    </div>
  );
}
