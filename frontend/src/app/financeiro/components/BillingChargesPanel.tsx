"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  buildMonthlyPaymentItems,
  cancelCustomerPayment,
  confirmCustomerPayment,
  CustomerPaymentViewItem,
  fetchMonthlyPayments,
  formatBRL,
  formatDateBR,
  formatPeriodoLabel,
  getBrazilTodayString,
  MonthlyPaymentsResponse,
  PaymentChargeTypeFilter,
  PaymentStatus,
} from "@/services/payments";
import { ConfirmPaymentModal } from "@/app/pagamentos/components/ConfirmPaymentModal";
import { CancelPaymentModal } from "@/app/pagamentos/components/CancelPaymentModal";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  HelpCircle,
  RefreshCw,
  RotateCcw,
  Search,
} from "lucide-react";
import { toast } from "sonner";

type Props = {
  /** Competência mensal (YYYY-MM) exibida na aba Cobranças do Financeiro */
  periodo: string;
};

const STATUS_BADGE: Record<
  PaymentStatus,
  { label: string; className: string; icon: React.ReactNode }
> = {
  pago: {
    label: "Pago",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: <CheckCircle2 className="h-3 w-3 shrink-0" />,
  },
  atrasado: {
    label: "Atrasado",
    className: "bg-red-50 text-red-700 border-red-200",
    icon: <AlertTriangle className="h-3 w-3 shrink-0" />,
  },
  vence_hoje: {
    label: "Vence hoje",
    className: "bg-amber-50 text-amber-800 border-amber-200",
    icon: <CalendarClock className="h-3 w-3 shrink-0" />,
  },
  pendente: {
    label: "Pendente",
    className: "bg-slate-100 text-slate-700 border-slate-200",
    icon: <Clock className="h-3 w-3 shrink-0" />,
  },
  sem_vencimento: {
    label: "Sem vencimento",
    className: "bg-slate-50 text-slate-500 border-slate-200",
    icon: <HelpCircle className="h-3 w-3 shrink-0" />,
  },
};

