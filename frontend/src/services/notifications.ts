import { supabase } from "@/lib/supabase";
import type { NotificationRecord } from "@/types/notifications";

async function getAuthHeaders(): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error("Sessão expirada. Faça login novamente.");
  }

  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${session.access_token}`,
  };
}

export async function fetchNotifications(limit = 30): Promise<{
  notifications: NotificationRecord[];
  unreadCount: number;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/notifications?limit=${limit}`, {
    method: "GET",
    headers,
    cache: "no-store",
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || "Não foi possível carregar as notificações.");
  }

  return res.json();
}

export async function markNotificationAsRead(notificationId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch("/api/notifications", {
    method: "PATCH",
    headers,
    body: JSON.stringify({ notificationId }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || "Não foi possível marcar como lida.");
  }
}

export async function markAllNotificationsAsRead(): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch("/api/notifications", {
    method: "PATCH",
    headers,
    body: JSON.stringify({ markAll: true }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || "Não foi possível marcar todas como lidas.");
  }
}

export async function deleteNotification(notificationId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/notifications?id=${encodeURIComponent(notificationId)}`,
    {
      method: "DELETE",
      headers,
    }
  );

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || "Não foi possível remover a notificação.");
  }
}

export async function clearReadNotifications(): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch("/api/notifications?clearRead=true", {
    method: "DELETE",
    headers,
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || "Não foi possível limpar notificações lidas.");
  }
}

export type NotificationEventPayload =
  | {
      event: "novo_chamado";
      serviceRequestId: string;
    }
  | {
      event: "visita_concluida";
      customerId: string;
      visitId?: string | null;
      phAntes?: string | number | null;
      phDepois?: string | number | null;
    };

/**
 * Dispara notificação in-app + realtime + push para um evento de negócio.
 * Best-effort: nunca lança exceção que impeça o fluxo principal (salvar visita/chamado).
 */
export async function triggerNotificationEvent(
  payload: NotificationEventPayload
): Promise<boolean> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch("/api/notifications/event", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch (err) {
    console.warn("[notifications] Falha ao disparar evento de notificação:", err);
    return false;
  }
}

// ─── Web Push (PWA) Helpers ──────────────────────────────────────────────────

export function isPushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function isIOSDevice(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  const iOS = /iPad|iPhone|iPod/.test(ua);
  const iPadOS =
    navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  return iOS || iPadOS;
}

export function isStandalonePWA(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches === true ||
    nav.standalone === true
  );
}

export function getVapidPublicKey(): string {
  return (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "").trim();
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const PUSH_OPT_OUT_STORAGE_KEY = "pureza_push_opted_out";

export function isPushOptedOut(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(PUSH_OPT_OUT_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setPushOptedOut(optedOut: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (optedOut) {
      window.localStorage.setItem(PUSH_OPT_OUT_STORAGE_KEY, "true");
    } else {
      window.localStorage.removeItem(PUSH_OPT_OUT_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
    return registration;
  } catch (err) {
    console.warn("[push] Erro ao registrar Service Worker:", err);
    return null;
  }
}

async function getReadyServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  const registered = await registerNotificationServiceWorker();
  try {
    const ready = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
    ]);
    return ready || registered;
  } catch {
    return registered;
  }
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await getReadyServiceWorkerRegistration();
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

/**
 * Se o usuário já concedeu permissão de notificação neste navegador/aparelho
 * e não desativou manualmente, garante que a inscrição Push esteja ativa
 * e sincronizada no servidor (inclusive após sair e entrar novamente).
 */
export async function ensurePushSubscriptionIfGranted(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  if (Notification.permission !== "granted") return null;
  if (isPushOptedOut()) return null;

  const vapidKey = getVapidPublicKey();
  if (!vapidKey) return null;

  try {
    const readyReg = await getReadyServiceWorkerRegistration();
    if (!readyReg) return null;

    let subscription = await readyReg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await readyReg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
    }

    await savePushSubscriptionToServer(subscription);
    return subscription;
  } catch (err) {
    console.warn("[push] Não foi possível sincronizar inscrição automática:", err);
    return null;
  }
}

export async function savePushSubscriptionToServer(
  subscription: PushSubscription
): Promise<void> {
  const json = subscription.toJSON();
  const endpoint = json.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;

  if (!endpoint || !p256dh || !auth) {
    throw new Error("Inscrição Web Push incompleta gerada pelo navegador.");
  }

  const headers = await getAuthHeaders();
  const res = await fetch("/api/notifications/subscribe", {
    method: "POST",
    headers,
    body: JSON.stringify({
      endpoint,
      keys: { p256dh, auth },
      userAgent: navigator.userAgent,
    }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(
      data?.error || "Não foi possível salvar a inscrição de notificações."
    );
  }
}

export async function subscribeCurrentDeviceToPush(): Promise<PushSubscription> {
  if (!isPushSupported()) {
    throw new Error("Este navegador não suporta notificações Push.");
  }

  const vapidKey = getVapidPublicKey();
  if (!vapidKey) {
    throw new Error(
      "Chave VAPID pública (NEXT_PUBLIC_VAPID_PUBLIC_KEY) não configurada."
    );
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error(
      permission === "denied"
        ? "Permissão negada no navegador. Ative nas configurações do site."
        : "Permissão de notificação não concedida."
    );
  }

  const reg =
    (await registerNotificationServiceWorker()) ||
    (await navigator.serviceWorker.ready);

  if (!reg) {
    throw new Error("Não foi possível inicializar o Service Worker.");
  }

  // Garante que o SW está ativo antes de chamar pushManager.subscribe
  const readyReg = await navigator.serviceWorker.ready;
  let subscription = await readyReg.pushManager.getSubscription();

  if (!subscription) {
    subscription = await readyReg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    });
  }

  setPushOptedOut(false);
  await savePushSubscriptionToServer(subscription);
  return subscription;
}

export async function unsubscribeCurrentDeviceFromPush(): Promise<void> {
  const subscription = await getCurrentPushSubscription();
  if (!subscription) return;

  const endpoint = subscription.endpoint;

  try {
    const headers = await getAuthHeaders();
    await fetch("/api/notifications/subscribe", {
      method: "DELETE",
      headers,
      body: JSON.stringify({ endpoint }),
    });
  } catch (err) {
    console.warn("[push] Falha ao remover inscrição no servidor:", err);
  }

  try {
    await subscription.unsubscribe();
  } catch (err) {
    console.warn("[push] Falha ao cancelar inscrição local:", err);
  }
}
