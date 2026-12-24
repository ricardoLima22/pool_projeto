"use client";

import { useState, useEffect } from "react";
import { CheckCircle2, X, Calendar } from "lucide-react";
import {
  CustomerPaymentViewItem,
  formatBRL,
  formatDateBR,
  formatPeriodoLabel,
} from "@/services/payments";

type Props = {
  item: CustomerPaymentViewItem;
  defaultDate: string;
  onClose: () => void;
  onConfirm: (params: {
    customerId: string;
    periodoReferencia: string;
    dataPagamento: string;
    observacao: string;
    paymentId?: string | null;
  }) => Promise<void>;
};

export function ConfirmPaymentModal({
  item,
  defaultDate,
  onClose,
  onConfirm,
}: Props) {
  const [dataPagamento, setDataPagamento] = useState(defaultDate);
  const [observacao, setObservacao] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [submitting, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!dataPagamento) {
      setErrorMsg("Informe a data em que o pagamento foi realizado.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onConfirm({
        customerId: item.customer.id,
        periodoReferencia: item.periodoReferencia,
        dataPagamento,
        observacao: observacao.trim(),
        paymentId: item.pendingPayment?.id ?? null,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao confirmar pagamento."
      );
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => !submitting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-payment-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-200 rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-xl p-4 sm:p-5"
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="p-2 rounded-xl bg-emerald-50 text-emerald-600 shrink-0">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="confirm-payment-title"
                className="font-bold text-slate-800 text-base leading-tight"
              >
                {item.chargeType === "proporcional"
                  ? "Confirmar 1ª cobrança inicial"
                  : "Confirmar mensalidade"}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {item.chargeType === "proporcional" &&
                item.periodoInicio &&
                item.periodoFim
                  ? `Proporcional • ${formatDateBR(item.periodoInicio).slice(0, 5)} a ${formatDateBR(item.periodoFim)}`
                  : formatPeriodoLabel(item.periodoReferencia)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fechar"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Resumo do cliente e período */}
        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 mb-4 space-y-1 text-xs">
          <p className="font-bold text-slate-800 text-sm">
            {item.customer.name}
          </p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-slate-600">
            <span>
              Período:{" "}
              <strong className="text-slate-800">
                {formatPeriodoLabel(item.periodoReferencia)}
              </strong>
            </span>
            {item.dueDate && (
              <span>
                Vencimento:{" "}
                <strong className="text-slate-800">
                  {formatDateBR(item.dueDate)}
                </strong>
              </span>
            )}
            {item.chargeAmount != null && (
              <span>
                {item.chargeType === "proporcional"
                  ? "Valor inicial:"
                  : "Mensalidade:"}{" "}
                <strong className="text-slate-800">
                  {formatBRL(item.chargeAmount)}
                </strong>
              </span>
            )}
            {item.payoutDate && item.commissionValue > 0 && (
              <span>
                Comissão ({item.commissionPercent}%):{" "}
                <strong className="text-slate-800">
                  {formatBRL(item.commissionValue)}
                </strong>{" "}
                (repasse {formatDateBR(item.payoutDate)})
              </span>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="data-pagamento-input"
              className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1.5"
            >
              Data do pagamento
            </label>
            <div className="relative">
              <Calendar className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="data-pagamento-input"
                type="date"
                required
                value={dataPagamento}
                onChange={(e) => setDataPagamento(e.target.value)}
                disabled={submitting}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-[#008080]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="observacao-pagamento-input"
              className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1.5"
            >
              Observação (opcional)
            </label>
            <input
              id="observacao-pagamento-input"
              type="text"
              maxLength={300}
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              disabled={submitting}
              placeholder="Ex: Pago via Pix, dinheiro..."
              className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#008080]"
            />
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2"
            >
              {errorMsg}
            </p>
          )}

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="flex-1 py-2.5 px-3 rounded-xl border border-slate-200 text-slate-600 font-semibold text-xs sm:text-sm hover:bg-slate-50 transition-colors disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 px-3 rounded-xl bg-[#2ECC71] hover:bg-[#27ae60] text-white font-bold text-xs sm:text-sm shadow-xs transition-all disabled:opacity-60"
            >
              {submitting ? "Salvando..." : "Confirmar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
