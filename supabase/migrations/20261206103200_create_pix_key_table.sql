-- Migration: Cadastro de Chaves Pix por Empresa (tabela pix_key)

CREATE TABLE IF NOT EXISTS public.pix_key (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) > 0 AND char_length(name) <= 80),
  pix_key text NOT NULL CHECK (char_length(btrim(pix_key)) > 0 AND char_length(pix_key) <= 140),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Impede o cadastro de chaves Pix duplicadas dentro da mesma empresa
CREATE UNIQUE INDEX IF NOT EXISTS pix_key_company_unique_value_idx
  ON public.pix_key (company_id, lower(btrim(pix_key)));

CREATE INDEX IF NOT EXISTS pix_key_company_name_idx
  ON public.pix_key (company_id, name);

-- Trigger de updated_at com search_path fixo
CREATE OR REPLACE FUNCTION public.set_pix_key_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pix_key_updated_at ON public.pix_key;
CREATE TRIGGER trg_pix_key_updated_at
  BEFORE UPDATE ON public.pix_key
  FOR EACH ROW
  EXECUTE FUNCTION public.set_pix_key_updated_at();

-- Grants e RLS (isolamento estrito por company_id + permissão Dono/Admin)
REVOKE ALL ON public.pix_key FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pix_key TO authenticated;

ALTER TABLE public.pix_key ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pix_key_select_dono" ON public.pix_key;
CREATE POLICY "pix_key_select_dono"
  ON public.pix_key
  FOR SELECT
  TO authenticated
  USING (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  );

DROP POLICY IF EXISTS "pix_key_insert_dono" ON public.pix_key;
CREATE POLICY "pix_key_insert_dono"
  ON public.pix_key
  FOR INSERT
  TO authenticated
  WITH CHECK (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  );

DROP POLICY IF EXISTS "pix_key_update_dono" ON public.pix_key;
CREATE POLICY "pix_key_update_dono"
  ON public.pix_key
  FOR UPDATE
  TO authenticated
  USING (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  )
  WITH CHECK (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  );

DROP POLICY IF EXISTS "pix_key_delete_dono" ON public.pix_key;
CREATE POLICY "pix_key_delete_dono"
  ON public.pix_key
  FOR DELETE
  TO authenticated
  USING (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  );
