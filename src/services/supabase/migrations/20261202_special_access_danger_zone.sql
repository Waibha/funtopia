-- ============================================================================
-- ARENA X 2.0 — DANGER ZONE SPECIAL ACCESS CODE & AUTHORIZATION HARDENING
-- ============================================================================
-- Run this migration in Supabase SQL Editor AFTER:
--   1. 20261202_complete_security_registration_setup.sql
--   2. 20261202_game_economy_attempts_and_approvals.sql
--   3. 20261202_admin_data_management_and_deletion.sql
--
-- Security guarantees:
--   - Zero plaintext codes or hashes in client source files.
--   - Deletion secret stored exclusively as salted 10,000-iteration PBKDF2-SHA256
--     inside public.admin_deletion_passcodes (zero public/anon/authenticated table access).
--   - Normal admin login passkeys (public.admin_passkeys) can NEVER unlock Special Access
--     or authorize destructive deletions.
--   - Unlocking Danger Zone requires BOTH:
--       (a) an active super_admin session, AND
--       (b) server-side Special Access code verification issuing a 10-minute
--           single-operator grant token (public.admin_special_access_grants).
--   - Enforces brute-force lockout (5 failed attempts -> 5-minute lock) via _check_rate_limit.
--   - Every destructive action requires valid super_admin session + non-expired
--     special_access_token + fresh Special Access code re-entry + typed phrase.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Ensure privilege & deletion tables exist (idempotent)
CREATE TABLE IF NOT EXISTS public.admin_deletion_passcodes (
  secret_hash TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT 'Special Access Deletion Passcode',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.admin_deletion_passcodes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_deletion_passcodes FROM PUBLIC, anon, authenticated;

-- 2. Ephemeral time-limited Special Access grants (10-minute TTL, server-issued only)
CREATE TABLE IF NOT EXISTS public.admin_special_access_grants (
  token TEXT PRIMARY KEY,
  admin_token TEXT NOT NULL,
  operator_email TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_admin_special_access_admin_token
  ON public.admin_special_access_grants (admin_token, expires_at);

ALTER TABLE public.admin_special_access_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_special_access_grants FROM PUBLIC, anon, authenticated;

-- 3. Store ONLY the salted 10,000-iteration PBKDF2-SHA256 hash of SHA256(code).
--    Deactivate any legacy unsalted rows if desired by operator, keep active row cleanly seeded.
INSERT INTO public.admin_deletion_passcodes (secret_hash, label, is_active)
VALUES (
  '$pbkdf2-sha256$10000$6fcfc655cc8530e160c7be960850bc49$237c5c8c9c00aca5b2dcf961e646a21738bc19334a11de38bb1a4470bb765d5b',
  'Primary Danger Zone Special Access Passcode',
  true
)
ON CONFLICT (secret_hash) DO UPDATE
  SET is_active = true,
      label = EXCLUDED.label;

-- 4. Pure PL/pgSQL PBKDF2-HMAC-SHA256 Verifier (using pgcrypto hmac)
CREATE OR REPLACE FUNCTION public._verify_pbkdf2_sha256(
  p_secret TEXT,
  p_encoded TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_parts TEXT[];
  v_iter INT;
  v_salt BYTEA;
  v_expected_hex TEXT;
  v_key BYTEA;
  v_u BYTEA;
  v_t BYTEA;
  v_computed_hex TEXT;
  v_diff INT := 0;
  i INT;
  b INT;
BEGIN
  IF p_secret IS NULL OR p_encoded IS NULL THEN
    RETURN false;
  END IF;

  v_parts := string_to_array(trim(p_encoded), '$');
  -- Expected format: $pbkdf2-sha256$<iterations>$<salt_hex>$<hash_hex>
  IF array_length(v_parts, 1) <> 5 OR v_parts[2] <> 'pbkdf2-sha256' THEN
    RETURN false;
  END IF;

  v_iter := NULLIF(v_parts[3], '')::INT;
  IF v_iter IS NULL OR v_iter < 1000 OR v_iter > 100000 THEN
    RETURN false;
  END IF;

  v_salt := decode(v_parts[4], 'hex');
  v_expected_hex := lower(v_parts[5]);
  IF length(v_expected_hex) <> 64 OR v_expected_hex !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;

  v_key := convert_to(p_secret, 'UTF8');
  v_u := extensions.hmac(v_salt || decode('00000001', 'hex'), v_key, 'sha256');
  v_t := v_u;

  FOR i IN 2..v_iter LOOP
    v_u := extensions.hmac(v_u, v_key, 'sha256');
    FOR b IN 0..31 LOOP
      v_t := set_byte(v_t, b, get_byte(v_t, b) # get_byte(v_u, b));
    END LOOP;
  END LOOP;

  v_computed_hex := encode(v_t, 'hex');
  IF length(v_computed_hex) <> length(v_expected_hex) THEN
    RETURN false;
  END IF;

  FOR i IN 1..64 LOOP
    v_diff := v_diff | (ascii(substr(v_computed_hex, i, 1)) # ascii(substr(v_expected_hex, i, 1)));
  END LOOP;

  RETURN v_diff = 0;
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public._verify_pbkdf2_sha256(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- 5. Strictly verify against admin_deletion_passcodes ONLY (never normal admin_passkeys)
CREATE OR REPLACE FUNCTION public._verify_special_access_secret(p_code_hash TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_clean_hash TEXT := lower(trim(COALESCE(p_code_hash, '')));
  v_row RECORD;
  v_matched BOOLEAN := false;
BEGIN
  IF length(v_clean_hash) <> 64 OR v_clean_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;

  FOR v_row IN
    SELECT secret_hash
    FROM public.admin_deletion_passcodes
    WHERE is_active = true
  LOOP
    IF v_row.secret_hash LIKE '$pbkdf2-sha256$%' THEN
      IF public._verify_pbkdf2_sha256(v_clean_hash, v_row.secret_hash) THEN
        v_matched := true;
      END IF;
    ELSIF lower(trim(v_row.secret_hash)) = v_clean_hash THEN
      v_matched := true;
    END IF;
  END LOOP;

  RETURN v_matched;
END;
$$;

REVOKE ALL ON FUNCTION public._verify_special_access_secret(TEXT) FROM PUBLIC, anon, authenticated;

-- 6. Internal helper: verify active super_admin session row
CREATE OR REPLACE FUNCTION public._require_super_admin_operator(p_admin_token TEXT)
RETURNS TEXT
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
    RAISE EXCEPTION 'UNAUTHORIZED: Valid administrator session required.';
  END IF;

  SELECT privilege_level INTO v_sess
  FROM public.admin_sessions
  WHERE token = p_admin_token
    AND revoked_at IS NULL
    AND expires_at > timezone('utc'::text, now())
  LIMIT 1;

  SELECT role INTO v_coord
  FROM public.admin_coordinators
  WHERE operator_email = v_operator
  LIMIT 1;

  IF COALESCE(v_sess.privilege_level, 'coordinator') <> 'super_admin'
     AND COALESCE(v_coord.role, 'coordinator') <> 'super_admin' THEN
    INSERT INTO public.security_audit_log (id, action, actor, details)
    VALUES (
      'aud-' || replace(gen_random_uuid()::text, '-', ''),
      'SPECIAL_ACCESS_FORBIDDEN',
      v_operator,
      jsonb_build_object('reason', 'non_super_admin')
    );
    RAISE EXCEPTION 'FORBIDDEN: Only super-admin accounts may unlock Special Access.';
  END IF;

  RETURN v_operator;
END;
$$;

REVOKE ALL ON FUNCTION public._require_super_admin_operator(TEXT) FROM PUBLIC, anon, authenticated;

-- 7. Internal helper: validate Special Access grant token (10-min TTL)
CREATE OR REPLACE FUNCTION public._verify_special_access_grant(
  p_admin_token TEXT,
  p_special_access_token TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_grant RECORD;
BEGIN
  IF NULLIF(TRIM(COALESCE(p_special_access_token, '')), '') IS NULL THEN
    RETURN false;
  END IF;

  SELECT token, expires_at
  INTO v_grant
  FROM public.admin_special_access_grants
  WHERE token = TRIM(p_special_access_token)
    AND admin_token = TRIM(COALESCE(p_admin_token, ''))
    AND revoked_at IS NULL
    AND expires_at > v_now
  LIMIT 1;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public._verify_special_access_grant(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- 8. Public RPC: Verify Special Access Code -> issues short-lived server token (10 mins)
CREATE OR REPLACE FUNCTION public.verify_special_access_atomic(
  p_admin_token TEXT,
  p_code_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_rl JSONB;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_expires TIMESTAMPTZ := v_now + INTERVAL '10 minutes';
  v_grant_token TEXT;
BEGIN
  v_operator := public._require_super_admin_operator(p_admin_token);

  v_rl := public._check_rate_limit('super_special:' || v_operator, 5, 300, 300);
  IF NOT COALESCE((v_rl->>'allowed')::BOOLEAN, false) THEN
    RETURN jsonb_build_object(
      'success', false,
      'locked', true,
      'error', COALESCE(v_rl->>'error', 'Too many failed Special Access attempts. Wait 5 minutes.')
    );
  END IF;

  IF NOT public._verify_special_access_secret(p_code_hash) THEN
    PERFORM public._record_rate_failure('super_special:' || v_operator, 5, 300);
    INSERT INTO public.security_audit_log (id, action, actor, details, created_at)
    VALUES (
      'aud-' || replace(gen_random_uuid()::text, '-', ''),
      'SPECIAL_ACCESS_FAILED',
      v_operator,
      '{}'::jsonb,
      v_now
    );
    RETURN jsonb_build_object('success', false, 'error', 'Invalid Special Access code.');
  END IF;

  DELETE FROM public.auth_rate_limits WHERE scope_key = 'super_special:' || v_operator;

  -- Revoke previous active grants for this session so tokens rotate cleanly
  UPDATE public.admin_special_access_grants
  SET revoked_at = v_now
  WHERE admin_token = p_admin_token AND revoked_at IS NULL;

  v_grant_token := 'sa-' || encode(digest(random()::text || clock_timestamp()::text || v_operator, 'sha256'), 'hex');
  INSERT INTO public.admin_special_access_grants (token, admin_token, operator_email, expires_at, created_at)
  VALUES (v_grant_token, p_admin_token, v_operator, v_expires, v_now);

  INSERT INTO public.security_audit_log (id, action, actor, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'SPECIAL_ACCESS_GRANTED',
    v_operator,
    jsonb_build_object('ttlSeconds', 600),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'specialAccessToken', v_grant_token,
    'expiresAt', FLOOR(EXTRACT(EPOCH FROM v_expires) * 1000)::BIGINT,
    'ttlSeconds', 600
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

-- 9. Harden _verify_super_admin_destructive_auth:
--    Requires active super_admin session + valid non-expired Special Access grant + Special Access code re-auth
DROP FUNCTION IF EXISTS public._verify_super_admin_destructive_auth(TEXT, TEXT);

CREATE OR REPLACE FUNCTION public._verify_super_admin_destructive_auth(
  p_admin_token TEXT,
  p_reauth_hash TEXT,
  p_special_access_token TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_rl JSONB;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  v_operator := public._require_super_admin_operator(p_admin_token);

  IF NOT public._verify_special_access_grant(p_admin_token, p_special_access_token) THEN
    INSERT INTO public.security_audit_log (id, action, actor, details, created_at)
    VALUES (
      'aud-' || replace(gen_random_uuid()::text, '-', ''),
      'SPECIAL_ACCESS_GRANT_REJECTED',
      v_operator,
      '{}'::jsonb,
      v_now
    );
    RAISE EXCEPTION 'SPECIAL_ACCESS_EXPIRED: Special Access session expired or invalid. Re-enter the Special Access code.';
  END IF;

  v_rl := public._check_rate_limit('super_del:' || v_operator, 5, 300, 180);
  IF NOT COALESCE((v_rl->>'allowed')::BOOLEAN, false) THEN
    RAISE EXCEPTION '%', COALESCE(v_rl->>'error', 'Too many destructive authorization failures. Wait 3 minutes.');
  END IF;

  IF NOT public._verify_special_access_secret(p_reauth_hash) THEN
    PERFORM public._record_rate_failure('super_del:' || v_operator, 5, 180);
    INSERT INTO public.security_audit_log (id, action, actor, details, created_at)
    VALUES (
      'aud-' || replace(gen_random_uuid()::text, '-', ''),
      'DESTRUCTIVE_REAUTH_FAILED',
      v_operator,
      '{}'::jsonb,
      v_now
    );
    RAISE EXCEPTION 'ACCESS DENIED: Invalid Special Access confirmation code.';
  END IF;

  DELETE FROM public.auth_rate_limits WHERE scope_key = 'super_del:' || v_operator;
  RETURN v_operator;
END;
$$;

REVOKE ALL ON FUNCTION public._verify_super_admin_destructive_auth(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- 10. Upgrade preview_admin_data_management_atomic to enforce active Special Access grant
DROP FUNCTION IF EXISTS public.preview_admin_data_management_atomic(TEXT);

CREATE OR REPLACE FUNCTION public.preview_admin_data_management_atomic(
  p_admin_token TEXT,
  p_special_access_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
BEGIN
  v_operator := public._require_super_admin_operator(p_admin_token);

  IF NOT public._verify_special_access_grant(p_admin_token, p_special_access_token) THEN
    RETURN jsonb_build_object(
      'success', false,
      'errorCode', 'SPECIAL_ACCESS_REQUIRED',
      'error', 'SPECIAL_ACCESS_EXPIRED: Special Access required to view Danger Zone records.'
    );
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
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

-- 11. Replace destructive RPC signatures cleanly (no overload ambiguity)
DROP FUNCTION IF EXISTS public.delete_participant_cascade_atomic(TEXT, TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.delete_participant_cascade_atomic(
  p_participant_id TEXT,
  p_admin_token TEXT,
  p_reauth_hash TEXT,
  p_confirm_phrase TEXT,
  p_special_access_token TEXT DEFAULT NULL,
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

  v_operator := public._verify_super_admin_destructive_auth(p_admin_token, p_reauth_hash, p_special_access_token);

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

DROP FUNCTION IF EXISTS public.delete_redeemed_code_atomic(TEXT, TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.delete_redeemed_code_atomic(
  p_code_id TEXT,
  p_admin_token TEXT,
  p_reauth_hash TEXT,
  p_confirm_phrase TEXT,
  p_special_access_token TEXT DEFAULT NULL,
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

  v_operator := public._verify_super_admin_destructive_auth(p_admin_token, p_reauth_hash, p_special_access_token);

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

DROP FUNCTION IF EXISTS public.delete_game_entry_atomic(TEXT, TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.delete_game_entry_atomic(
  p_entry_id TEXT,
  p_admin_token TEXT,
  p_reauth_hash TEXT,
  p_confirm_phrase TEXT,
  p_special_access_token TEXT DEFAULT NULL,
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

  v_operator := public._verify_super_admin_destructive_auth(p_admin_token, p_reauth_hash, p_special_access_token);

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

DROP FUNCTION IF EXISTS public.reset_test_data_atomic(TEXT, TEXT, TEXT, BOOLEAN, TEXT);
CREATE OR REPLACE FUNCTION public.reset_test_data_atomic(
  p_admin_token TEXT,
  p_reauth_hash TEXT,
  p_confirm_phrase TEXT,
  p_include_unused_codes BOOLEAN DEFAULT false,
  p_special_access_token TEXT DEFAULT NULL,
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

  v_operator := public._verify_super_admin_destructive_auth(p_admin_token, p_reauth_hash, p_special_access_token);

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing_op FROM public.admin_destructive_ops WHERE idempotency_key = v_idem LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('success', true, 'idempotent', true, 'deleted', v_existing_op.summary);
    END IF;
  END IF;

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

-- 12. Restrictive Execute Grants
REVOKE ALL ON FUNCTION public.verify_special_access_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_special_access_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.preview_admin_data_management_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_admin_data_management_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_participant_cascade_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_participant_cascade_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_redeemed_code_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_redeemed_code_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_game_entry_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_game_entry_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.reset_test_data_atomic(TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reset_test_data_atomic(TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
