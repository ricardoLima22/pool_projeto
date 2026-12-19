import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { sendNotification, setVapidDetails } from "web-push";
import type { NotificationType } from "@/types/notifications";

export type NotificationInsertInput = {
  company_id: string;
  recipient_id: string;
  actor_id?: string | null;
  type: NotificationType;
  title: string;
  body: string;
  url?: string | null;
  metadata?: Record<string, unknown>;
  dedupe_key?: string | null;
};

type PushSubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

let vapidConfigured = false;

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function isVapidConfigured(): boolean {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:contato@purezaazul.com";

  if (!publicKey || !privateKey) return false;

  if (!vapidConfigured) {
    setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }
  return true;
}

export async function getCompanyOwnerIds(
  admin: SupabaseClient,
  companyId: string
): Promise<string[]> {
  const { data, error } = await admin
    .from("profiles")
    .select("id, ativo, roles(name)")
    .eq("company_id", companyId);

  if (error || !data) {
    console.error("[notifications] Erro ao buscar donos da empresa:", error);
    return [];
  }

  return data
    .filter((p) => {
      if (p.ativo === false) return false;
      const rawRoles = p.roles as
        | { name?: string }
        | Array<{ name?: string }>
        | null;
      const roleName = (
        Array.isArray(rawRoles) ? rawRoles[0]?.name : rawRoles?.name
      )?.toLowerCase() ?? "";
      return roleName.startsWith("dono") || roleName.startsWith("admin");
    })
    .map((p) => String(p.id));
}

export async function sendWebPushToRecipient(
  admin: SupabaseClient,
  recipientId: string,
  payload: {
    notificationId?: string;
    type: NotificationType;
    title: string;
    body: string;
    url?: string | null;
    tag?: string;
  }
): Promise<{ sent: number; failed: number; removed: number; skipped?: string }> {
  if (!isVapidConfigured()) {
    return { sent: 0, failed: 0, removed: 0, skipped: "vapid_not_configured" };
  }

  const { data: subs, error } = await admin
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .eq("user_id", recipientId);

  if (error || !subs || subs.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const messageBody = JSON.stringify({
    notificationId: payload.notificationId ?? null,
    type: payload.type,
    title: payload.title,
    body: payload.body,
    url: payload.url || "/home",
    tag: payload.tag || `${payload.type}-${payload.notificationId || Date.now()}`,
    icon: "/icon.png",
    badge: "/icon.png",
  });

  const staleIds: string[] = [];
  const usedIds: string[] = [];
  let sent = 0;
  let failed = 0;

  await Promise.allSettled(
    (subs as PushSubscriptionRow[]).map(async (sub) => {
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          messageBody,
          { TTL: 60 * 60 * 6 } // 6 horas
        );
        sent += 1;
        usedIds.push(sub.id);
      } catch (err: unknown) {
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;

        if (statusCode === 404 || statusCode === 410) {
          staleIds.push(sub.id);
        } else {
          failed += 1;
          console.error(
            `[web-push] Falha ao enviar push (status ${statusCode}) para ${sub.id}:`,
            err instanceof Error ? err.message : err
          );
        }
      }
    })
  );

  if (staleIds.length > 0) {
    await admin.from("push_subscriptions").delete().in("id", staleIds);
  }

  if (usedIds.length > 0) {
    await admin
      .from("push_subscriptions")
      .update({ last_used_at: new Date().toISOString() })
      .in("id", usedIds);
  }

  return { sent, failed, removed: staleIds.length };
}

/**
 * Grava notificações em public.notifications (acionando Sininho + Supabase Realtime)
 * e envia Web Push para os dispositivos inscritos de cada destinatário.
 * Respeita dedupe_key para evitar duplicatas em execuções concorrentes de cron.
 */
