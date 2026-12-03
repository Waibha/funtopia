-- ============================================================================
-- ARENA X 2.0 — SUPER-ADMIN DATA MANAGEMENT & ATOMIC DELETION SYSTEM
-- ============================================================================
-- Incremental, non-destructive schema & RPC migration.
-- Run after:
--   1. 20261202_complete_security_registration_setup.sql
--   2. 20261202_game_economy_attempts_and_approvals.sql
--
-- Features:
--   - Super-admin privilege separation ('coordinator' vs 'super_admin')
--   - Dedicated hashed private deletion passcode table (never plaintext)
--   - Fresh server-side re-authentication + confirmation phrase enforcement
--   - Atomic cascading deletion for:
--       * Individual participant (+ sessions, stats, entries, scores, coins)
--       * Individual redeemed registration code
--       * Individual permitted game attempt / history entry
--       * Full Reset Test Data (preserves games, admin accounts/sessions, schema, RLS, unused codes by default)
--   - Minimal non-PII security audit logging
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Privilege levels for passkeys, coordinators & admin sessions
ALTER TABLE public.admin_passkeys
  ADD COLUMN IF NOT EXISTS privilege_level TEXT NOT NULL DEFAULT 'coordinator';

ALTER TABLE public.admin_coordinators
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'coordinator';

ALTER TABLE public.admin_sessions
  ADD COLUMN IF NOT EXISTS privilege_level TEXT NOT NULL DEFAULT 'coordinator';

-- Mark the Master Passkey as super_admin; operator passkey remains ordinary coordinator
UPDATE public.admin_passkeys
SET privilege_level = 'super_admin'
WHERE passkey_hash = '10719878e0a5386a3d3b207636abfe3edb14069ae56c831dc54ced40b8b752df';

UPDATE public.admin_passkeys
SET privilege_level = 'coordinator'
WHERE passkey_hash = 'adf7f07c08e82e70ee5aca8d7fab6b63444e71498645a587c2943d6d1706d3a5'
  AND privilege_level IS DISTINCT FROM 'coordinator';

