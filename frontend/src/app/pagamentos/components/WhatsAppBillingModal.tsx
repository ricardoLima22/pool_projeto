"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  MessageCircle,
  Send,
  X,
  AlertCircle,
  RefreshCw,
  Phone,
  Plus,
} from "lucide-react";
import {
  applyPixKeyToBillingMessage,
  buildBillingMessage,
  CustomerPaymentViewItem,
  formatPeriodoLabel,
} from "@/services/payments";
import { fetchPixKeys, PixKeyRecord } from "@/services/pixKeys";
import { PixKeysModal } from "./PixKeysModal";

type Props = {
  item: CustomerPaymentViewItem;
  companyId: string;
  hasWhatsappSession: boolean;
  onClose: () => void;
  onSend: (params: {
    customerId: string;
    periodoReferencia: string;
    mensagemTexto: string;
    paymentId?: string | null;
    tipoCobranca?: "proporcional" | "mensalidade";
  }) => Promise<void>;
};

const SELECT_ARROW_STYLE = {
  backgroundImage: `url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%2364748b%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.4-12.8z%22%2F%3E%3C%2Fsvg%3E")`,
  backgroundRepeat: "no-repeat",
  backgroundPosition: "right 0.75rem center",
  backgroundSize: "0.65em auto",
} as const;

