"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import {
  clearReadNotifications,
  deleteNotification,
  ensurePushSubscriptionIfGranted,
  fetchNotifications,
  getCurrentPushSubscription,
  getVapidPublicKey,
  isIOSDevice,
  isPushOptedOut,
  isPushSupported,
  isStandalonePWA,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  registerNotificationServiceWorker,
  setPushOptedOut,
  subscribeCurrentDeviceToPush,
  unsubscribeCurrentDeviceFromPush,
} from "@/services/notifications";
import type { NotificationRecord } from "@/types/notifications";

type NotificationsContextValue = {
  notifications: NotificationRecord[];
  unreadCount: number;
  loading: boolean;
  pushSupported: boolean;
  pushPermission: NotificationPermission | "unsupported";
  pushSubscribed: boolean;
  pushChecking: boolean;
  pushBusy: boolean;
  needsIOSInstall: boolean;
  vapidReady: boolean;
  refresh: () => Promise<void>;
  syncPush: () => Promise<void>;
  enablePush: () => Promise<void>;
  disablePush: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  removeNotification: (id: string) => Promise<void>;
  clearRead: () => Promise<void>;
};

const NotificationsContext = createContext<NotificationsContextValue | null>(
  null
);

export function NotificationsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const [pushSupported, setPushSupported] = useState(false);
  const [pushPermission, setPushPermission] = useState<
    NotificationPermission | "unsupported"
  >("unsupported");
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushChecking, setPushChecking] = useState(true);
  const [pushBusy, setPushBusy] = useState(false);
  const [needsIOSInstall, setNeedsIOSInstall] = useState(false);
  const vapidReady = Boolean(getVapidPublicKey());

  const seenIdsRef = useRef<Set<string>>(new Set());

  // Detecta capacidades do navegador/dispositivo no client
  useEffect(() => {
    const supported = isPushSupported();
    setPushSupported(supported);
    setNeedsIOSInstall(isIOSDevice() && !isStandalonePWA());

    if (supported && typeof Notification !== "undefined") {
      setPushPermission(Notification.permission);
    } else {
      setPushPermission("unsupported");
    }
  }, []);

  // Acompanha sessão do Supabase Auth
  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      setUserId(session?.user?.id ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id ?? null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!userId) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    setLoading(true);
    try {
      const data = await fetchNotifications(30);
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
      seenIdsRef.current = new Set(data.notifications.map((n) => n.id));
    } catch (err) {
      console.warn("[notifications] Erro ao carregar notificações:", err);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  const syncPush = useCallback(async () => {
    if (!userId || !isPushSupported()) {
      setPushSubscribed(false);
      setPushChecking(false);
      return;
    }

    setPushChecking(true);
    try {
      const currentPerm = Notification.permission;
      setPushPermission(currentPerm);

      if (currentPerm === "granted" && !isPushOptedOut()) {
        // Restaura/sincroniza automaticamente a inscrição sem exigir novo clique em "Ativar Push"
        const synced = await ensurePushSubscriptionIfGranted();
        setPushSubscribed(Boolean(synced));
      } else {
        await registerNotificationServiceWorker();
        const existing = await getCurrentPushSubscription();
        setPushSubscribed(
          Boolean(existing && currentPerm === "granted" && !isPushOptedOut())
        );
      }
    } finally {
      setPushChecking(false);
    }
  }, [userId]);

  // Carrega notificações, registra SW e sincroniza subscription existente quando logado
  useEffect(() => {
    if (!userId) {
      setNotifications([]);
      setUnreadCount(0);
      setPushSubscribed(false);
      setPushChecking(false);
      seenIdsRef.current.clear();
      return;
    }

    refresh();
    syncPush();

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncPush();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [userId, refresh, syncPush]);

  // Supabase Realtime: recebe novas notificações, leituras e exclusões em tempo real
  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel(`notifications:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${userId}`,
        },
        (payload) => {
          const incoming = payload.new as NotificationRecord;
          if (!incoming?.id) return;

          if (seenIdsRef.current.has(incoming.id)) return;
          seenIdsRef.current.add(incoming.id);

          setNotifications((prev) => [incoming, ...prev].slice(0, 50));
          if (!incoming.read_at) {
            setUnreadCount((prev) => prev + 1);
          }

          const toastFn =
            incoming.type === "visita_prioritaria" ? toast.warning : toast.info;

          toastFn(incoming.title, {
            description: incoming.body,
            duration: incoming.type === "visita_prioritaria" ? 8000 : 6000,
            action: incoming.url
              ? {
                  label: "Abrir",
                  onClick: () => {
                    if (incoming.url) router.push(incoming.url);
                  },
                }
              : undefined,
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${userId}`,
        },
        (payload) => {
          const updated = payload.new as NotificationRecord;
          if (!updated?.id) return;

          setNotifications((prev) => {
            let delta = 0;
            const next = prev.map((item) => {
              if (item.id !== updated.id) return item;
              if (!item.read_at && updated.read_at) delta = -1;
              if (item.read_at && !updated.read_at) delta = 1;
              return updated;
            });
            if (delta !== 0) {
              setUnreadCount((c) => Math.max(0, c + delta));
            }
            return next;
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${userId}`,
        },
        (payload) => {
          const deleted = payload.old as Partial<NotificationRecord>;
          if (!deleted?.id) return;
          seenIdsRef.current.delete(deleted.id);

          setNotifications((prev) => {
            const target = prev.find((n) => n.id === deleted.id);
            if (target && !target.read_at) {
              setUnreadCount((c) => Math.max(0, c - 1));
            }
            return prev.filter((n) => n.id !== deleted.id);
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, router]);

  const enablePush = useCallback(async () => {
    setPushBusy(true);
    try {
      await subscribeCurrentDeviceToPush();
      setPushPermission(Notification.permission);
      setPushSubscribed(true);
      toast.success("Notificações Push ativadas neste aparelho!");
    } catch (err) {
      if (typeof Notification !== "undefined") {
        setPushPermission(Notification.permission);
      }
      toast.error(
        err instanceof Error
          ? err.message
          : "Não foi possível ativar as notificações."
      );
    } finally {
      setPushBusy(false);
    }
  }, []);

  const disablePush = useCallback(async () => {
    setPushBusy(true);
    try {
      setPushOptedOut(true);
      await unsubscribeCurrentDeviceFromPush();
      setPushSubscribed(false);
      toast.success("Notificações Push desativadas neste aparelho.");
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Não foi possível desativar as notificações."
      );
    } finally {
      setPushBusy(false);
    }
  }, []);

  const markAsRead = useCallback(async (id: string) => {
    const nowIso = new Date().toISOString();
    let wasUnread = false;

    setNotifications((prev) =>
      prev.map((item) => {
        if (item.id === id && !item.read_at) {
          wasUnread = true;
          return { ...item, read_at: nowIso };
        }
        return item;
      })
    );
    if (wasUnread) {
      setUnreadCount((c) => Math.max(0, c - 1));
    }

    try {
      await markNotificationAsRead(id);
    } catch (err) {
      console.warn("[notifications] Falha ao marcar como lida:", err);
      refresh();
    }
  }, [refresh]);

  const markAllAsRead = useCallback(async () => {
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((item) => (item.read_at ? item : { ...item, read_at: nowIso }))
    );
    setUnreadCount(0);

    try {
      await markAllNotificationsAsRead();
    } catch (err) {
      console.warn("[notifications] Falha ao marcar todas como lidas:", err);
      refresh();
    }
  }, [refresh]);

  const removeNotification = useCallback(async (id: string) => {
    let wasUnread = false;
    setNotifications((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target && !target.read_at) wasUnread = true;
      return prev.filter((item) => item.id !== id);
    });
    if (wasUnread) {
      setUnreadCount((c) => Math.max(0, c - 1));
    }

    try {
      await deleteNotification(id);
    } catch (err) {
      console.warn("[notifications] Falha ao excluir notificação:", err);
      refresh();
    }
  }, [refresh]);

  const clearRead = useCallback(async () => {
    setNotifications((prev) => prev.filter((item) => !item.read_at));
    try {
      await clearReadNotifications();
    } catch (err) {
      console.warn("[notifications] Falha ao limpar lidas:", err);
      refresh();
    }
  }, [refresh]);

  return (
    <NotificationsContext.Provider
      value={{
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
      }}
    >
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications(): NotificationsContextValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) {
    throw new Error(
      "useNotifications deve ser usado dentro de NotificationsProvider."
    );
  }
  return ctx;
}
