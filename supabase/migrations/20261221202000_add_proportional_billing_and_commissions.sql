-- Migration: Primeira Cobrança Proporcional, Comissões por Cliente (40%/50%) e Controle de Repasses
-- Reutiliza public.customers e public.customer_payments preservando 100% do histórico existente.

-- 1. Evolução de public.customers
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS data_inicio_servico date NULL,
  ADD COLUMN IF NOT EXISTS comissao_percentual numeric(5,2) NULL;

ALTER TABLE public.customers
  DROP CONSTRAINT IF EXISTS customers_comissao_percentual_check;

ALTER TABLE public.customers
  ADD CONSTRAINT customers_comissao_percentual_check
  CHECK (comissao_percentual IS NULL OR comissao_percentual IN (40, 50));

-- Padroniza precisão monetária em customers.price (real -> numeric(12,2))
ALTER TABLE public.customers
  ALTER COLUMN price TYPE numeric(12,2)
  USING CASE WHEN price IS NULL THEN NULL ELSE ROUND(price::numeric, 2) END;

-- 2. Evolução de public.customer_payments (fonte única para cobranças proporcionais, mensalidades, comissões e repasses)
ALTER TABLE public.customer_payments
  ADD COLUMN IF NOT EXISTS tipo_cobranca text NOT NULL DEFAULT 'mensalidade',
  ADD COLUMN IF NOT EXISTS data_vencimento date NULL,
  ADD COLUMN IF NOT EXISTS periodo_inicio date NULL,
  ADD COLUMN IF NOT EXISTS periodo_fim date NULL,
  ADD COLUMN IF NOT EXISTS dias_proporcionais smallint NULL,
  ADD COLUMN IF NOT EXISTS funcionario_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS comissao_percentual numeric(5,2) NULL,
  ADD COLUMN IF NOT EXISTS comissao_valor numeric(12,2) NULL,
  ADD COLUMN IF NOT EXISTS valor_empresa numeric(12,2) NULL,
  ADD COLUMN IF NOT EXISTS data_repasse_prevista date NULL,
  ADD COLUMN IF NOT EXISTS status_repasse text NOT NULL DEFAULT 'pendente',
  ADD COLUMN IF NOT EXISTS repassado_em timestamptz NULL,
  ADD COLUMN IF NOT EXISTS repassado_por uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS repasse_observacao text NULL;

-- Permite cobranças pendentes (ex.: primeira cobrança proporcional aguardando baixa manual)
ALTER TABLE public.customer_payments
  ALTER COLUMN data_pagamento DROP NOT NULL;

ALTER TABLE public.customer_payments
  DROP CONSTRAINT IF EXISTS customer_payments_status_check;

ALTER TABLE public.customer_payments
  ADD CONSTRAINT customer_payments_status_check
  CHECK (status IN ('pendente', 'confirmado', 'cancelado'));

ALTER TABLE public.customer_payments
  DROP CONSTRAINT IF EXISTS customer_payments_data_pagamento_check;

ALTER TABLE public.customer_payments
  ADD CONSTRAINT customer_payments_data_pagamento_check
  CHECK ((status = 'confirmado' AND data_pagamento IS NOT NULL) OR status IN ('pendente', 'cancelado'));

ALTER TABLE public.customer_payments
  DROP CONSTRAINT IF EXISTS customer_payments_tipo_cobranca_check;

ALTER TABLE public.customer_payments
  ADD CONSTRAINT customer_payments_tipo_cobranca_check
  CHECK (tipo_cobranca IN ('proporcional', 'mensalidade'));

ALTER TABLE public.customer_payments
  DROP CONSTRAINT IF EXISTS customer_payments_dias_proporcionais_check;

ALTER TABLE public.customer_payments
  ADD CONSTRAINT customer_payments_dias_proporcionais_check
  CHECK (dias_proporcionais IS NULL OR (dias_proporcionais >= 1 AND dias_proporcionais <= 31));

ALTER TABLE public.customer_payments
  DROP CONSTRAINT IF EXISTS customer_payments_periodo_range_check;

ALTER TABLE public.customer_payments
  ADD CONSTRAINT customer_payments_periodo_range_check
  CHECK (periodo_inicio IS NULL OR periodo_fim IS NULL OR periodo_fim >= periodo_inicio);

ALTER TABLE public.customer_payments
  DROP CONSTRAINT IF EXISTS customer_payments_comissao_percentual_check;