export function WhatsAppBillingModal({
  item,
  companyId,
  hasWhatsappSession,
  onClose,
  onSend,
}: Props) {
  const [pixKeys, setPixKeys] = useState<PixKeyRecord[]>([]);
  const [loadingPixKeys, setLoadingPixKeys] = useState(true);
  const [pixLoadError, setPixLoadError] = useState<string | null>(null);
  const [selectedPixId, setSelectedPixId] = useState("");
  const [showPixManager, setShowPixManager] = useState(false);

  const [message, setMessage] = useState(() =>
    buildBillingMessage({
      customerName: item.customer.name,
      status: item.status,
      dueDate: item.dueDate,
      pixKey: "",
      amount: item.chargeAmount,
      chargeType: item.chargeType,
      periodoInicio: item.periodoInicio,
      periodoFim: item.periodoFim,
    })
  );
  const [manuallyEdited, setManuallyEdited] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedPixRecord = useMemo(
    () => pixKeys.find((k) => k.id === selectedPixId) ?? null,
    [pixKeys, selectedPixId]
  );

  // Carrega as chaves Pix cadastradas no banco para a empresa
  useEffect(() => {
    let active = true;

    async function loadCompanyPixKeys() {
      try {
        const list = await fetchPixKeys();
        if (!active) return;
        setPixKeys(list);
        setPixLoadError(null);
      } catch (err) {
        if (!active) return;
        setPixLoadError(
          err instanceof Error
            ? err.message
            : "Não foi possível carregar as chaves Pix."
        );
      } finally {
        if (active) setLoadingPixKeys(false);
      }
    }

    if (companyId) {
      loadCompanyPixKeys();
    } else {
      setLoadingPixKeys(false);
    }

    return () => {
      active = false;
    };
  }, [companyId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !sending && !showPixManager) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sending, showPixManager, onClose]);

  const canSend =
    item.phoneValidation.valid &&
    hasWhatsappSession &&
    message.trim().length > 0 &&
    !sending;

  const updateMessageWithPixTransition = (
    previousPixValue: string,
    nextPixValue: string
  ) => {
    setMessage((current) =>
      applyPixKeyToBillingMessage({
        currentMessage: current,
        manuallyEdited,
        previousPixKey: previousPixValue,
        nextPixKey: nextPixValue,
        customerName: item.customer.name,
        status: item.status,
        dueDate: item.dueDate,
        amount: item.chargeAmount,
        chargeType: item.chargeType,
        periodoInicio: item.periodoInicio,
        periodoFim: item.periodoFim,
      })
    );
  };

  const handleSelectPixChange = (nextId: string) => {
    const prevValue = selectedPixRecord?.pix_key ?? "";
    const nextRecord = pixKeys.find((k) => k.id === nextId) ?? null;
    const nextValue = nextRecord?.pix_key ?? "";

    setSelectedPixId(nextId);
    updateMessageWithPixTransition(prevValue, nextValue);
  };

  const handlePixKeyCreated = (created: PixKeyRecord) => {
    setPixKeys((prev) =>
      [...prev, created].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
    );

    // Se nenhuma chave estava selecionada, já seleciona a nova automaticamente
    if (!selectedPixId) {
      setSelectedPixId(created.id);
      updateMessageWithPixTransition("", created.pix_key);
    }
  };

  const handlePixKeyUpdated = (
    previous: PixKeyRecord,
    updated: PixKeyRecord
  ) => {
    setPixKeys((prev) =>
      prev
        .map((k) => (k.id === updated.id ? updated : k))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
    );

    if (selectedPixId === updated.id && previous.pix_key !== updated.pix_key) {
      updateMessageWithPixTransition(previous.pix_key, updated.pix_key);
    }
  };

  const handlePixKeyDeleted = (deleted: PixKeyRecord) => {
    setPixKeys((prev) => prev.filter((k) => k.id !== deleted.id));

    if (selectedPixId === deleted.id) {
      setSelectedPixId("");
      updateMessageWithPixTransition(deleted.pix_key, "");
    }
  };

  const handleResetTemplate = () => {
    setManuallyEdited(false);
    setMessage(
      buildBillingMessage({
        customerName: item.customer.name,
        status: item.status,
        dueDate: item.dueDate,
        pixKey: selectedPixRecord?.pix_key ?? "",
        amount: item.chargeAmount,
        chargeType: item.chargeType,
        periodoInicio: item.periodoInicio,
        periodoFim: item.periodoFim,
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
        paymentId: item.pendingPayment?.id ?? item.activePayment?.id ?? null,
        tipoCobranca: item.chargeType,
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
    <>
      <div
        className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        onClick={() => !sending && !showPixManager && onClose()}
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
                  {item.customer.name} •{" "}
                  {formatPeriodoLabel(item.periodoReferencia)}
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
            {/* ComboBox de Chave Pix + botão + para gerenciar chaves */}
            <div>
              <label
                htmlFor="chave-pix-select"
                className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1.5"
              >
                Chave Pix (opcional)
              </label>

              <div className="flex items-center gap-2">
                <select
                  id="chave-pix-select"
                  value={selectedPixId}
                  onChange={(e) => handleSelectPixChange(e.target.value)}
                  disabled={sending || loadingPixKeys}
                  style={SELECT_ARROW_STYLE}
                  className="flex-1 min-w-0 px-3 py-2.5 pr-8 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-[#008080] appearance-none cursor-pointer disabled:opacity-60"
                >
                  <option value="">
                    {loadingPixKeys
                      ? "Carregando chaves Pix..."
                      : pixKeys.length === 0
                      ? "Nenhuma chave cadastrada (opcional)"
                      : "Sem chave Pix (opcional)"}
                  </option>
                  {pixKeys.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name} — {k.pix_key}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setShowPixManager(true)}
                  disabled={sending}
                  title="Cadastrar ou gerenciar chaves Pix"
                  aria-label="Cadastrar ou gerenciar chaves Pix"
                  className="h-[42px] w-[42px] shrink-0 inline-flex items-center justify-center rounded-xl bg-teal-50 hover:bg-teal-100 text-[#008080] border border-teal-200/80 transition-colors active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-5 w-5" />
                </button>
              </div>

              {pixLoadError ? (
                <p className="text-[11px] text-red-600 mt-1">{pixLoadError}</p>
              ) : (
                <p className="text-[11px] text-slate-400 mt-1">
                  {selectedPixRecord
                    ? `Chave selecionada: ${selectedPixRecord.pix_key}`
                    : "Selecione uma chave cadastrada ou clique no botão + para cadastrar e gerenciar chaves Pix."}
                </p>
              )}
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

      {/* Modal de gerenciamento de chaves Pix */}
      {showPixManager && (
        <PixKeysModal
          pixKeys={pixKeys}
          onClose={() => setShowPixManager(false)}
          onCreated={handlePixKeyCreated}
          onUpdated={handlePixKeyUpdated}
          onDeleted={handlePixKeyDeleted}
        />
      )}
    </>
  );
}
