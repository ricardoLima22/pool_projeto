-- Migration: Opção de prioridade em visitas agendadas (cleaning_schedules) e notificação visita_prioritaria

-- 1. Colunas de prioridade em public.cleaning_schedules
ALTER TABLE public.cleaning_schedules
  ADD COLUMN IF NOT EXISTS is_priority boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS priority_note text NULL,
  ADD COLUMN IF NOT EXISTS priority_set_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS priority_set_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.cleaning_schedules
  DROP CONSTRAINT IF EXISTS cleaning_schedules_priority_note_check;

ALTER TABLE public.cleaning_schedules
  ADD CONSTRAINT cleaning_schedules_priority_note_check
  CHECK (priority_note IS NULL OR char_length(priority_note) <= 200);

-- Índices para ordenação da rota diária por prioridade e FK priority_set_by
CREATE INDEX IF NOT EXISTS cleaning_schedules_company_date_priority_idx
  ON public.cleaning_schedules (company_id, data_agendada, is_priority DESC, priority_set_at ASC);

CREATE INDEX IF NOT EXISTS cleaning_schedules_priority_set_by_idx
  ON public.cleaning_schedules (priority_set_by)
  WHERE priority_set_by IS NOT NULL;

-- Habilita Realtime em cleaning_schedules para atualizar o painel do funcionário ao vivo
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'cleaning_schedules'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.cleaning_schedules;
  END IF;
END $$;

-- 2. Permite o novo tipo de notificação 'visita_prioritaria' em public.notifications
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('novo_chamado', 'visita_concluida', 'visitas_pendentes', 'visita_prioritaria'));
