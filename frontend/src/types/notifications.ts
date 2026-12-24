export type NotificationType =
  | "novo_chamado"
  | "visita_concluida"
  | "visitas_pendentes"
  | "visita_prioritaria";

export type NotificationRecord = {
  id: string;
  company_id: string;
  recipient_id: string;
  actor_id: string | null;
  type: NotificationType;
  title: string;
  body: string;
  url: string | null;
  metadata: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
};

export type PushSubscriptionPayload = {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
};
