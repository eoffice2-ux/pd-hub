-- ============================================================================
-- 03_restore_eoffice2_student_type.sql
-- Milestone: dev-pt-09e-hotfix-3
-- Purpose:
--   Restore "trainee type" = 'Student' for shared test/functional account
--   eoffice2@eiu.edu.vn so it intentionally previews the Student view across
--   all 4 portals, while keeping account_type = 'service_account' so KPI
--   views (public.v_active_trainees) and PIN lockout (403) remain enforced.
--
-- Non-destructive Rollback SQL:
--   BEGIN;
--   UPDATE public."pdc_trainee general profile"
--   SET "trainee type" = NULL
--   WHERE LOWER(TRIM("trainee email"::text)) = 'eoffice2@eiu.edu.vn'
--     AND "account_type" = 'service_account';
--   COMMIT;
-- ============================================================================

BEGIN;

UPDATE public."pdc_trainee general profile"
SET "trainee type" = 'Student'
WHERE LOWER(TRIM("trainee email"::text)) = 'eoffice2@eiu.edu.vn'
  AND "account_type" = 'service_account';

COMMIT;