ALTER TABLE public.customer_payments
  ADD CONSTRAINT customer_payments_comissao_percentual_check
  CHECK (comissao_percentual IS NULL OR comissao_percentual IN (0, 40, 50));

ALTER TABLE public.customer_payments
  DROP CONSTRAINT IF EXISTS customer_payments_comissao_valor_check;

ALTER TABLE public.customer_payments
  ADD CONSTRAINT customer_payments_comissao_valor_check
  CHECK (comissao_valor IS NULL OR comissao_valor >= 0);

ALTER TABLE public.customer_payments
  DROP CONSTRAINT IF EXISTS customer_payments_valor_empresa_check;

ALTER TABLE public.customer_payments
  ADD CONSTRAINT customer_payments_valor_empresa_check
  CHECK (valor_empresa IS NULL OR valor_empresa >= 0);

ALTER TABLE public.customer_payments
  DROP CONSTRAINT IF EXISTS customer_payments_status_repasse_check;

ALTER TABLE public.customer_payments
  ADD CONSTRAINT customer_payments_status_repasse_check
  CHECK (status_repasse IN ('nao_aplicavel', 'pendente', 'repassado'));

-- Substitui índice único antigo para permitir 1 proporcional + 1 mensalidade no mesmo mês sem duplicatas
DROP INDEX IF EXISTS public.customer_payments_unique_active_period_idx;

CREATE UNIQUE INDEX IF NOT EXISTS customer_payments_unique_active_period_type_idx
  ON public.customer_payments (company_id, customer_id, periodo_referencia, tipo_cobranca)
  WHERE status IN ('pendente', 'confirmado');

-- Garante no máximo 1 primeira cobrança proporcional ativa por cliente
CREATE UNIQUE INDEX IF NOT EXISTS customer_payments_unique_active_proportional_idx
  ON public.customer_payments (company_id, customer_id)
  WHERE tipo_cobranca = 'proporcional' AND status IN ('pendente', 'confirmado');

-- Índices para consultas de repasses e integridade de FKs
CREATE INDEX IF NOT EXISTS customer_payments_company_repasse_idx
  ON public.customer_payments (company_id, data_repasse_prevista, funcionario_id);

CREATE INDEX IF NOT EXISTS customer_payments_funcionario_id_idx
  ON public.customer_payments (funcionario_id)
  WHERE funcionario_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS customer_payments_repassado_por_idx
  ON public.customer_payments (repassado_por)
  WHERE repassado_por IS NOT NULL;

-- Atualiza RLS de INSERT em customer_payments para aceitar status 'pendente' (proporcional) ou 'confirmado' (baixa manual)
DROP POLICY IF EXISTS "customer_payments_insert_dono" ON public.customer_payments;
CREATE POLICY "customer_payments_insert_dono"
  ON public.customer_payments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
    AND status IN ('pendente', 'confirmado')
    AND EXISTS (
      SELECT 1
      FROM public.customers c
      WHERE c.id = customer_id
        AND c.company_id = (SELECT public.user_company_id())
    )
  );

-- Permite ao funcionário visualizar apenas seus próprios lançamentos de comissão (somente leitura)
DROP POLICY IF EXISTS "customer_payments_select_funcionario_own" ON public.customer_payments;
CREATE POLICY "customer_payments_select_funcionario_own"
  ON public.customer_payments
  FOR SELECT
  TO authenticated
  USING (
    company_id = (SELECT public.user_company_id())
    AND funcionario_id = (SELECT auth.uid())
  );

-- 3. Vincula opcionalmente logs de WhatsApp ao tipo de cobrança / lançamento específico
ALTER TABLE public.payment_whatsapp_logs
  ADD COLUMN IF NOT EXISTS payment_id uuid NULL REFERENCES public.customer_payments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tipo_cobranca text NULL;

ALTER TABLE public.payment_whatsapp_logs
  DROP CONSTRAINT IF EXISTS payment_whatsapp_logs_tipo_cobranca_check;

ALTER TABLE public.payment_whatsapp_logs
  ADD CONSTRAINT payment_whatsapp_logs_tipo_cobranca_check
  CHECK (tipo_cobranca IS NULL OR tipo_cobranca IN ('proporcional', 'mensalidade'));

CREATE INDEX IF NOT EXISTS payment_whatsapp_logs_payment_id_idx
  ON public.payment_whatsapp_logs (payment_id)
  WHERE payment_id IS NOT NULL;
