"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  CheckCircle2,
  Clock,
  Smartphone,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { useNotifications } from "@/components/NotificationsProvider";
import type { NotificationRecord, NotificationType } from "@/types/notifications";

function formatRelativeTime(isoDate: string): string {
  const date = new Date(isoDate);
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));

  if (diffSec < 60) return "agora";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `há ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "ontem";
  if (diffDays < 7) return `há ${diffDays} dias`;

  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
  });
}

function getNotificationIcon(type: NotificationType) {
  switch (type) {
    case "novo_chamado":
      return {
        icon: <Wrench className="h-4 w-4 text-amber-600" />,
        bg: "bg-amber-50 border-amber-200/70",
      };
    case "visita_concluida":
      return {
        icon: <CheckCircle2 className="h-4 w-4 text-emerald-600" />,
        bg: "bg-emerald-50 border-emerald-200/70",
      };
    case "visita_prioritaria":
      return {
        icon: <AlertTriangle className="h-4 w-4 text-rose-600" />,
        bg: "bg-rose-50 border-rose-200/80",
      };
    case "visitas_pendentes":
    default:
      return {
        icon: <Clock className="h-4 w-4 text-[#008080]" />,
        bg: "bg-teal-50 border-teal-200/70",
      };
  }
}

interface NotificationBellProps {
  /** "light" para headers escuros (Home/Funcionário), "dark" para headers brancos (PageHeader) */
  variant?: "light" | "dark";
}

export default function NotificationBell({
  variant = "light",
}: NotificationBellProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const {
    notifications,
    unreadCount,
    loading,
    pushSupported,
    pushPermission,
    pushSubscribed,
    pushChecking,
    pushBusy,
    needsIOSInstall,
    vapidReady,
    refresh,
    syncPush,
    enablePush,
    disablePush,
    markAsRead,
    markAllAsRead,
    removeNotification,
    clearRead,
  } = useNotifications();

  useEffect(() => {
    if (!open) return;
    refresh();
    syncPush();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, refresh, syncPush]);

  const handleOpenItem = async (item: NotificationRecord) => {
    if (!item.read_at) {
      markAsRead(item.id);
    }
    setOpen(false);
    if (item.url) {
      router.push(item.url);
    }
  };

  const hasReadItems = notifications.some((n) => Boolean(n.read_at));

  const buttonClasses =
    variant === "light"
      ? "relative inline-flex items-center justify-center rounded-xl p-2 text-white/90 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
      : "relative inline-flex items-center justify-center rounded-xl p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={
          unreadCount > 0
            ? `Notificações (${unreadCount} não lidas)`
            : "Notificações"
        }
        title="Notificações"
        className={buttonClasses}
      >
        {unreadCount > 0 ? (
          <BellRing className="h-5 w-5" />
        ) : (
          <Bell className="h-5 w-5" />
        )}

        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center leading-none shadow-sm ring-2 ring-white/80">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-start sm:justify-end sm:p-4"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Central de notificações"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white text-slate-800 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[85dvh] sm:mt-12 overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Bell className="h-4 w-4 text-[#008080] shrink-0" />
                <h2 className="font-bold text-sm sm:text-base text-slate-800 truncate">
                  Notificações
                </h2>
                {unreadCount > 0 && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-[#008080] border border-teal-200/70">
                    {unreadCount} {unreadCount === 1 ? "nova" : "novas"}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllAsRead}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#008080] hover:bg-teal-50 px-2 py-1 rounded-lg transition-colors cursor-pointer"
                    title="Marcar todas como lidas"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Ler todas</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Fechar notificações"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Banner de status do Web Push */}
            <div className="px-4 py-2.5 bg-slate-50/90 border-b border-slate-100 shrink-0">
              {needsIOSInstall ? (
                <div className="flex items-start gap-2 text-xs text-slate-600">
                  <Smartphone className="h-4 w-4 text-[#008080] shrink-0 mt-0.5" />
                  <span>
                    No iPhone, toque em <strong>Compartilhar → Adicionar à Tela de Início</strong> no Safari para ativar notificações Push.
                  </span>
                </div>
              ) : !pushSupported ? (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <BellOff className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Push não suportado neste navegador (alertas no sininho continuam ativos).
                  </span>
                </div>
              ) : !vapidReady ? (
                <div className="flex items-center gap-2 text-xs text-amber-700">
                  <BellOff className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Chave VAPID pendente de configuração no ambiente para ativar Push.
                  </span>
                </div>
              ) : pushPermission === "denied" ? (
                <div className="flex items-start gap-2 text-xs text-amber-800">
                  <BellOff className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Notificações bloqueadas neste navegador. Libere a permissão nas configurações do site para receber alertas Push.
                  </span>
                </div>
              ) : pushChecking ? (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="h-2 w-2 rounded-full bg-teal-400 animate-pulse" />
                  <span>Verificando status das notificações Push...</span>
                </div>
              ) : pushSubscribed ? (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    Push ativo neste aparelho
                  </span>
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={disablePush}
                    className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {pushBusy ? "Aguarde..." : "Desativar"}
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-600 leading-snug">
                    Alertas no sininho já funcionam. Ative o Push para receber com o app fechado.
                  </span>
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={enablePush}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#008080] hover:bg-[#006b6b] text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    {pushBusy ? "Ativando..." : "Ativar Push"}
                  </button>
                </div>
              )}
            </div>

            {/* Lista de notificações */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {loading && notifications.length === 0 ? (
                <div className="p-6 space-y-3 animate-pulse">
                  <div className="h-14 rounded-xl bg-slate-100" />
                  <div className="h-14 rounded-xl bg-slate-100" />
                </div>
              ) : notifications.length === 0 ? (
                <div className="py-12 px-6 text-center">
                  <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                    <Bell className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-semibold text-slate-700">
                    Nenhuma notificação por enquanto
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    Prioridades, novos chamados, visitas concluídas e lembretes de piscinas pendentes aparecerão aqui.
                  </p>
                </div>
              ) : (
                notifications.map((item) => {
                  const visual = getNotificationIcon(item.type);
                  const isUnread = !item.read_at;

                  return (
                    <div
                      key={item.id}
                      onClick={() => handleOpenItem(item)}
                      className={`px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer group ${
                        isUnread
                          ? "bg-teal-50/45 hover:bg-teal-50/80"
                          : "bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div
                        className={`mt-0.5 p-2 rounded-xl border shrink-0 ${visual.bg}`}
                      >
                        {visual.icon}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className={`text-xs sm:text-sm leading-snug ${
                              isUnread
                                ? "font-bold text-slate-900"
                                : "font-semibold text-slate-700"
                            }`}
                          >
                            {item.title}
                          </p>
                          <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0 mt-0.5">
                            {formatRelativeTime(item.created_at)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5 leading-relaxed break-words">
                          {item.body}
                        </p>
                      </div>

                      <div className="flex flex-col items-center gap-2 shrink-0 pt-0.5">
                        {isUnread && (
                          <span
                            className="h-2 w-2 rounded-full bg-[#008080]"
                            title="Não lida"
                          />
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeNotification(item.id);
                          }}
                          aria-label="Remover notificação"
                          title="Remover"
                          className="p-1 rounded-md text-slate-300 hover:text-rose-500 hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            {hasReadItems && (
              <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/70 flex justify-end shrink-0 pb-[calc(0.625rem+env(safe-area-inset-bottom))] sm:pb-2.5">
                <button
                  type="button"
                  onClick={clearRead}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                >
                  Limpar notificações lidas
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
