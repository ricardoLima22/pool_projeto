"use client";

import { useState, useEffect } from "react";
import { RotateCcw, X } from "lucide-react";
import {
  CustomerPaymentViewItem,
  formatDateBR,
  formatPeriodoLabel,
} from "@/services/payments";

type Props = {
  item: CustomerPaymentViewItem;
  onClose: () => void;
  onConfirmCancel: (params: {
    paymentId: string;
    motivoCancelamento: string;
  }) => Promise<void>;
};

export function CancelPaymentModal({ item, onClose, onConfirmCancel }: Props) {
  const [motivo, setMotivo] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [submitting, onClose]);

  if (!item.activePayment) return null;

  const payment = item.activePayment;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onConfirmCancel({
        paymentId: payment.id,
        motivoCancelamento: motivo.trim(),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Erro ao estornar confirmação de pagamento."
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
        aria-labelledby="cancel-payment-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-200 rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-xl p-4 sm:p-5"
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="p-2 rounded-xl bg-red-50 text-red-600 shrink-0">
              <RotateCcw className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="cancel-payment-title"
                className="font-bold text-slate-800 text-base leading-tight"
              >
                Estornar confirmação
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {formatPeriodoLabel(item.periodoReferencia)}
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

        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 mb-4 space-y-1 text-xs text-slate-600">
          <p className="font-bold text-slate-800 text-sm">
            {item.customer.name}
          </p>
          <p>
            {item.chargeType === "proporcional"
              ? "1ª cobrança inicial (proporcional)"
              : "Mensalidade"}{" "}
            registrada em{" "}
            <strong className="text-slate-800">
              {formatDateBR(payment.data_pagamento)}
            </strong>{" "}
            para {formatPeriodoLabel(item.periodoReferencia)}.
          </p>
          <p className="text-slate-500 pt-1">
            {item.chargeType === "proporcional"
              ? "O registro pago ficará salvo como estornado no histórico e a cobrança inicial voltará para pendente, sem afetar a mensalidade integral."
              : "O registro não será apagado: ele ficará salvo como estornado no histórico e o cliente voltará ao status correspondente ao vencimento."}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="motivo-estorno-input"
              className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1.5"
            >
              Motivo do estorno (opcional)
            </label>
            <input
              id="motivo-estorno-input"
              type="text"
              maxLength={300}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              disabled={submitting}
              placeholder="Ex: Confirmado por engano"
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
              Manter pago
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs sm:text-sm shadow-xs transition-all disabled:opacity-60"
            >
              {submitting ? "Estornando..." : "Confirmar estorno"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
