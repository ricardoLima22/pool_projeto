"use client";

import {
  Users,
  CheckCircle2,
  Clock,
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
  accentBorder: string;
  activeRing: string;
  iconBg: string;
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
      icon: <Users className="h-4 w-4 text-[#008080]" />,
      accentBorder: "border-slate-200",
      activeRing: "ring-2 ring-[#008080]/30 border-[#008080]",
      iconBg: "bg-teal-50",
      valueColor: "text-slate-800",
    },
    {
      id: "pago",
      label: "Pagos",
      value: summary.pagos,
      icon: <CheckCircle2 className="h-4 w-4 text-emerald-600" />,
      accentBorder: "border-emerald-200/80",
      activeRing: "ring-2 ring-emerald-500/30 border-emerald-500",
      iconBg: "bg-emerald-50",
      valueColor: "text-emerald-700",
    },
    {
      id: "vence_hoje",
      label: "Vencem hoje",
      value: summary.vencemHoje,
      icon: <CalendarClock className="h-4 w-4 text-amber-600" />,
      accentBorder: "border-amber-200/80",
      activeRing: "ring-2 ring-amber-500/30 border-amber-500",
      iconBg: "bg-amber-50",
      valueColor: "text-amber-700",
    },
    {
      id: "atrasado",
      label: "Atrasados",
      value: summary.atrasados,
      icon: <AlertTriangle className="h-4 w-4 text-red-600" />,
      accentBorder: "border-red-200/80",
      activeRing: "ring-2 ring-red-500/30 border-red-500",
      iconBg: "bg-red-50",
      valueColor: "text-red-700",
    },
    {
      id: "pendente",
      label: "Pendentes",
      value: summary.pendentes,
      icon: <Clock className="h-4 w-4 text-slate-600" />,
      accentBorder: "border-slate-200",
      activeRing: "ring-2 ring-slate-400/40 border-slate-500",
      iconBg: "bg-slate-100",
      valueColor: "text-slate-700",
    },
  ];

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {cards.map((card, index) => {
          const isActive = activeFilter === card.id;
          // No layout 2 colunas do mobile, faz o primeiro card ("Total de clientes") ocupar a largura total
          const mobileSpan = index === 0 ? "col-span-2 sm:col-span-1" : "";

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
              className={`bg-white rounded-xl p-3 sm:p-3.5 border text-left shadow-xs transition-all hover:shadow-sm active:scale-[0.99] min-w-0 ${mobileSpan} ${
                isActive ? card.activeRing : card.accentBorder
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[11px] font-semibold text-slate-500 truncate">
                  {card.label}
                </span>
                <span className={`p-1.5 rounded-lg shrink-0 ${card.iconBg}`}>
                  {card.icon}
                </span>
              </div>
              {loading ? (
                <div className="h-7 w-10 bg-slate-100 rounded animate-pulse" />
              ) : (
                <p
                  className={`text-xl sm:text-2xl font-bold tracking-tight leading-none ${card.valueColor}`}
                >
                  {card.value}
                </p>
              )}
            </button>
          );
        })}
      </div>

      {!loading && summary.semVencimento > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/90 text-xs text-slate-600">
          <span>
            <strong className="text-slate-800">{summary.semVencimento}</strong>{" "}
            {summary.semVencimento === 1
              ? "cliente está sem dia de pagamento definido e não entra nos indicadores acima."
              : "clientes estão sem dia de pagamento definido e não entram nos indicadores acima."}
          </span>
          <button
            type="button"
            onClick={() =>
              onSelectFilter(
                activeFilter === "sem_vencimento" ? "todos" : "sem_vencimento"
              )
            }
            className={`px-2.5 py-1 rounded-lg font-semibold transition-colors shrink-0 border ${
              activeFilter === "sem_vencimento"
                ? "bg-slate-800 text-white border-slate-800"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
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
