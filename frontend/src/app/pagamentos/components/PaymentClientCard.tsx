"use client";

import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  CalendarClock,
  HelpCircle,
  MessageCircle,
  RotateCcw,
  Calendar,
  ExternalLink,
} from "lucide-react";
import {
  CustomerPaymentViewItem,
  formatBRL,
  formatDateBR,
  formatDateTimeBR,
  PaymentStatus,
} from "@/services/payments";

type Props = {
  item: CustomerPaymentViewItem;
  onConfirmClick: (item: CustomerPaymentViewItem) => void;
  onCancelClick: (item: CustomerPaymentViewItem) => void;
  onWhatsAppClick: (item: CustomerPaymentViewItem) => void;
};

const STATUS_CONFIG: Record<
  PaymentStatus,
  {
    label: string;
    borderClass: string;
    badgeClass: string;
    icon: React.ReactNode;
  }
> = {
  pago: {
    label: "Pago",
    borderClass: "border-l-4 border-l-emerald-500",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
  },
  atrasado: {
    label: "Atrasado",
    borderClass: "border-l-4 border-l-red-500",
    badgeClass: "bg-red-50 text-red-700 border-red-200",
    icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" />,
  },
  vence_hoje: {
    label: "Vence hoje",
    borderClass: "border-l-4 border-l-amber-500",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    icon: <CalendarClock className="h-3.5 w-3.5 shrink-0" />,
  },
  pendente: {
    label: "Pendente",
    borderClass: "border-l-4 border-l-slate-300",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    icon: <Clock className="h-3.5 w-3.5 shrink-0" />,
  },
  sem_vencimento: {
    label: "Sem dia definido",
    borderClass: "border-l-4 border-l-slate-200",
    badgeClass: "bg-slate-50 text-slate-500 border-slate-200",
    icon: <HelpCircle className="h-3.5 w-3.5 shrink-0" />,
  },
};

