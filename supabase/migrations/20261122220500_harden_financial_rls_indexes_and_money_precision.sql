-- Migration: Harden RLS, add indexes, enforce NOT NULL on company_id, and standardize customers.price precision
-- NOTE: Run this in Supabase SQL Editor (or via supabase db push) to apply database-level hardening.

-- 1. Enforce NOT NULL on company_id in financial tables
ALTER TABLE public.expense_categories
  ALTER COLUMN company_id SET NOT NULL;

ALTER TABLE public.expenses
  ALTER COLUMN company_id SET NOT NULL;

-- 2. Restrict RLS on expenses and expense_categories to authenticated Dono/Admin of the same company
DROP POLICY IF EXISTS "expense_categories_company_isolation" ON public.expense_categories;
DROP POLICY IF EXISTS "expense_categories_dono_company_isolation" ON public.expense_categories;
CREATE POLICY "expense_categories_dono_company_isolation"
  ON public.expense_categories
  FOR ALL
  TO authenticated
  USING (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  )
  WITH CHECK (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  );

DROP POLICY IF EXISTS "expenses_company_isolation" ON public.expenses;
DROP POLICY IF EXISTS "expenses_dono_company_isolation" ON public.expenses;
CREATE POLICY "expenses_dono_company_isolation"
  ON public.expenses
  FOR ALL
  TO authenticated
  USING (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  )
  WITH CHECK (
    company_id = (SELECT public.user_company_id())
    AND (SELECT public.user_is_dono())
  );

-- 3. Add composite & FK indexes for financial queries and RLS performance
CREATE INDEX IF NOT EXISTS expenses_company_date_idx
  ON public.expenses (company_id, expense_date DESC);

CREATE INDEX IF NOT EXISTS expenses_company_recurrence_idx
  ON public.expenses (company_id, recurrence);

CREATE INDEX IF NOT EXISTS expenses_category_id_idx
  ON public.expenses (category_id);

CREATE INDEX IF NOT EXISTS expense_categories_company_id_idx
  ON public.expense_categories (company_id);

-- 4. Standardize monetary precision on customers.price (real -> numeric(12,2))
ALTER TABLE public.customers
  ALTER COLUMN price TYPE numeric(12,2)
  USING CASE WHEN price IS NULL THEN NULL ELSE ROUND(price::numeric, 2) END;
