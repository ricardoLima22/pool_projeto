"use client";

import {
  Users,
  CheckCircle2,
  AlertTriangle,
  CalendarClock,
} from "lucide-react";
import {
  PaymentStatusFilter,
  PaymentSummaryIndicators,
} from "@/services/payments";

type Props = {
  summary: PaymentSummaryIndicators;
  activeFilter: PaymentStatusFilter;
  onSelectFilter: (filter: PaymentStatusFilter) => void;
  loading?: boolean;
};

type CardDef = {
  id: PaymentStatusFilter;
  label: string;
  value: number;
  icon: React.ReactNode;
  activeClass: string;
  valueColor: string;
};

export function PaymentSummaryCards({
  summary,
  activeFilter,
  onSelectFilter,
  loading,
}: Props) {
  const cards: CardDef[] = [
    {
      id: "todos",
      label: "Total de clientes",
      value: summary.totalAcompanhados,
      icon: (
        <Users
          className="h-4 w-4 text-slate-400 shrink-0"
          strokeWidth={1.75}
        />
      ),
      activeClass: "border-[#008080]/50 bg-[#008080]/[0.03]",
      valueColor: "text-slate-900",
    },
    {
      id: "pago",
      label: "Pagos",
      value: summary.pagos,
      icon: (
        <CheckCircle2
          className="h-4 w-4 text-[#008080] shrink-0"
          strokeWidth={1.75}
        />
      ),
      activeClass: "border-[#008080]/50 bg-[#008080]/[0.03]",
      valueColor: summary.pagos > 0 ? "text-[#008080]" : "text-slate-900",
    },
    {
      id: "vence_hoje",
      label: "Vencem hoje",
      value: summary.vencemHoje,
      icon: (
        <CalendarClock
          className="h-4 w-4 text-slate-400 shrink-0"
          strokeWidth={1.75}
        />
      ),
      activeClass: "border-[#008080]/50 bg-[#008080]/[0.03]",
      valueColor: "text-slate-900",
    },
    {
      id: "atrasado",
      label: "Atrasados",
      value: summary.atrasados,
      icon: (
        <AlertTriangle
          className={`h-4 w-4 shrink-0 ${
            summary.atrasados > 0 ? "text-red-500/80" : "text-slate-400"
          }`}
          strokeWidth={1.75}
        />
      ),
      activeClass: "border-[#008080]/50 bg-[#008080]/[0.03]",
      valueColor: summary.atrasados > 0 ? "text-red-600" : "text-slate-900",
    },
  ];

  return (
    <div className="space-y-2.5 animate-fade-in">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {cards.map((card) => {
          const isActive = activeFilter === card.id;

          return (
            <button
              key={card.id}
              type="button"
              onClick={() =>
                onSelectFilter(
                  isActive && card.id !== "todos" ? "todos" : card.id
                )
              }
              aria-pressed={isActive}
              className={`rounded-2xl px-3.5 py-3 sm:px-4 sm:py-3.5 border text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xs active:scale-[0.98] min-w-0 cursor-pointer ${
                isActive
                  ? card.activeClass
                  : "bg-white border-slate-200/75 hover:border-[#008080]/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-xs font-medium text-slate-500 truncate">
                  {card.label}
                </span>
                {card.icon}
              </div>
              {loading ? (
                <div className="h-7 w-10 bg-slate-100 rounded animate-pulse" />
              ) : (
                <p
                  className={`text-2xl font-semibold tracking-tight tabular-nums leading-none ${card.valueColor}`}
                >
                  {card.value}
                </p>
              )}
            </button>
          );
        })}
      </div>

      {!loading && summary.semVencimento > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-white/80 border border-slate-200/75 text-xs text-slate-500">
          <span>
            <strong className="font-semibold text-slate-800">
              {summary.semVencimento}
            </strong>{" "}
            {summary.semVencimento === 1
              ? "cliente sem dia de pagamento definido."
              : "clientes sem dia de pagamento definido."}
          </span>
          <button
            type="button"
            onClick={() =>
              onSelectFilter(
                activeFilter === "sem_vencimento" ? "todos" : "sem_vencimento"
              )
            }
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors shrink-0 border cursor-pointer ${
              activeFilter === "sem_vencimento"
                ? "bg-slate-800 text-white border-slate-800"
                : "bg-slate-50 text-slate-700 border-slate-200/80 hover:bg-slate-100"
            }`}
          >
            {activeFilter === "sem_vencimento"
              ? "Mostrar todos"
              : "Ver sem dia definido"}
          </button>
        </div>
      )}
    </div>
  );
}