export function PaymentClientCard({
  item,
  onConfirmClick,
  onCancelClick,
  onWhatsAppClick,
}: Props) {
  const {
    customer,
    chargeType,
    chargeAmount,
    periodoInicio,
    periodoFim,
    diasProporcionais,
    status,
    dueDate,
    dueDayAdjusted,
    activePayment,
    cancelledPayments,
    lastWhatsAppLog,
    phoneValidation,
    commissionPercent,
    commissionValue,
    payoutDate,
  } = item;

  const cfg = STATUS_CONFIG[status];
  const isProportional = chargeType === "proporcional";
  const formattedAmount = formatBRL(chargeAmount);

  return (
    <article
      className={`bg-white rounded-xl border border-slate-200/90 shadow-xs p-3.5 sm:p-4 transition-colors ${cfg.borderClass}`}
    >
      {/* Topo do card: Nome + Status */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <h3 className="font-bold text-slate-800 text-sm sm:text-base truncate">
              {customer.name}
            </h3>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap shrink-0 ${
                isProportional
                  ? "bg-teal-50 text-[#008080] border-teal-200"
                  : "bg-slate-50 text-slate-600 border-slate-200"
              }`}
            >
              {isProportional ? "1ª Cobrança (Valor Inicial)" : "Mensalidade"}
            </span>
            <Link
              href={`/clientes/${customer.id}`}
              title="Abrir cadastro do cliente"
              aria-label={`Abrir cadastro de ${customer.name}`}
              className="text-slate-400 hover:text-[#008080] p-0.5 rounded transition-colors shrink-0"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>

          {/* Linha de período/vencimento + valor da cobrança */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              {isProportional && periodoInicio && periodoFim ? (
                <span>
                  Período:{" "}
                  <strong className="text-slate-800">
                    {formatDateBR(periodoInicio).slice(0, 5)} a{" "}
                    {formatDateBR(periodoFim)}
                  </strong>
                  {diasProporcionais ? (
                    <span className="text-slate-400 ml-1">
                      ({diasProporcionais}{" "}
                      {diasProporcionais === 1 ? "dia" : "dias"})
                    </span>
                  ) : null}
                </span>
              ) : dueDate ? (
                <span>
                  Vencimento:{" "}
                  <strong className="text-slate-800">
                    {formatDateBR(dueDate)}
                  </strong>
                  {dueDayAdjusted && customer.dia_pagamento != null && (
                    <span className="text-slate-400 ml-1">
                      (dia {customer.dia_pagamento})
                    </span>
                  )}
                </span>
              ) : (
                <span className="text-slate-400">
                  Dia do pagamento não definido
                </span>
              )}
            </span>

            {formattedAmount && (
              <span
                className={`font-semibold px-2 py-0.5 rounded-md text-[11px] ${
                  isProportional
                    ? "text-[#008080] bg-teal-50 border border-teal-200/70"
                    : "text-slate-700 bg-slate-100/80"
                }`}
              >
                {formattedAmount}
              </span>
            )}
          </div>

          {/* Linha discreta de comissão e repasse previsto */}
          {commissionPercent > 0 && commissionValue > 0 && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-[11px] text-slate-500">
              <span>
                Comissão{" "}
                {customer.funcionario_nome
                  ? `${customer.funcionario_nome.split(" ")[0]} `
                  : ""}
                ({commissionPercent}%):{" "}
                <strong className="text-slate-700">
                  {formatBRL(commissionValue)}
                </strong>
              </span>
              {payoutDate && (
                <span>
                  • Repasse:{" "}
                  <strong className="text-slate-700">
                    {formatDateBR(payoutDate)}
                  </strong>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Badge de status (cor + texto + ícone) */}
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap shrink-0 ${cfg.badgeClass}`}
        >
          {cfg.icon}
          {cfg.label}
        </span>
      </div>

      {/* Metadados discretos (pagamento confirmado, último envio WhatsApp, estornos) */}
      {(activePayment ||
        lastWhatsAppLog ||
        cancelledPayments.length > 0 ||
        !phoneValidation.valid) && (
        <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
          {activePayment && (
            <span className="text-emerald-700 font-medium">
              Confirmado em {formatDateBR(activePayment.data_pagamento)}
              {activePayment.confirmado_por_nome
                ? ` por ${activePayment.confirmado_por_nome}`
                : ""}
              {activePayment.observacao ? ` • ${activePayment.observacao}` : ""}
            </span>
          )}

          {lastWhatsAppLog && (
            <span
              className={
                lastWhatsAppLog.status_envio === "disparado"
                  ? "text-teal-700"
                  : "text-red-600"
              }
            >
              {lastWhatsAppLog.status_envio === "disparado"
                ? `Cobrança enviada em ${formatDateTimeBR(lastWhatsAppLog.created_at)}`
                : `Falha no envio em ${formatDateTimeBR(lastWhatsAppLog.created_at)}`}
            </span>
          )}

          {!phoneValidation.valid && (
            <span className="text-amber-700">
              Sem WhatsApp válido cadastrado
            </span>
          )}

          {cancelledPayments.length > 0 && !activePayment && (
            <span className="text-slate-400">
              {cancelledPayments.length === 1
                ? "1 confirmação estornada neste mês"
                : `${cancelledPayments.length} confirmações estornadas neste mês`}
            </span>
          )}
        </div>
      )}

      {/* Ações do card */}
      <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-2">
        {status !== "pago" ? (
          <button
            type="button"
            onClick={() => onConfirmClick(item)}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-[#2ECC71] hover:bg-[#27ae60] shadow-xs active:scale-[0.98] transition-all cursor-pointer"
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            Confirmar pagamento
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onCancelClick(item)}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:border-red-300 hover:text-red-600 hover:bg-red-50/40 active:scale-[0.98] transition-all cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            Estornar confirmação
          </button>
        )}

        <button
          type="button"
          onClick={() => onWhatsAppClick(item)}
          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border active:scale-[0.98] transition-all cursor-pointer ${
            phoneValidation.valid
              ? "text-[#008080] bg-teal-50/70 border-teal-200 hover:bg-teal-100/70"
              : "text-slate-500 bg-slate-50 border-slate-200 hover:bg-slate-100"
          }`}
        >
          <MessageCircle className="h-3.5 w-3.5 shrink-0" />
          Enviar cobrança pelo WhatsApp
        </button>

        {status === "sem_vencimento" && (
          <Link
            href={`/clientes/${customer.id}`}
            className="w-full sm:w-auto sm:ml-auto inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200/80 transition-colors"
          >
            Definir dia
          </Link>
        )}
      </div>
    </article>
  );
}