export function BillingChargesPanel({ periodo }: Props) {
  const [payload, setPayload] = useState<MonthlyPaymentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] =
    useState<PaymentChargeTypeFilter>("todos");
  const [search, setSearch] = useState("");
  const [confirmTarget, setConfirmTarget] =
    useState<CustomerPaymentViewItem | null>(null);
  const [cancelTarget, setCancelTarget] =
    useState<CustomerPaymentViewItem | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchMonthlyPayments(periodo);
      setPayload(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível carregar as cobranças do período."
      );
    } finally {
      setLoading(false);
    }
  }, [periodo]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const items = useMemo(
    () => (payload ? buildMonthlyPaymentItems(payload) : []),
    [payload]
  );

  // Totais sem dupla contagem (cada lançamento contado exatamente uma vez)
  const totals = useMemo(() => {
    let propCount = 0;
    let propTotalCents = 0;
    let monthlyCount = 0;
    let monthlyTotalCents = 0;
    let receivedCents = 0;

    for (const item of items) {
      const cents = Math.round((Number(item.chargeAmount) || 0) * 100);
      if (item.chargeType === "proporcional") {
        propCount += 1;
        propTotalCents += cents;
      } else {
        monthlyCount += 1;
        monthlyTotalCents += cents;
      }
      if (item.status === "pago") {
        receivedCents += cents;
      }
    }

    return {
      propCount,
      propTotal: propTotalCents / 100,
      monthlyCount,
      monthlyTotal: monthlyTotalCents / 100,
      receivedTotal: receivedCents / 100,
    };
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchType =
        typeFilter === "todos" || item.chargeType === typeFilter;
      const matchSearch =
        !q || item.customer.name.toLowerCase().includes(q);
      return matchType && matchSearch;
    });
  }, [items, typeFilter, search]);

  const handleConfirm = async (params: {
    customerId: string;
    periodoReferencia: string;
    dataPagamento: string;
    observacao: string;
    paymentId?: string | null;
  }) => {
    await confirmCustomerPayment(params);
    setConfirmTarget(null);
    toast.success("Pagamento confirmado com sucesso!");
    await loadData();
  };

  const handleCancel = async (params: {
    paymentId: string;
    motivoCancelamento: string;
  }) => {
    await cancelCustomerPayment(params);
    setCancelTarget(null);
    toast.success("Confirmação estornada.");
    await loadData();
  };

  return (
    <div className="space-y-4">
      {/* Resumo separado: 1ª Cobrança Proporcional × Mensalidades × Recebido */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="bg-white rounded-2xl border border-teal-200/80 p-3.5 shadow-xs">
          <p className="text-xs font-medium text-slate-500">
            1ª Cobrança Proporcional ({totals.propCount})
          </p>
          <p className="text-lg sm:text-xl font-semibold text-[#008080] tabular-nums mt-1">
            {formatBRL(totals.propTotal) || "R$ 0,00"}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Competência {formatPeriodoLabel(periodo)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 shadow-xs">
          <p className="text-xs font-medium text-slate-500">
            Mensalidades ({totals.monthlyCount})
          </p>
          <p className="text-lg sm:text-xl font-semibold text-slate-900 tabular-nums mt-1">
            {formatBRL(totals.monthlyTotal) || "R$ 0,00"}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Lançamentos independentes do proporcional
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-emerald-200/80 p-3.5 shadow-xs">
          <p className="text-xs font-medium text-slate-500">
            Recebido no Período
          </p>
          <p className="text-lg sm:text-xl font-semibold text-emerald-700 tabular-nums mt-1">
            {formatBRL(totals.receivedTotal) || "R$ 0,00"}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Apenas cobranças confirmadas manualmente
          </p>
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#008080]"
          />
        </div>
        <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1 shrink-0">
          {(
            [
              { id: "todos", label: "Todas" },
              { id: "proporcional", label: "Proporcional" },
              { id: "mensalidade", label: "Mensalidades" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTypeFilter(opt.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                typeFilter === opt.id
                  ? "bg-[#008080] text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center justify-between gap-2 text-xs text-red-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 text-white font-semibold cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            Recarregar
          </button>
        </div>
      )}

      {/* Lista de cobranças */}
      {loading ? (
        <div className="space-y-2.5 animate-pulse">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-20 bg-white rounded-xl border border-slate-200/80"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-sm text-slate-500">
          Nenhuma cobrança encontrada para os filtros selecionados.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const badge = STATUS_BADGE[item.status];
            const isProp = item.chargeType === "proporcional";
            return (
              <div
                key={item.itemKey}
                className={`bg-white rounded-xl border p-3.5 sm:p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isProp ? "border-l-4 border-l-[#008080] border-slate-200/90" : "border-slate-200/90"
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-bold text-slate-800 text-sm truncate">
                      {item.customer.name}
                    </p>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        isProp
                          ? "bg-teal-50 text-[#008080] border-teal-200"
                          : "bg-slate-50 text-slate-600 border-slate-200"
                      }`}
                    >
                      {isProp ? "Primeira cobrança proporcional" : "Mensalidade"}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.className}`}
                    >
                      {badge.icon}
                      {badge.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      {isProp && item.periodoInicio && item.periodoFim ? (
                        <>
                          Período:{" "}
                          <strong className="text-slate-800">
                            {formatDateBR(item.periodoInicio).slice(0, 5)} a{" "}
                            {formatDateBR(item.periodoFim)}
                          </strong>
                          {item.diasProporcionais
                            ? ` (${item.diasProporcionais} dias)`
                            : ""}
                        </>
                      ) : (
                        <>
                          Competência:{" "}
                          <strong className="text-slate-800">
                            {formatPeriodoLabel(item.periodoReferencia)}
                          </strong>
                          {item.dueDate
                            ? ` • Venc. ${formatDateBR(item.dueDate)}`
                            : ""}
                        </>
                      )}
                    </span>

                    {item.activePayment?.data_pagamento && (
                      <span className="text-emerald-700 font-medium">
                        Confirmado em{" "}
                        {formatDateBR(item.activePayment.data_pagamento)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                  <div className="text-left sm:text-right">
                    <p className="font-bold text-slate-900 text-sm sm:text-base tabular-nums">
                      {formatBRL(item.chargeAmount) || "—"}
                    </p>
                    {item.commissionPercent > 0 && item.commissionValue > 0 && (
                      <p className="text-[11px] text-slate-500">
                        Comissão {item.commissionPercent}%:{" "}
                        {formatBRL(item.commissionValue)}
                      </p>
                    )}
                  </div>

                  {item.status !== "pago" ? (
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-[#2ECC71] hover:bg-[#27ae60] transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Confirmar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCancelTarget(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 border border-slate-200 hover:border-red-300 hover:text-red-600 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Estornar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {confirmTarget && (
        <ConfirmPaymentModal
          key={`fin-confirm-${confirmTarget.itemKey}`}
          item={confirmTarget}
          defaultDate={payload?.today || getBrazilTodayString()}
          onClose={() => setConfirmTarget(null)}
          onConfirm={handleConfirm}
        />
      )}

      {cancelTarget && (
        <CancelPaymentModal
          key={`fin-cancel-${cancelTarget.activePayment?.id || cancelTarget.itemKey}`}
          item={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onConfirmCancel={handleCancel}
        />
      )}
    </div>
  );
}
