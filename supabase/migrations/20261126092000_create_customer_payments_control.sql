-- Migration: Controle Mensal de Pagamentos dos Clientes
-- Adiciona dia_pagamento em customers, cria customer_payments (com soft-estorno e unicidade por período)
-- e cria payment_whatsapp_logs para auditoria e prevenção de disparos duplicados.

-- 1. Adicionar campo dia_pagamento na tabela customers (compatível com clientes existentes)
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS dia_pagamento smallint NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'customers_dia_pagamento_check'
      AND conrelid = 'public.customers'::regclass
  ) THEN
    ALTER TABLE public.customers
      ADD CONSTRAINT customers_dia_pagamento_check
      CHECK (dia_pagamento IS NULL OR (dia_pagamento >= 1 AND dia_pagamento <= 31));
  END IF;
END $$;

-- 2. Tabela persistente de controle mensal de pagamentos dos clientes
CREATE TABLE IF NOT EXISTS public.customer_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  periodo_referencia text NOT NULL CHECK (periodo_referencia ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text NOT NULL DEFAULT 'confirmado' CHECK (status IN ('confirmado', 'cancelado')),
  data_pagamento date NOT NULL,
  valor_referencia numeric(12,2) NULL CHECK (valor_referencia IS NULL OR valor_referencia >= 0),
  observacao text NULL,
  confirmado_por uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancelado_por uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancelado_em timestamptz NULL,
  motivo_cancelamento text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Impede confirmações duplicadas para o mesmo cliente e mês, preservando histórico de estornos/cancelamentos
CREATE UNIQUE INDEX IF NOT EXISTS customer_payments_unique_active_period_idx
  ON public.customer_payments (company_id, customer_id, periodo_referencia)
  WHERE status = 'confirmado';

CREATE INDEX IF NOT EXISTS customer_payments_company_period_idx
  ON public.customer_payments (company_id, periodo_referencia);

CREATE INDEX IF NOT EXISTS customer_payments_customer_id_idx
  ON public.customer_payments (customer_id);

CREATE INDEX IF NOT EXISTS customer_payments_confirmado_por_idx
  ON public.customer_payments (confirmado_por);

CREATE INDEX IF NOT EXISTS customer_payments_cancelado_por_idx
  ON public.customer_payments (cancelado_por);

-- Trigger de updated_at com search_path fixo
CREATE OR REPLACE FUNCTION public.set_customer_payments_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customer_payments_updated_at ON public.customer_payments;
CREATE TRIGGER trg_customer_payments_updated_at
  BEFORE UPDATE ON public.customer_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_customer_payments_updated_at();

-- Grants e RLS (isolamento por company_id + permissão exclusiva Dono/Admin)
REVOKE ALL ON public.customer_payments FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.customer_payments TO authenticated;

ALTER TABLE public.customer_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_payments_select_dono" ON public.customer_payments;
CREATE POLICY "customer_payments_select_dono"
  ON public.customer_payments
  FOR SELECT
  TO authenticated
  USING (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  );

DROP POLICY IF EXISTS "customer_payments_insert_dono" ON public.customer_payments;
CREATE POLICY "customer_payments_insert_dono"
  ON public.customer_payments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
    AND status = 'confirmado'
    AND EXISTS (
      SELECT 1
      FROM public.customers c
      WHERE c.id = customer_id
        AND c.company_id = (SELECT public.user_company_id())
    )
  );

DROP POLICY IF EXISTS "customer_payments_update_dono" ON public.customer_payments;
CREATE POLICY "customer_payments_update_dono"
  ON public.customer_payments
  FOR UPDATE
  TO authenticated
  USING (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  )
  WITH CHECK (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
    AND EXISTS (
      SELECT 1
      FROM public.customers c
      WHERE c.id = customer_id
        AND c.company_id = (SELECT public.user_company_id())
    )
  );

-- 3. Registro de envios de cobrança pelo WhatsApp (auditoria + proteção contra disparos duplicados)
CREATE TABLE IF NOT EXISTS public.payment_whatsapp_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  periodo_referencia text NOT NULL CHECK (periodo_referencia ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  telefone_destino text NOT NULL,
  mensagem text NOT NULL,
  status_envio text NOT NULL CHECK (status_envio IN ('disparado', 'erro')),
  erro_detalhe text NULL,
  enviado_por uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payment_whatsapp_logs_company_period_idx
  ON public.payment_whatsapp_logs (company_id, periodo_referencia, created_at DESC);

CREATE INDEX IF NOT EXISTS payment_whatsapp_logs_customer_created_idx
  ON public.payment_whatsapp_logs (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS payment_whatsapp_logs_enviado_por_idx
  ON public.payment_whatsapp_logs (enviado_por);

REVOKE ALL ON public.payment_whatsapp_logs FROM anon;
GRANT SELECT, INSERT ON public.payment_whatsapp_logs TO authenticated;

ALTER TABLE public.payment_whatsapp_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payment_whatsapp_logs_select_dono" ON public.payment_whatsapp_logs;
CREATE POLICY "payment_whatsapp_logs_select_dono"
  ON public.payment_whatsapp_logs
  FOR SELECT
  TO authenticated
  USING (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  );

DROP POLICY IF EXISTS "payment_whatsapp_logs_insert_dono" ON public.payment_whatsapp_logs;
CREATE POLICY "payment_whatsapp_logs_insert_dono"
  ON public.payment_whatsapp_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
    AND EXISTS (
      SELECT 1
      FROM public.customers c
      WHERE c.id = customer_id
        AND c.company_id = (SELECT public.user_company_id())
    )
  );