-- 2. Private Hashed Deletion Passcodes Table (Zero plaintext secrets, Zero public access)
--    DB owners may insert additional hashed passcodes in SQL Editor via:
--    INSERT INTO public.admin_deletion_passcodes (secret_hash, label)
--    VALUES (encode(digest('<PRIVATE_PASSCODE>', 'sha256'), 'hex'), 'Primary Deletion Passcode');
CREATE TABLE IF NOT EXISTS public.admin_deletion_passcodes (
  secret_hash TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT 'Super-Admin Deletion Secret',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.admin_deletion_passcodes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_deletion_passcodes FROM PUBLIC, anon, authenticated;

-- Idempotency log for destructive operations to prevent duplicate submissions
CREATE TABLE IF NOT EXISTS public.admin_destructive_ops (
  idempotency_key TEXT PRIMARY KEY,
  operation TEXT NOT NULL,
  actor TEXT NOT NULL,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.admin_destructive_ops ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_destructive_ops FROM PUBLIC, anon, authenticated;

-- 3. Update admin_login_atomic & validate_admin_session_atomic to propagate privilege role
CREATE OR REPLACE FUNCTION public.admin_login_atomic(
  p_passkey_hash TEXT,
  p_operator_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_clean_email TEXT;
  v_rl JSONB;
  v_coord RECORD;
  v_pk RECORD;
  v_role TEXT := 'coordinator';
  v_token TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_expires TIMESTAMPTZ := v_now + INTERVAL '8 hours';
BEGIN
  v_clean_email := LOWER(NULLIF(TRIM(COALESCE(p_operator_email, '')), ''));
  IF v_clean_email IS NULL THEN
    v_clean_email := 'operator@arenax.realm';
  END IF;

  v_rl := public._check_rate_limit('adm_login:' || v_clean_email, 5, 300, 120);
  IF NOT COALESCE((v_rl->>'allowed')::BOOLEAN, false) THEN
    RETURN jsonb_build_object('success', false, 'error', v_rl->>'error');
  END IF;

  SELECT * INTO v_coord FROM public.admin_coordinators WHERE operator_email = v_clean_email;
  IF FOUND AND (v_coord.is_active = false OR v_coord.revoked_at IS NOT NULL) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Coordinator access has been revoked.');
  END IF;

  SELECT * INTO v_pk
  FROM public.admin_passkeys
  WHERE passkey_hash = LOWER(TRIM(COALESCE(p_passkey_hash, ''))) AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    PERFORM public._record_rate_failure('adm_login:' || v_clean_email, 5, 120);
    INSERT INTO public.security_audit_log (id, action, actor, details, created_at)
    VALUES ('aud-' || replace(gen_random_uuid()::text, '-', ''), 'ADMIN_LOGIN_FAILED', v_clean_email, '{}'::jsonb, v_now);
    RETURN jsonb_build_object('success', false, 'error', 'ACCESS DENIED: Invalid administrator passkey.');
  END IF;

  v_role := CASE
    WHEN v_pk.privilege_level = 'super_admin' OR (v_coord.role = 'super_admin') THEN 'super_admin'
    ELSE 'coordinator'
  END;

  DELETE FROM public.auth_rate_limits WHERE scope_key = 'adm_login:' || v_clean_email;

  INSERT INTO public.admin_coordinators (operator_email, role, is_active, updated_at)
  VALUES (v_clean_email, v_role, true, v_now)
  ON CONFLICT (operator_email) DO UPDATE
    SET role = CASE WHEN EXCLUDED.role = 'super_admin' THEN 'super_admin' ELSE public.admin_coordinators.role END,
        updated_at = EXCLUDED.updated_at;

  v_token := 'adm-' || encode(digest(random()::text || clock_timestamp()::text || v_clean_email, 'sha256'), 'hex');
  INSERT INTO public.admin_sessions (token, operator_email, privilege_level, expires_at)
  VALUES (v_token, v_clean_email, v_role, v_expires);

  INSERT INTO public.security_audit_log (id, action, actor, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'ADMIN_LOGIN_SUCCESS',
    v_clean_email,
    jsonb_build_object('role', v_role),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'token', v_token,
    'operator', v_clean_email,
    'role', v_role,
    'expiresAt', FLOOR(EXTRACT(EPOCH FROM v_expires) * 1000)::BIGINT
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_admin_session_atomic(p_admin_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_sess RECORD;
  v_operator TEXT;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  SELECT privilege_level INTO v_sess
  FROM public.admin_sessions
  WHERE token = p_admin_token
  LIMIT 1;

  RETURN jsonb_build_object(
    'valid', true,
    'operator', v_operator,
    'role', COALESCE(v_sess.privilege_level, 'coordinator')
  );
END;
$$;

-- 4. Internal Super-Admin + Fresh Passcode Re-Auth Verifier (Private; never callable by clients)
CREATE OR REPLACE FUNCTION public._verify_super_admin_destructive_auth(
  p_admin_token TEXT,
  p_reauth_hash TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_sess RECORD;
  v_coord RECORD;
  v_rl JSONB;
  v_clean_hash TEXT := lower(trim(COALESCE(p_reauth_hash, '')));
  v_is_super_session BOOLEAN := false;
  v_reauth_valid BOOLEAN := false;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Valid administrator session required.';
  END IF;

  SELECT * INTO v_sess
  FROM public.admin_sessions
  WHERE token = p_admin_token
    AND revoked_at IS NULL
    AND expires_at > timezone('utc'::text, now())
  LIMIT 1;

  SELECT * INTO v_coord
  FROM public.admin_coordinators
  WHERE operator_email = v_operator
  LIMIT 1;

  v_is_super_session := (
    COALESCE(v_sess.privilege_level, 'coordinator') = 'super_admin'
    OR COALESCE(v_coord.role, 'coordinator') = 'super_admin'
  );

  IF NOT v_is_super_session THEN
    INSERT INTO public.security_audit_log (id, action, actor, details)
    VALUES (
      'aud-' || replace(gen_random_uuid()::text, '-', ''),
      'DESTRUCTIVE_ACTION_FORBIDDEN',
      v_operator,
      jsonb_build_object('reason', 'non_super_admin')
    );
    RAISE EXCEPTION 'FORBIDDEN: Only super-admin accounts may perform destructive data management.';
  END IF;

  v_rl := public._check_rate_limit('super_del:' || v_operator, 5, 300, 180);
  IF NOT COALESCE((v_rl->>'allowed')::BOOLEAN, false) THEN
    RAISE EXCEPTION '%', COALESCE(v_rl->>'error', 'Too many destructive authorization failures. Wait 3 minutes.');
  END IF;

  IF length(v_clean_hash) <> 64 OR v_clean_hash !~ '^[0-9a-f]{64}$' THEN
    PERFORM public._record_rate_failure('super_del:' || v_operator, 5, 180);
    RAISE EXCEPTION 'Fresh super-admin re-authentication or private deletion passcode is required.';
  END IF;

  -- Check either active private deletion passcodes OR active super_admin passkeys
  SELECT EXISTS (
    SELECT 1 FROM public.admin_deletion_passcodes
    WHERE secret_hash = v_clean_hash AND is_active = true
  ) OR EXISTS (
    SELECT 1 FROM public.admin_passkeys
    WHERE passkey_hash = v_clean_hash AND privilege_level = 'super_admin' AND is_active = true
  ) INTO v_reauth_valid;

  IF NOT v_reauth_valid THEN
    PERFORM public._record_rate_failure('super_del:' || v_operator, 5, 180);
    INSERT INTO public.security_audit_log (id, action, actor, details)
    VALUES (
      'aud-' || replace(gen_random_uuid()::text, '-', ''),
      'DESTRUCTIVE_REAUTH_FAILED',
      v_operator,
      '{}'::jsonb
    );
    RAISE EXCEPTION 'ACCESS DENIED: Invalid super-admin re-authentication or deletion passcode.';
  END IF;

  DELETE FROM public.auth_rate_limits WHERE scope_key = 'super_del:' || v_operator;
  RETURN v_operator;
END;
$$;

REVOKE ALL ON FUNCTION public._verify_super_admin_destructive_auth(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- 5. RPC: Preview Affected Record Counts (Super-Admin only)
CREATE OR REPLACE FUNCTION public.preview_admin_data_management_atomic(p_admin_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_sess RECORD;
  v_coord RECORD;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED: Valid coordinator session required.');
  END IF;

  SELECT privilege_level INTO v_sess FROM public.admin_sessions WHERE token = p_admin_token LIMIT 1;
  SELECT role INTO v_coord FROM public.admin_coordinators WHERE operator_email = v_operator LIMIT 1;

  IF COALESCE(v_sess.privilege_level, 'coordinator') <> 'super_admin'
     AND COALESCE(v_coord.role, 'coordinator') <> 'super_admin' THEN
    RETURN jsonb_build_object('success', false, 'error', 'FORBIDDEN: Super-admin access required.');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'counts', jsonb_build_object(
      'participants', (SELECT COUNT(*)::INT FROM public.participants),
      'participantSessions', (SELECT COUNT(*)::INT FROM public.participant_sessions),
      'participantGameStats', (SELECT COUNT(*)::INT FROM public.participant_game_stats),
      'gameEntries', (SELECT COUNT(*)::INT FROM public.game_entries),
      'scoreTransactions', (SELECT COUNT(*)::INT FROM public.score_transactions),
      'coinTransactions', (SELECT COUNT(*)::INT FROM public.coin_transactions),
      'redeemedCodes', (SELECT COUNT(*)::INT FROM public.registration_codes WHERE status = 'redeemed'),
      'revokedCodes', (SELECT COUNT(*)::INT FROM public.registration_codes WHERE status = 'revoked'),
      'unusedCodes', (SELECT COUNT(*)::INT FROM public.registration_codes WHERE status = 'unused'),
      'gamesPreserved', (SELECT COUNT(*)::INT FROM public.games)
    )
  );
END;
$$;

-- 6. RPC: Atomic Individual Participant Deletion (Cascading, zero leftover PII in audit)
CREATE OR REPLACE FUNCTION public.delete_participant_cascade_atomic(
  p_participant_id TEXT,
  p_admin_token TEXT,
  p_reauth_hash TEXT,
  p_confirm_phrase TEXT,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_idem TEXT := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  v_existing_op RECORD;
  v_target RECORD;
  v_del_sessions INT := 0;
  v_del_stats INT := 0;
  v_del_entries INT := 0;
  v_del_scores INT := 0;
  v_del_coins INT := 0;
  v_unlinked_codes INT := 0;
  v_summary JSONB;
BEGIN
  IF UPPER(TRIM(COALESCE(p_confirm_phrase, ''))) <> 'DELETE' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Confirmation phrase mismatch. Type DELETE to confirm.');
  END IF;

  v_operator := public._verify_super_admin_destructive_auth(p_admin_token, p_reauth_hash);

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing_op FROM public.admin_destructive_ops WHERE idempotency_key = v_idem LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('success', true, 'idempotent', true, 'deleted', v_existing_op.summary);
    END IF;
  END IF;

  SELECT id INTO v_target FROM public.participants WHERE id = p_participant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Participant record not found.');
  END IF;

  -- Delete dependent child records cleanly inside single atomic transaction
  DELETE FROM public.participant_sessions WHERE participant_id = p_participant_id;
  GET DIAGNOSTICS v_del_sessions = ROW_COUNT;

  DELETE FROM public.participant_game_stats WHERE participant_id = p_participant_id;
  GET DIAGNOSTICS v_del_stats = ROW_COUNT;

  DELETE FROM public.game_entries WHERE participant_id = p_participant_id;
  GET DIAGNOSTICS v_del_entries = ROW_COUNT;

  DELETE FROM public.score_transactions WHERE participant_id = p_participant_id;
  GET DIAGNOSTICS v_del_scores = ROW_COUNT;

  DELETE FROM public.coin_transactions WHERE participant_id = p_participant_id;
  GET DIAGNOSTICS v_del_coins = ROW_COUNT;

  -- Scrub deleted participant PII from consumed registration codes without re-enabling the code
  UPDATE public.registration_codes
  SET redeemed_by_participant_id = NULL,
      redeemed_by_name = '[deleted]'
  WHERE redeemed_by_participant_id = p_participant_id;
  GET DIAGNOSTICS v_unlinked_codes = ROW_COUNT;

  DELETE FROM public.participants WHERE id = p_participant_id;

  v_summary := jsonb_build_object(
    'participantDeleted', 1,
    'sessionsDeleted', v_del_sessions,
    'statsDeleted', v_del_stats,
    'gameEntriesDeleted', v_del_entries,
    'scoreTransactionsDeleted', v_del_scores,
    'coinTransactionsDeleted', v_del_coins,
    'redeemedCodesScrubbed', v_unlinked_codes
  );

  IF v_idem IS NOT NULL THEN
    INSERT INTO public.admin_destructive_ops (idempotency_key, operation, actor, summary, created_at)
    VALUES (v_idem, 'DELETE_PARTICIPANT', v_operator, v_summary, v_now)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  -- Minimal non-PII audit event
  INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'SUPERADMIN_DELETE_PARTICIPANT',
    v_operator,
    NULL,
    v_summary,
    v_now
  );

  RETURN jsonb_build_object('success', true, 'idempotent', false, 'deleted', v_summary);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

-- 7. RPC: Individual Redeemed Registration Code Deletion
CREATE OR REPLACE FUNCTION public.delete_redeemed_code_atomic(
  p_code_id TEXT,
  p_admin_token TEXT,
  p_reauth_hash TEXT,
  p_confirm_phrase TEXT,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_idem TEXT := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  v_existing_op RECORD;
  v_row public.registration_codes%ROWTYPE;
BEGIN
  IF UPPER(TRIM(COALESCE(p_confirm_phrase, ''))) <> 'DELETE' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Confirmation phrase mismatch. Type DELETE to confirm.');
  END IF;

  v_operator := public._verify_super_admin_destructive_auth(p_admin_token, p_reauth_hash);

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing_op FROM public.admin_destructive_ops WHERE idempotency_key = v_idem LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('success', true, 'idempotent', true, 'deletedCodeId', p_code_id);
    END IF;
  END IF;

  SELECT * INTO v_row FROM public.registration_codes WHERE id = p_code_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Registration code not found.');
  END IF;

  IF v_row.status <> 'redeemed' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Only redeemed registration codes can be deleted here. Revoke unused codes instead.'
    );
  END IF;

  DELETE FROM public.registration_codes WHERE id = v_row.id;

  IF v_idem IS NOT NULL THEN
    INSERT INTO public.admin_destructive_ops (idempotency_key, operation, actor, summary, created_at)
    VALUES (v_idem, 'DELETE_REDEEMED_CODE', v_operator, jsonb_build_object('codeId', v_row.id), v_now)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'SUPERADMIN_DELETE_REDEEMED_CODE',
    v_operator,
    v_row.id,
    jsonb_build_object('code_hint', v_row.code_hint),
    v_now
  );

  RETURN jsonb_build_object('success', true, 'idempotent', false, 'deletedCodeId', v_row.id);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

-- 8. RPC: Individual Permitted Game-Attempt / History Deletion
--    Permitted for pending / needs_review / lost attempts; blocks finalized WON attempts with XP ledger rewards
CREATE OR REPLACE FUNCTION public.delete_game_entry_atomic(
  p_entry_id TEXT,
  p_admin_token TEXT,
  p_reauth_hash TEXT,
  p_confirm_phrase TEXT,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_idem TEXT := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  v_existing_op RECORD;
  v_entry public.game_entries%ROWTYPE;
BEGIN
  IF UPPER(TRIM(COALESCE(p_confirm_phrase, ''))) <> 'DELETE' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Confirmation phrase mismatch. Type DELETE to confirm.');
  END IF;

  v_operator := public._verify_super_admin_destructive_auth(p_admin_token, p_reauth_hash);

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing_op FROM public.admin_destructive_ops WHERE idempotency_key = v_idem LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('success', true, 'idempotent', true, 'deletedEntryId', p_entry_id);
    END IF;
  END IF;

  SELECT * INTO v_entry FROM public.game_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Game history attempt not found.');
  END IF;

  IF v_entry.outcome = 'won' OR v_entry.reward_tx_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Deletion denied: approved WIN attempts with awarded leaderboard XP cannot be deleted individually. Use Reset Test Data to wipe test event data cleanly.'
    );
  END IF;

  DELETE FROM public.game_entries WHERE id = v_entry.id;

  UPDATE public.participant_game_stats
  SET total_attempts = GREATEST(0, COALESCE(total_attempts, 1) - 1),
      updated_at = v_now
  WHERE participant_id = v_entry.participant_id AND game_id = v_entry.game_id;

  IF v_idem IS NOT NULL THEN
    INSERT INTO public.admin_destructive_ops (idempotency_key, operation, actor, summary, created_at)
    VALUES (
      v_idem,
      'DELETE_GAME_ENTRY',
      v_operator,
      jsonb_build_object('entryId', v_entry.id, 'gameId', v_entry.game_id),
      v_now
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'SUPERADMIN_DELETE_GAME_ENTRY',
    v_operator,
    v_entry.id,
    jsonb_build_object('game_id', v_entry.game_id, 'outcome', v_entry.outcome),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'idempotent', false,
    'deletedEntryId', v_entry.id,
    'participantId', v_entry.participant_id,
    'gameId', v_entry.game_id
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

-- 9. RPC: Dedicated Atomic Bulk Reset Test Data
--    Preserves: games, admin_passkeys, admin_coordinators, admin_sessions, system_settings,
--               schema/indexes/constraints/RLS, and unused registration codes (unless explicitly requested)
CREATE OR REPLACE FUNCTION public.reset_test_data_atomic(
  p_admin_token TEXT,
  p_reauth_hash TEXT,
  p_confirm_phrase TEXT,
  p_include_unused_codes BOOLEAN DEFAULT false,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_idem TEXT := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  v_existing_op RECORD;
  v_del_entries INT := 0;
  v_del_stats INT := 0;
  v_del_scores INT := 0;
  v_del_coins INT := 0;
  v_del_sessions INT := 0;
  v_del_participants INT := 0;
  v_del_codes INT := 0;
  v_summary JSONB;
BEGIN
  IF UPPER(TRIM(COALESCE(p_confirm_phrase, ''))) <> 'RESET TEST DATA' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Confirmation phrase mismatch. Type RESET TEST DATA to confirm.');
  END IF;

  v_operator := public._verify_super_admin_destructive_auth(p_admin_token, p_reauth_hash);

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing_op FROM public.admin_destructive_ops WHERE idempotency_key = v_idem LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('success', true, 'idempotent', true, 'deleted', v_existing_op.summary);
    END IF;
  END IF;

  -- Clean child dependencies first, then root participant & redeemed/revoked codes
  DELETE FROM public.game_entries;
  GET DIAGNOSTICS v_del_entries = ROW_COUNT;

  DELETE FROM public.participant_game_stats;
  GET DIAGNOSTICS v_del_stats = ROW_COUNT;

  DELETE FROM public.score_transactions;
  GET DIAGNOSTICS v_del_scores = ROW_COUNT;

  DELETE FROM public.coin_transactions;
  GET DIAGNOSTICS v_del_coins = ROW_COUNT;

  DELETE FROM public.participant_sessions;
  GET DIAGNOSTICS v_del_sessions = ROW_COUNT;

  DELETE FROM public.participants;
  GET DIAGNOSTICS v_del_participants = ROW_COUNT;

  IF p_include_unused_codes IS TRUE THEN
    DELETE FROM public.registration_codes;
  ELSE
    DELETE FROM public.registration_codes WHERE status IN ('redeemed', 'revoked');
  END IF;
  GET DIAGNOSTICS v_del_codes = ROW_COUNT;

  DELETE FROM public.auth_rate_limits
  WHERE scope_key LIKE 'reg:%'
     OR scope_key LIKE 'prt_login:%'
     OR scope_key LIKE 'reg_code:%';

  v_summary := jsonb_build_object(
    'gameEntriesDeleted', v_del_entries,
    'statsDeleted', v_del_stats,
    'scoreTransactionsDeleted', v_del_scores,
    'coinTransactionsDeleted', v_del_coins,
    'participantSessionsDeleted', v_del_sessions,
    'participantsDeleted', v_del_participants,
    'registrationCodesDeleted', v_del_codes,
    'includedUnusedCodes', COALESCE(p_include_unused_codes, false)
  );

  IF v_idem IS NOT NULL THEN
    INSERT INTO public.admin_destructive_ops (idempotency_key, operation, actor, summary, created_at)
    VALUES (v_idem, 'RESET_TEST_DATA', v_operator, v_summary, v_now)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'SUPERADMIN_RESET_TEST_DATA',
    v_operator,
    NULL,
    v_summary,
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'idempotent', false,
    'deleted', v_summary,
    'unusedCodesPreserved', (SELECT COUNT(*)::INT FROM public.registration_codes WHERE status = 'unused'),
    'gamesPreserved', (SELECT COUNT(*)::INT FROM public.games)
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

-- 10. Restrictive Execute Grants
REVOKE ALL ON FUNCTION public.admin_login_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_login_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.validate_admin_session_atomic(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_admin_session_atomic(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.preview_admin_data_management_atomic(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_admin_data_management_atomic(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_participant_cascade_atomic(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_participant_cascade_atomic(TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_redeemed_code_atomic(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_redeemed_code_atomic(TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_game_entry_atomic(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_game_entry_atomic(TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.reset_test_data_atomic(TEXT, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reset_test_data_atomic(TEXT, TEXT, TEXT, BOOLEAN, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