export async function createAndDeliverNotifications(
  admin: SupabaseClient,
  items: NotificationInsertInput[]
): Promise<{
  createdCount: number;
  skippedDuplicates: number;
  pushSent: number;
  pushFailed: number;
  pushRemoved: number;
}> {
  if (items.length === 0) {
    return {
      createdCount: 0,
      skippedDuplicates: 0,
      pushSent: 0,
      pushFailed: 0,
      pushRemoved: 0,
    };
  }

  const dedupeKeys = items
    .map((item) => item.dedupe_key)
    .filter((k): k is string => Boolean(k));

  const existingKeys = new Set<string>();
  if (dedupeKeys.length > 0) {
    const { data: existingRows } = await admin
      .from("notifications")
      .select("dedupe_key")
      .in("dedupe_key", dedupeKeys);

    for (const row of existingRows ?? []) {
      if (row.dedupe_key) existingKeys.add(String(row.dedupe_key));
    }
  }

  let createdCount = 0;
  let skippedDuplicates = 0;
  let pushSent = 0;
  let pushFailed = 0;
  let pushRemoved = 0;

  for (const item of items) {
    if (item.dedupe_key && existingKeys.has(item.dedupe_key)) {
      skippedDuplicates += 1;
      continue;
    }

    const sanitizedTitle = item.title.trim().slice(0, 140);
    const sanitizedBody = item.body.trim().slice(0, 500);
    const sanitizedUrl = item.url ? item.url.trim().slice(0, 300) : null;

    const { data: inserted, error } = await admin
      .from("notifications")
      .insert({
        company_id: item.company_id,
        recipient_id: item.recipient_id,
        actor_id: item.actor_id ?? null,
        type: item.type,
        title: sanitizedTitle,
        body: sanitizedBody,
        url: sanitizedUrl,
        metadata: item.metadata ?? {},
        dedupe_key: item.dedupe_key ?? null,
      })
      .select("id")
      .single();

    if (error) {
      // 23505 = unique_violation (dedupe_key inserida por execução concorrente)
      if (error.code === "23505") {
        skippedDuplicates += 1;
        continue;
      }
      console.error("[notifications] Erro ao inserir notificação:", error);
      continue;
    }

    createdCount += 1;
    if (item.dedupe_key) existingKeys.add(item.dedupe_key);

    const pushResult = await sendWebPushToRecipient(admin, item.recipient_id, {
      notificationId: inserted?.id,
      type: item.type,
      title: sanitizedTitle,
      body: sanitizedBody,
      url: sanitizedUrl,
      tag: item.dedupe_key || `${item.type}-${inserted?.id}`,
    });

    pushSent += pushResult.sent;
    pushFailed += pushResult.failed;
    pushRemoved += pushResult.removed;
  }

  return {
    createdCount,
    skippedDuplicates,
    pushSent,
    pushFailed,
    pushRemoved,
  };
}

/**
 * Resolve data, hora e dia da semana atuais no fuso America/Sao_Paulo,
 * independente do fuso do servidor (UTC na Vercel/GitHub Actions).
 */
export function getBrazilDateInfo(now = new Date()): {
  dateStr: string; // YYYY-MM-DD
  hour: number; // 0..23
  dayOfWeek: number; // 0=Dom .. 6=Sab
  dayStartISO: string; // Início do dia em UTC (ISO)
  dayEndISO: string; // Fim exclusivo do dia em UTC (ISO)
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const getPart = (type: string) =>
    parts.find((p) => p.type === type)?.value || "00";

  const year = Number(getPart("year"));
  const month = Number(getPart("month"));
  const day = Number(getPart("day"));
  const rawHour = Number(getPart("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;

  const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  // Meio-dia UTC garante que o dia da semana bate com a data civil
  const dayOfWeek = new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).getUTCDay();

  // America/Sao_Paulo é UTC-3 (sem horário de verão desde 2019)
  const dayStartUTC = new Date(Date.UTC(year, month - 1, day, 3, 0, 0));
  const dayEndUTC = new Date(Date.UTC(year, month - 1, day + 1, 3, 0, 0));

  return {
    dateStr,
    hour,
    dayOfWeek,
    dayStartISO: dayStartUTC.toISOString(),
    dayEndISO: dayEndUTC.toISOString(),
  };
}

export function formatPoolListSummary(names: string[], maxShown = 3): string {
  const cleaned = names.map((n) => n.trim()).filter(Boolean);
  if (cleaned.length === 0) return "";
  if (cleaned.length <= maxShown) return cleaned.join(", ");
  const visible = cleaned.slice(0, maxShown).join(", ");
  const rest = cleaned.length - maxShown;
  return `${visible} e mais ${rest}`;
}
