-- ============================================================================
-- 02_unified_profile_kpi_isolation.sql
-- Milestone: dev-pt-09b-db-unified-profile-kpi
-- Purpose:
--   1. Add account_type classification ('person' | 'service_account') on
--      public."pdc_trainee general profile" (no NOT NULL drops needed).
--   2. Classify shared functional account eoffice2@eiu.edu.vn as
--      'service_account' and clear legacy 'Student' trainee type.
--   3. Create KPI-isolated view public.v_active_trainees (Option A:
--      account_type = 'person' AND >= 1 non-withdrawn enrollment).
--   4. Assign ownership & SELECT privilege to Hyperdrive role (appsheet)
--      plus readonly_user.
--   5. Clear stale EIU departments from the 1 non-EIU enterprise row in
--      public.pdc_user_roles (hung.leminh89@gmail.com), preserving
--      "traineeType": "all".
--
-- Pre-migration snapshots (captured read-only on 2026-12-29):
--   - public."pdc_trainee general profile":
--       email = 'eoffice2@eiu.edu.vn', trainee type = 'Student'
--   - public.pdc_user_roles:
--       email = 'hung.leminh89@gmail.com', company_id = 'b6bcd918',
--       company_name = 'CÔNG TY TNHH JAKOB SÀI GÒN',
--       client_scope = '{"departments": ["T0001"], "traineeType": "all"}'::jsonb
--
-- Non-destructive Rollback SQL:
--   BEGIN;
--   DROP VIEW IF EXISTS public.v_active_trainees;
--   ALTER TABLE public."pdc_trainee general profile"
--     DROP CONSTRAINT IF EXISTS chk_pdc_trainee_account_type;
--   ALTER TABLE public."pdc_trainee general profile"
--     DROP COLUMN IF EXISTS "account_type";
--   UPDATE public."pdc_trainee general profile"
--     SET "trainee type" = 'Student'
--     WHERE LOWER(TRIM("trainee email"::text)) = 'eoffice2@eiu.edu.vn';
--   UPDATE public.pdc_user_roles
--     SET "client_scope" = '{"departments": ["T0001"], "traineeType": "all"}'::jsonb
--     WHERE LOWER(TRIM("email")) = 'hung.leminh89@gmail.com';
--   COMMIT;
-- ============================================================================

BEGIN;

-- 1. Add account_type classification on personal profile table
ALTER TABLE public."pdc_trainee general profile"
  ADD COLUMN IF NOT EXISTS "account_type" VARCHAR(30) NOT NULL DEFAULT 'person';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_pdc_trainee_account_type'
  ) THEN
    ALTER TABLE public."pdc_trainee general profile"
      ADD CONSTRAINT chk_pdc_trainee_account_type
      CHECK ("account_type" IN ('person', 'service_account'));
  END IF;
END $$;

-- 2. Classify eoffice2@eiu.edu.vn as service_account and clear incorrect 'Student' trainee type
UPDATE public."pdc_trainee general profile"
SET "account_type" = 'service_account',
    "trainee type" = CASE
      WHEN LOWER(TRIM(COALESCE("trainee type", ''))) = 'student' THEN NULL
      ELSE "trainee type"
    END
WHERE LOWER(TRIM("trainee email"::text)) = 'eoffice2@eiu.edu.vn';

-- 3. Create KPI-isolated Active Trainees View (Option A)
CREATE OR REPLACE VIEW public.v_active_trainees AS
SELECT t.*
FROM public."pdc_trainee general profile" t
WHERE COALESCE(t."account_type", 'person') = 'person'
  AND EXISTS (
    SELECT 1
    FROM public."pdc_section attendee management" sa
    WHERE COALESCE(LOWER(TRIM(sa."registration status"::text)), '') <> 'withdrawn'
      AND LOWER(TRIM(sa."trainee id"::text)) IN (
        LOWER(TRIM(t."trainee email"::text)),
        LOWER(TRIM(t."trainee id"::text))
      )
  );

-- 4. Set ownership & GRANT SELECT for Cloudflare Hyperdrive role (appsheet) + readonly_user
ALTER VIEW public.v_active_trainees OWNER TO appsheet;
GRANT SELECT ON public.v_active_trainees TO appsheet, readonly_user;

-- 5. Clean stale EIU departments from hung.leminh89@gmail.com while preserving "traineeType": "all"
UPDATE public.pdc_user_roles
SET "client_scope" = jsonb_set(COALESCE("client_scope", '{}'::jsonb), '{departments}', '[]'::jsonb, true)
WHERE LOWER(TRIM("email")) = 'hung.leminh89@gmail.com'
  AND UPPER(TRIM(COALESCE("company_id"::text, ''))) <> 'EIU';

COMMIT;
