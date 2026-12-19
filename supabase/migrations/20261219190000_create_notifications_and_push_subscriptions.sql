-- Migration: Sistema de Notificações (In-App + Realtime + Web Push)
-- Cria as tabelas public.notifications e public.push_subscriptions com isolamento multiempresa (RLS),
-- índices otimizados, deduplicação para lembretes recorrentes e publicação no Supabase Realtime.

-- 1. Tabela de notificações (Sininho In-App + Tempo Real)
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('novo_chamado', 'visita_concluida', 'visitas_pendentes')),
  title text NOT NULL CHECK (char_length(btrim(title)) > 0 AND char_length(title) <= 140),
  body text NOT NULL CHECK (char_length(btrim(body)) > 0 AND char_length(body) <= 500),
  url text NULL CHECK (url IS NULL OR char_length(url) <= 300),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key text NULL CHECK (dedupe_key IS NULL OR char_length(dedupe_key) <= 200),
  read_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Índices para leitura rápida do sininho, contagem de não lidas, FKs e deduplicação de cron
CREATE INDEX IF NOT EXISTS notifications_recipient_created_idx
  ON public.notifications (recipient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS notifications_recipient_unread_idx
  ON public.notifications (recipient_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS notifications_company_created_idx
  ON public.notifications (company_id, created_at DESC);

CREATE INDEX IF NOT EXISTS notifications_actor_id_idx
  ON public.notifications (actor_id)
  WHERE actor_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_key_unique_idx
  ON public.notifications (dedupe_key)
  WHERE dedupe_key IS NOT NULL;

-- Impede que usuários autenticados alterem campos imutáveis da notificação (apenas read_at pode ser atualizado)
CREATE OR REPLACE FUNCTION public.guard_notifications_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.company_id IS DISTINCT FROM OLD.company_id
      OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
      OR NEW.actor_id IS DISTINCT FROM OLD.actor_id
      OR NEW.type IS DISTINCT FROM OLD.type
      OR NEW.title IS DISTINCT FROM OLD.title
      OR NEW.body IS DISTINCT FROM OLD.body
      OR NEW.url IS DISTINCT FROM OLD.url
      OR NEW.metadata IS DISTINCT FROM OLD.metadata
      OR NEW.dedupe_key IS DISTINCT FROM OLD.dedupe_key
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Apenas o status de leitura (read_at) pode ser alterado.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_notifications_update ON public.notifications;
CREATE TRIGGER trg_guard_notifications_update
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_notifications_update();

-- Grants e RLS em public.notifications (inserção feita somente pelo backend via service_role)
REVOKE ALL ON public.notifications FROM anon;
GRANT SELECT, UPDATE, DELETE ON public.notifications TO authenticated;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own"
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (
    recipient_id = (SELECT auth.uid())
    AND company_id = (SELECT public.user_company_id())
  );

DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own"
  ON public.notifications
  FOR UPDATE
  TO authenticated
  USING (
    recipient_id = (SELECT auth.uid())
    AND company_id = (SELECT public.user_company_id())
  )
  WITH CHECK (
    recipient_id = (SELECT auth.uid())
    AND company_id = (SELECT public.user_company_id())
  );

DROP POLICY IF EXISTS "notifications_delete_own" ON public.notifications;
CREATE POLICY "notifications_delete_own"
  ON public.notifications
  FOR DELETE
  TO authenticated
  USING (
    recipient_id = (SELECT auth.uid())
    AND company_id = (SELECT public.user_company_id())
  );

-- Habilita Realtime filtrado por recipient_id para INSERT, UPDATE e DELETE
ALTER TABLE public.notifications REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;

-- 2. Tabela de inscrições de Web Push (dispositivos por usuário)
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL CHECK (char_length(btrim(endpoint)) > 0 AND char_length(endpoint) <= 2000),
  p256dh text NOT NULL CHECK (char_length(btrim(p256dh)) > 0),
  auth text NOT NULL CHECK (char_length(btrim(auth)) > 0),
  user_agent text NULL CHECK (user_agent IS NULL OR char_length(user_agent) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_endpoint_unique_idx
  ON public.push_subscriptions (endpoint);

CREATE INDEX IF NOT EXISTS push_subscriptions_user_id_idx
  ON public.push_subscriptions (user_id);

CREATE INDEX IF NOT EXISTS push_subscriptions_company_id_idx
  ON public.push_subscriptions (company_id);

CREATE OR REPLACE FUNCTION public.set_push_subscriptions_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_push_subscriptions_updated_at();

REVOKE ALL ON public.push_subscriptions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push_subscriptions_select_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_select_own"
  ON public.push_subscriptions
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND company_id = (SELECT public.user_company_id())
  );

DROP POLICY IF EXISTS "push_subscriptions_insert_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_insert_own"
  ON public.push_subscriptions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND company_id = (SELECT public.user_company_id())
  );

DROP POLICY IF EXISTS "push_subscriptions_update_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_update_own"
  ON public.push_subscriptions
  FOR UPDATE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND company_id = (SELECT public.user_company_id())
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND company_id = (SELECT public.user_company_id())
  );

DROP POLICY IF EXISTS "push_subscriptions_delete_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_delete_own"
  ON public.push_subscriptions
  FOR DELETE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND company_id = (SELECT public.user_company_id())
  );
