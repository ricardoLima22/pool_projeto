"use client";

import {
  RefreshCw,
  ArrowDownRight,
  DollarSign,
  Wallet,
  Receipt,
} from "lucide-react";
import { formatBRL } from "@/services/financial";

type Props = {
  totalDespesas: number;
  totalRecorrente: number;
  totalUnico: number;
  previousTotalDespesas: number;
  totalComissoes?: number;
  isSingleMonth: boolean;
  loading?: boolean;
};

// ─── Skeleton ─────────────────────────────────────────────────────────────────

function SkeletonCard() {
  return (
    <div className="bg-white border border-slate-200/75 rounded-2xl p-3.5 sm:p-4 animate-pulse">
      <div className="flex items-start justify-between mb-2.5 sm:mb-3">
        <div className="h-3.5 bg-slate-100 rounded w-1/2" />
        <div className="h-4 w-4 bg-slate-100 rounded" />
      </div>
      <div className="h-6 sm:h-7 bg-slate-100 rounded w-3/4" />
      <div className="h-3 bg-slate-100 rounded w-2/3 mt-2" />
    </div>
  );
}

// ─── KPI Card ─────────────────────────────────────────────────────────────────

function KpiCard({
  icon,
  label,
  value,
  hint,
  hintClass = "text-slate-400",
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint: string;
  hintClass?: string;
}) {
  return (
    <div className="bg-white border border-slate-200/75 rounded-2xl p-3.5 sm:p-4 min-w-0 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:border-[#008080]/30 hover:shadow-xs">
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <p className="text-xs font-medium text-slate-500 leading-tight line-clamp-2 sm:truncate">
          {label}
        </p>
        {icon}
      </div>
      <p
        className="text-base sm:text-2xl font-semibold tracking-tight tabular-nums text-slate-900 truncate"
        title={value}
      >
        {value}
      </p>
      <p className={`text-[11px] sm:text-xs mt-1.5 leading-snug ${hintClass}`}>
        {hint}
      </p>
    </div>
  );
}

// ─── Helper: variação percentual segura ───────────────────────────────────────

function getDeltaInfo(
  current: number,
  previous: number,
  isSingleMonth: boolean
): { text: string; className: string } {
  const refLabel = isSingleMonth ? "vs mês anterior" : "vs período anterior";

  if (previous <= 0) {
    if (current <= 0) {
      return { text: "Sem despesas no período", className: "text-slate-400" };
    }
    return {
      text: `Sem base ${isSingleMonth ? "no mês anterior" : "no período anterior"}`,
      className: "text-slate-400",
    };
  }

  const diff = current - previous;
  const pct = (diff / previous) * 100;

  if (Math.abs(pct) < 0.05) {
    return { text: `Estável (0%) ${refLabel}`, className: "text-slate-400" };
  }

  const sign = pct > 0 ? "+" : "";
  const formattedPct = `${sign}${pct.toFixed(1).replace(".", ",")}%`;
  return {
    text: `${formattedPct} ${refLabel} (${formatBRL(previous)})`,
    className: pct > 0 ? "text-red-600/80 font-medium" : "text-[#008080] font-medium",
  };
}

// ─── Export ───────────────────────────────────────────────────────────────────

export function ExpenseSummaryCards({
  totalDespesas,
  totalRecorrente,
  totalUnico,
  previousTotalDespesas,
  totalComissoes = 0,
  isSingleMonth,
  loading,
}: Props) {
  if (loading) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {[...Array(4)].map((_, i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
    );
  }

  const delta = getDeltaInfo(totalDespesas, previousTotalDespesas, isSingleMonth);
  const pctRecorrente =
    totalDespesas > 0 ? Math.round((totalRecorrente / totalDespesas) * 100) : 0;
  const pctUnico =
    totalDespesas > 0 ? Math.round((totalUnico / totalDespesas) * 100) : 0;

  // Modo multi-mês: não soma 1 mês de comissões (snapshot atual) com N meses de despesas
  if (!isSingleMonth) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 animate-fade-in">
        <KpiCard
          icon={<DollarSign className="h-4 w-4 text-[#008080] shrink-0" strokeWidth={1.75} />}
          label="Despesas no Período"
          value={formatBRL(totalDespesas)}
          hint={delta.text}
          hintClass={delta.className}
        />

        <KpiCard
          icon={<RefreshCw className="h-4 w-4 text-slate-400 shrink-0" strokeWidth={1.75} />}
          label="Gastos Recorrentes"
          value={formatBRL(totalRecorrente)}
          hint={`${pctRecorrente}% das despesas no período`}
        />

        <KpiCard
          icon={<Receipt className="h-4 w-4 text-slate-400 shrink-0" strokeWidth={1.75} />}
          label="Gastos Únicos"
          value={formatBRL(totalUnico)}
          hint={`${pctUnico}% das despesas no período`}
        />

        <KpiCard
          icon={<Wallet className="h-4 w-4 text-[#008080] shrink-0" strokeWidth={1.75} />}
          label="Comissões / Mês (Atual)"
          value={formatBRL(totalComissoes)}
          hint="Base mensal de funcionários (não acumulada)"
        />
      </div>
    );
  }

  // Modo mês único: Total de Saídas = Despesas do Mês + Comissões Mensais
  const totalSaidas = Math.round((totalDespesas + totalComissoes) * 100) / 100;

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 animate-fade-in">
      {/* 1. Total Geral de Saídas (Despesas + Comissões) */}
      <KpiCard
        icon={<DollarSign className="h-4 w-4 text-[#008080] shrink-0" strokeWidth={1.75} />}
        label="Total de Saídas"
        value={formatBRL(totalSaidas)}
        hint={
          totalComissoes > 0
            ? `Despesas (${Math.round((totalDespesas / (totalSaidas || 1)) * 100)}%) + Comissões`
            : delta.text
        }
        hintClass={totalComissoes > 0 ? "text-slate-400" : delta.className}
      />

      {/* 2. Comissões a Pagar (apenas funcionários) */}
      <KpiCard
        icon={<Wallet className="h-4 w-4 text-[#008080] shrink-0" strokeWidth={1.75} />}
        label="Comissões a Pagar"
        value={formatBRL(totalComissoes)}
        hint="Funcionários ativos (carteira atual)"
      />

      {/* 3. Despesas Lançadas com variação vs mês anterior sempre visível */}
      <KpiCard
        icon={<ArrowDownRight className="h-4 w-4 text-slate-400 shrink-0" strokeWidth={1.75} />}
        label="Despesas Lançadas"
        value={formatBRL(totalDespesas)}
        hint={delta.text}
        hintClass={delta.className}
      />

      {/* 4. Gastos Recorrentes × Únicos */}
      <KpiCard
        icon={<RefreshCw className="h-4 w-4 text-slate-400 shrink-0" strokeWidth={1.75} />}
        label="Gastos Recorrentes"
        value={formatBRL(totalRecorrente)}
        hint={`${pctRecorrente}% fixos · Únicos: ${formatBRL(totalUnico)}`}
      />
    </div>
  );
}
