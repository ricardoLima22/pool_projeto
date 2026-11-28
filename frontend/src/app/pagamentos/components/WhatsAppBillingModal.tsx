"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  MessageCircle,
  Send,
  X,
  AlertCircle,
  RefreshCw,
  Phone,
} from "lucide-react";
import {
  buildBillingMessage,
  CustomerPaymentViewItem,
  formatPeriodoLabel,
} from "@/services/payments";

type Props = {
  item: CustomerPaymentViewItem;
  companyId: string;
  hasWhatsappSession: boolean;
  onClose: () => void;
  onSend: (params: {
    customerId: string;
    periodoReferencia: string;
    mensagemTexto: string;
  }) => Promise<void>;
};

function readSavedPixKey(storageKey: string | null): string {
  if (!storageKey || typeof window === "undefined") return "";
  try {
    return localStorage.getItem(storageKey) || "";
  } catch {
    return "";
  }
}

export function WhatsAppBillingModal({
  item,
  companyId,
  hasWhatsappSession,
  onClose,
  onSend,
}: Props) {
  const storageKey = companyId ? `pureza_pix_key_${companyId}` : null;
  const [pixKey, setPixKey] = useState(() => readSavedPixKey(storageKey));
  const [message, setMessage] = useState(() =>
    buildBillingMessage({
      customerName: item.customer.name,
      status: item.status,
      dueDate: item.dueDate,
      pixKey: readSavedPixKey(storageKey),
    })
  );
  const [manuallyEdited, setManuallyEdited] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !sending) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sending, onClose]);

  const canSend =
    item.phoneValidation.valid &&
    hasWhatsappSession &&
    message.trim().length > 0 &&
    !sending;

  const handlePixChange = (nextPix: string) => {
    setPixKey(nextPix);
    if (storageKey && typeof window !== "undefined") {
      try {
        if (nextPix.trim()) {
          localStorage.setItem(storageKey, nextPix.trim());
        } else {
          localStorage.removeItem(storageKey);
        }
      } catch {
        // Ignora erro de quota/privacidade do navegador
      }
    }

    if (!manuallyEdited) {
      setMessage(
        buildBillingMessage({
          customerName: item.customer.name,
          status: item.status,
          dueDate: item.dueDate,
          pixKey: nextPix,
        })
      );
    }
  };

  const handleResetTemplate = () => {
    setManuallyEdited(false);
    setMessage(
      buildBillingMessage({
        customerName: item.customer.name,
        status: item.status,
        dueDate: item.dueDate,
        pixKey,
      })
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;

    setSending(true);
    setErrorMsg(null);
    try {
      await onSend({
        customerId: item.customer.id,
        periodoReferencia: item.periodoReferencia,
        mensagemTexto: message.trim(),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Falha ao enviar mensagem pelo WhatsApp."
      );
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => !sending && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="whatsapp-billing-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-200 rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-xl p-4 sm:p-5"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="p-2 rounded-xl bg-teal-50 text-[#008080] shrink-0">
              <MessageCircle className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="whatsapp-billing-title"
                className="font-bold text-slate-800 text-base leading-tight"
              >
                Enviar cobrança pelo WhatsApp
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {item.customer.name} • {formatPeriodoLabel(item.periodoReferencia)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            aria-label="Fechar"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Destinatário */}
        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 mb-4 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <span className="text-slate-600 truncate">
              Destino:{" "}
              <strong className="text-slate-800">
                {item.phoneValidation.valid
                  ? item.phoneValidation.display
                  : "Não cadastrado / inválido"}
              </strong>
            </span>
          </div>
          {!item.phoneValidation.valid && (
            <Link
              href={`/clientes/${item.customer.id}`}
              className="text-[#008080] font-semibold hover:underline shrink-0"
            >
              Editar cliente
            </Link>
          )}
        </div>

        {/* Bloqueios de pré-requisito */}
        {!item.phoneValidation.valid && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2.5 text-xs text-red-700"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              {item.phoneValidation.error} Atualize o telefone no cadastro do
              cliente antes de enviar.
            </span>
          </div>
        )}

        {!hasWhatsappSession && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-800"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Esta empresa ainda não possui uma sessão de WhatsApp configurada
              para envio.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Chave Pix opcional (não inventada) */}
          <div>
            <label
              htmlFor="chave-pix-input"
              className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1.5"
            >
              Chave Pix (opcional)
            </label>
            <input
              id="chave-pix-input"
              type="text"
              maxLength={140}
              value={pixKey}
              onChange={(e) => handlePixChange(e.target.value)}
              disabled={sending}
              placeholder="Informe sua chave Pix para incluir na mensagem"
              className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#008080]"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Nenhuma chave Pix fixa está cadastrada. Se preenchida, ela será
              incluída no texto e lembrada neste dispositivo.
            </p>
          </div>

          {/* Pré-visualização editável da mensagem */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="mensagem-cobranca-textarea"
                className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase"
              >
                Mensagem
              </label>
              {manuallyEdited && (
                <button
                  type="button"
                  onClick={handleResetTemplate}
                  disabled={sending}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#008080] hover:underline"
                >
                  <RefreshCw className="h-3 w-3" />
                  Restaurar modelo
                </button>
              )}
            </div>
            <textarea
              id="mensagem-cobranca-textarea"
              rows={5}
              maxLength={1500}
              value={message}
              onChange={(e) => {
                setManuallyEdited(true);
                setMessage(e.target.value);
              }}
              disabled={sending}
              className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 leading-relaxed focus:outline-none focus:border-[#008080] resize-y"
            />
            <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1">
              <span>O envio não confirma o pagamento automaticamente.</span>
              <span>{message.length}/1500</span>
            </div>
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
              disabled={sending}
              className="flex-1 py-2.5 px-3 rounded-xl border border-slate-200 text-slate-600 font-semibold text-xs sm:text-sm hover:bg-slate-50 transition-colors disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!canSend}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#008080] hover:bg-[#006b6b] text-white font-bold text-xs sm:text-sm shadow-xs transition-all disabled:opacity-50"
            >
              <Send className="h-4 w-4 shrink-0" />
              {sending ? "Enviando..." : "Enviar cobrança"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
