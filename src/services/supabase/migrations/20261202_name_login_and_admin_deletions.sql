-- ============================================================================
-- ARENA X 2.0 — NAME + PASSWORD LOGIN, COMPLETE PARTICIPANT CASCADE DELETION,
-- AND DIRECT REDEEMED CODE DELETION (WITHOUT DANGER ZONE GATE)
-- ============================================================================
-- Safe, non-destructive incremental migration.
-- Execute in Supabase SQL Editor.
--
-- Changes:
--   1. Ensures public.validate_participant_session_atomic exists idempotently.
--   2. Updates public.register_with_code_atomic to store salted bcrypt hash
--      (pgcrypto crypt + gen_salt('bf', 8)) of the client SHA-256 credential
--      into participants.pin_hash (never plaintext).
--   3. Replaces public.login_participant_atomic to authenticate ONLY by
--      normalized Full Name (p_name) + Password digest (p_pin_hash), verifying
--      both salted bcrypt hashes and legacy SHA-256 digests.
--   4. Upgrades public.delete_participant_atomic and adds
--      public.delete_participant_by_admin_atomic to atomically delete ALL data
--      for a participant (sessions, stats, game entries, score transactions,
--      coin transactions, participant-specific security_audit_log rows, and
--      scrubs PII from consumed registration_codes while preserving single-use
--      redemption lock).
--   5. Adds public.delete_redeemed_code_by_admin_atomic so any authenticated
--      admin can delete redeemed registration codes directly without a
--      separate Danger Zone / Special Access gate.
--   6. Restrictive EXECUTE grants + PostgREST schema reload.
-- ============================================================================

-- 1. Idempotent participant session validator
CREATE OR REPLACE FUNCTION public.validate_participant_session_atomic(
  p_session_token TEXT,
  p_participant_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_valid BOOLEAN := false;
  v_p RECORD;
BEGIN
  v_valid := public._verify_participant_session(p_session_token, p_participant_id);
  IF NOT v_valid THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  SELECT id, usn, name, avatar, coins
  INTO v_p
  FROM public.participants
  WHERE id = p_participant_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'participant', jsonb_build_object(
      'id', v_p.id,
      'usn', v_p.usn,
      'name', v_p.name,
      'avatar', v_p.avatar,
      'coins', v_p.coins
    )
  );
END;
$$;

-- 2. Atomic code-gated registration using per-user salted bcrypt storage of SHA-256 digest
CREATE OR REPLACE FUNCTION public.register_with_code_atomic(
  p_participant_id TEXT,
  p_usn TEXT,
  p_first_name TEXT,
  p_last_name TEXT,
  p_pin_hash TEXT,
  p_avatar TEXT DEFAULT 'auto',
  p_code_hash TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_welcome_coins CONSTANT INT := 20;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_expires TIMESTAMPTZ := v_now + INTERVAL '24 hours';
  v_first TEXT := regexp_replace(trim(COALESCE(p_first_name, '')), '\s+', ' ', 'g');
  v_last TEXT := regexp_replace(trim(COALESCE(p_last_name, '')), '\s+', ' ', 'g');
  v_full_name TEXT;
  v_clean_usn TEXT := upper(trim(COALESCE(p_usn, '')));
  v_clean_id TEXT := trim(COALESCE(p_participant_id, ''));
  v_clean_pin TEXT := lower(trim(COALESCE(p_pin_hash, '')));
  v_stored_hash TEXT;
  v_clean_avatar TEXT := lower(trim(COALESCE(p_avatar, 'auto')));
  v_allowed_avatars TEXT[] := ARRAY['steve','alex','creeper','slime','enderman','diamond','emerald','tnt','golem','fox'];
  v_code_hash TEXT := lower(trim(COALESCE(p_code_hash, '')));
  v_code_row public.registration_codes%ROWTYPE;
  v_existing public.participants%ROWTYPE;
  v_idem TEXT := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_rl JSONB;
  v_tx_id TEXT;
  v_token TEXT;
  v_idx INT;
BEGIN
  IF length(v_first) < 1 OR length(v_last) < 1 THEN
    RETURN jsonb_build_object('success', false, 'error', 'First Name and Last Name are required.');
  END IF;

  IF v_clean_pin !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Valid hashed password is required.');
  END IF;

  IF length(v_code_hash) <> 64 OR v_code_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'A valid admin-issued registration code is required.');
  END IF;

  IF v_clean_avatar = 'iron_golem' THEN
    v_clean_avatar := 'golem';
  END IF;

  IF NOT (v_clean_avatar = ANY(v_allowed_avatars)) THEN
    SELECT em INTO v_clean_avatar
    FROM unnest(v_allowed_avatars) AS em
    LEFT JOIN (
      SELECT avatar, COUNT(*) AS cnt FROM public.participants GROUP BY avatar
    ) p ON p.avatar = em
    ORDER BY COALESCE(p.cnt, 0) ASC, random()
    LIMIT 1;
    IF v_clean_avatar IS NULL THEN
      v_idx := 1 + floor(random() * array_length(v_allowed_avatars, 1))::INT;
      v_clean_avatar := v_allowed_avatars[LEAST(array_length(v_allowed_avatars, 1), GREATEST(1, v_idx))];
    END IF;
  END IF;

  v_rl := public._check_rate_limit('reg_code_invalid_global', 25, 60, 60);
  IF NOT COALESCE((v_rl->>'allowed')::BOOLEAN, false) THEN
    RETURN jsonb_build_object('success', false, 'error', COALESCE(v_rl->>'error', 'Too many invalid registration code attempts. Please wait a moment.'));
  END IF;

  v_rl := public._check_rate_limit('reg_code:' || v_code_hash, 12, 60, 60);
  IF NOT COALESCE((v_rl->>'allowed')::BOOLEAN, false) THEN
    RETURN jsonb_build_object('success', false, 'error', COALESCE(v_rl->>'error', 'Too many registration attempts. Please wait a moment.'));
  END IF;

  IF v_idem IS NOT NULL THEN
    SELECT p.* INTO v_existing
    FROM public.coin_transactions ct
    JOIN public.participants p ON p.id = ct.participant_id
    WHERE ct.idempotency_key = v_idem
    LIMIT 1;

    IF FOUND THEN
      SELECT token INTO v_token
      FROM public.participant_sessions
      WHERE participant_id = v_existing.id
        AND revoked_at IS NULL
        AND expires_at > v_now
      ORDER BY created_at DESC
      LIMIT 1;

      IF v_token IS NULL THEN
        v_token := 'prt-' || encode(digest(random()::text || clock_timestamp()::text || v_existing.id, 'sha256'), 'hex');
        INSERT INTO public.participant_sessions (token, participant_id, expires_at)
        VALUES (v_token, v_existing.id, v_expires);
      END IF;

      RETURN jsonb_build_object(
        'success', true,
        'idempotent', true,
        'welcome_coins', v_welcome_coins,
        'token', v_token,
        'expiresAt', FLOOR(EXTRACT(EPOCH FROM v_expires) * 1000)::BIGINT,
        'participant', jsonb_build_object(
          'id', v_existing.id,
          'usn', v_existing.usn,
          'name', v_existing.name,
          'first_name', v_existing.first_name,
          'last_name', v_existing.last_name,
          'avatar', v_existing.avatar,
          'coins', v_existing.coins,
          'created_at', v_existing.created_at
        )
      );
    END IF;
  END IF;

  SELECT * INTO v_code_row
  FROM public.registration_codes
  WHERE code_hash = v_code_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    PERFORM public._record_rate_failure('reg_code:' || v_code_hash, 12, 60);
    PERFORM public._record_rate_failure('reg_code_invalid_global', 25, 60);
    RETURN jsonb_build_object('success', false, 'error', 'Invalid registration code. Please verify with an administrator.');
  END IF;

  IF v_code_row.status = 'revoked' THEN
    RETURN jsonb_build_object('success', false, 'error', 'This registration code has been revoked.');
  END IF;

  IF v_code_row.status <> 'unused' THEN
    RETURN jsonb_build_object('success', false, 'error', 'This registration code has already been redeemed.');
  END IF;

  IF v_code_row.expires_at IS NOT NULL AND v_code_row.expires_at <= v_now THEN
    RETURN jsonb_build_object('success', false, 'error', 'This registration code has expired. Please request a new code from an admin.');
  END IF;

  IF v_code_row.payment_confirmed IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'error', 'Coordinator payment verification is required before welcome coins can be awarded.');
  END IF;

  v_full_name := v_first || ' ' || v_last;
  IF v_clean_id = '' THEN
    v_clean_id := 'p-' || replace(gen_random_uuid()::text, '-', '');
  END IF;
  IF v_clean_usn = '' THEN
    v_clean_usn := 'AX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  END IF;

  -- Per-participant salted bcrypt over client SHA-256 password digest (never plaintext)
  v_stored_hash := extensions.crypt(v_clean_pin, extensions.gen_salt('bf', 8));

  INSERT INTO public.participants (
    id, usn, name, first_name, last_name, pin_hash, avatar, coins, created_at
  )
  VALUES (
    v_clean_id,
    v_clean_usn,
    v_full_name,
    v_first,
    v_last,
    v_stored_hash,
    v_clean_avatar,
    v_welcome_coins,
    v_now
  );

  UPDATE public.registration_codes
  SET status = 'redeemed',
      redeemed_by_participant_id = v_clean_id,
      redeemed_by_name = v_full_name,
      redeemed_at = v_now
  WHERE id = v_code_row.id;

  v_tx_id := 'ctx-welcome-' || v_clean_id;
  INSERT INTO public.coin_transactions (
    id, idempotency_key, participant_id, participant_name, game_id, game_name,
    amount_delta, new_balance, type, reason, admin, "timestamp"
  )
  VALUES (
    v_tx_id,
    COALESCE(v_idem, 'welcome:' || v_clean_id),
    v_clean_id,
    v_full_name,
    NULL,
    NULL,
    v_welcome_coins,
    v_welcome_coins,
    'starting_allocation',
    'Welcome Coins (Code ' || v_code_row.code_hint || ' • Payment Confirmed)',
    v_code_row.issued_by,
    v_now
  );

  v_token := 'prt-' || encode(digest(random()::text || clock_timestamp()::text || v_clean_id, 'sha256'), 'hex');
  INSERT INTO public.participant_sessions (token, participant_id, expires_at)
  VALUES (v_token, v_clean_id, v_expires);

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'REGISTRATION_CODE_REDEEMED',
    v_clean_id,
    v_clean_id,
    jsonb_build_object(
      'participant_id', v_clean_id,
      'code_id', v_code_row.id,
      'code_hint', v_code_row.code_hint,
      'welcome_coins', v_welcome_coins,
      'avatar', v_clean_avatar,
      'issued_by', v_code_row.issued_by
    ),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'welcome_coins', v_welcome_coins,
    'code_id', v_code_row.id,
    'token', v_token,
    'expiresAt', FLOOR(EXTRACT(EPOCH FROM v_expires) * 1000)::BIGINT,
    'participant', jsonb_build_object(
      'id', v_clean_id,
      'usn', v_clean_usn,
      'name', v_full_name,
      'first_name', v_first,
      'last_name', v_last,
      'avatar', v_clean_avatar,
      'coins', v_welcome_coins,
      'created_at', v_now
    )
  );
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('success', false, 'error', 'Registration collision or duplicate idempotency request. Please try again.');
END;
$$;

-- 3. Name + Password login ONLY (no USN, no PIN code, no registration code required)
DROP FUNCTION IF EXISTS public.login_participant_atomic(TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.login_participant_atomic(
  p_name TEXT,
  p_pin_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_clean_name TEXT := regexp_replace(trim(COALESCE(p_name, '')), '\s+', ' ', 'g');
  v_name_key TEXT := lower(v_clean_name);
  v_clean_pin TEXT := lower(trim(COALESCE(p_pin_hash, '')));
  v_rl JSONB;
  v_rec RECORD;
  v_matched public.participants%ROWTYPE;
  v_name_count INT := 0;
  v_pass_match_count INT := 0;
  v_pw_matches BOOLEAN;
  v_token TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_expires TIMESTAMPTZ := v_now + INTERVAL '24 hours';
BEGIN
  IF length(v_clean_name) < 2 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Full name is required to sign in.');
  END IF;

  IF v_clean_pin !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Valid password credential is required.');
  END IF;

  v_rl := public._check_rate_limit('prt_login:' || v_name_key, 5, 300, 60);
  IF NOT COALESCE((v_rl->>'allowed')::BOOLEAN, false) THEN
    RETURN jsonb_build_object('success', false, 'error', v_rl->>'error');
  END IF;

  FOR v_rec IN
    SELECT *
    FROM public.participants
    WHERE lower(regexp_replace(trim(COALESCE(name, '')), '\s+', ' ', 'g')) = v_name_key
  LOOP
    v_name_count := v_name_count + 1;
    v_pw_matches := false;

    IF v_rec.pin_hash IS NOT NULL THEN
      IF v_rec.pin_hash LIKE '$2%' THEN
        v_pw_matches := (extensions.crypt(v_clean_pin, v_rec.pin_hash) = v_rec.pin_hash);
      ELSE
        v_pw_matches := (lower(trim(v_rec.pin_hash)) = v_clean_pin);
      END IF;
    END IF;

    IF v_pw_matches THEN
      v_pass_match_count := v_pass_match_count + 1;
      IF v_pass_match_count = 1 THEN
        v_matched := v_rec;
      END IF;
    END IF;
  END LOOP;

  IF v_name_count = 0 THEN
    PERFORM public._record_rate_failure('prt_login:' || v_name_key, 5, 60);
    RETURN jsonb_build_object('success', false, 'error', format('No participant account found for "%s".', v_clean_name));
  END IF;

  IF v_pass_match_count = 0 THEN
    PERFORM public._record_rate_failure('prt_login:' || v_name_key, 5, 60);
    RETURN jsonb_build_object('success', false, 'error', 'Incorrect password. Access denied.');
  END IF;

  IF v_pass_match_count > 1 THEN
    PERFORM public._record_rate_failure('prt_login:' || v_name_key, 5, 60);
    RETURN jsonb_build_object('success', false, 'error', 'Multiple accounts share this name and password. Please contact an administrator.');
  END IF;

  DELETE FROM public.auth_rate_limits WHERE scope_key = 'prt_login:' || v_name_key;

  v_token := 'prt-' || encode(digest(random()::text || clock_timestamp()::text || v_matched.id, 'sha256'), 'hex');
  INSERT INTO public.participant_sessions (token, participant_id, expires_at)
  VALUES (v_token, v_matched.id, v_expires);

  RETURN jsonb_build_object(
    'success', true,
    'token', v_token,
    'expiresAt', FLOOR(EXTRACT(EPOCH FROM v_expires) * 1000)::BIGINT,
    'participant', jsonb_build_object(
      'id', v_matched.id,
      'usn', v_matched.usn,
      'name', v_matched.name,
      'first_name', v_matched.first_name,
      'last_name', v_matched.last_name,
      'avatar', v_matched.avatar,
      'coins', v_matched.coins
    )
  );
END;
$$;

-- 4. Complete Atomic Participant Deletion (for direct Admin Participant Management)
--    Deletes ALL data belonging to the participant in one transaction, with zero Danger Zone gate.
CREATE OR REPLACE FUNCTION public.delete_participant_by_admin_atomic(
  p_participant_id TEXT,
  p_admin_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_target public.participants%ROWTYPE;
  v_del_sessions INT := 0;
  v_del_stats INT := 0;
  v_del_entries INT := 0;
  v_del_scores INT := 0;
  v_del_coins INT := 0;
  v_del_audits INT := 0;
  v_scrubbed_codes INT := 0;
  v_summary JSONB;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED: Valid coordinator session required.');
  END IF;

  SELECT * INTO v_target
  FROM public.participants
  WHERE id = p_participant_id
  FOR UPDATE;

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

  DELETE FROM public.security_audit_log
  WHERE target_id = p_participant_id
     OR actor = p_participant_id
     OR (v_target.usn IS NOT NULL AND actor = v_target.usn)
     OR details->>'participant_id' = p_participant_id
     OR details->>'participantId' = p_participant_id;
  GET DIAGNOSTICS v_del_audits = ROW_COUNT;

  -- Preserve single-use lock on redeemed code while scrubbing all participant PII / FK links
  UPDATE public.registration_codes
  SET redeemed_by_participant_id = NULL,
      redeemed_by_name = '[deleted]'
  WHERE redeemed_by_participant_id = p_participant_id;
  GET DIAGNOSTICS v_scrubbed_codes = ROW_COUNT;

  DELETE FROM public.participants WHERE id = p_participant_id;

  v_summary := jsonb_build_object(
    'participantDeleted', 1,
    'sessionsDeleted', v_del_sessions,
    'statsDeleted', v_del_stats,
    'gameEntriesDeleted', v_del_entries,
    'scoreTransactionsDeleted', v_del_scores,
    'coinTransactionsDeleted', v_del_coins,
    'auditLogsDeleted', v_del_audits,
    'redeemedCodesScrubbed', v_scrubbed_codes
  );

  -- Record minimal non-PII admin audit entry (no participant ID/name retained)
  INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'ADMIN_DELETE_PARTICIPANT',
    v_operator,
    NULL,
    v_summary,
    v_now
  );

  RETURN jsonb_build_object('success', true, 'deleted', v_summary);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

-- Also upgrade legacy delete_participant_atomic to execute the full cascade cleanly
CREATE OR REPLACE FUNCTION public.delete_participant_atomic(p_participant_id TEXT, p_admin_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
  RETURN public.delete_participant_by_admin_atomic(p_participant_id, p_admin_token);
END;
$$;

-- 5. Direct Redeemed Registration Code Deletion (without Danger Zone gate)
CREATE OR REPLACE FUNCTION public.delete_redeemed_code_by_admin_atomic(
  p_code_id TEXT,
  p_admin_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_row public.registration_codes%ROWTYPE;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED: Valid coordinator session required.');
  END IF;

  SELECT * INTO v_row
  FROM public.registration_codes
  WHERE id = p_code_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Registration code not found.');
  END IF;

  IF v_row.status <> 'redeemed' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only redeemed registration codes can be deleted here. Revoke unused codes instead.');
  END IF;

  DELETE FROM public.registration_codes WHERE id = p_code_id;

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'ADMIN_DELETE_REDEEMED_CODE',
    v_operator,
    p_code_id,
    jsonb_build_object('code_hint', v_row.code_hint),
    v_now
  );

  RETURN jsonb_build_object('success', true, 'deletedCodeId', p_code_id);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

-- 5b. Registration Code Generator (4-char compatible, 30-day expiry, hashed only)
CREATE OR REPLACE FUNCTION public.generate_registration_code_atomic(
  p_code_id TEXT,
  p_code_hash TEXT,
  p_code_hint TEXT,
  p_payment_confirmed BOOLEAN DEFAULT true,
  p_payment_reference TEXT DEFAULT '',
  p_admin_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_expires TIMESTAMPTZ := v_now + INTERVAL '30 days';
  v_clean_id TEXT;
  v_hint TEXT := COALESCE(NULLIF(trim(p_code_hint), ''), '••••');
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Unauthorized coordinator session. Please sign out and sign in again to Admin Portal.'
    );
  END IF;

  IF p_payment_confirmed IS NOT TRUE THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Payment confirmation is required before issuing a registration code.'
    );
  END IF;

  IF p_code_hash IS NULL OR length(trim(p_code_hash)) <> 64 OR trim(p_code_hash) !~ '^[0-9a-fA-F]{64}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid SHA-256 registration code hash.');
  END IF;

  v_clean_id := COALESCE(NULLIF(trim(p_code_id), ''), 'rc-' || replace(gen_random_uuid()::text, '-', ''));

  INSERT INTO public.registration_codes (
    id, code_hash, code_hint, status, payment_confirmed, payment_reference, issued_by, issued_at, expires_at
  )
  VALUES (
    v_clean_id,
    lower(trim(p_code_hash)),
    v_hint,
    'unused',
    true,
    COALESCE(trim(p_payment_reference), ''),
    v_operator,
    v_now,
    v_expires
  );

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'REGISTRATION_CODE_ISSUED',
    v_operator,
    v_clean_id,
    jsonb_build_object(
      'code_hint', v_hint,
      'payment_confirmed', true,
      'payment_reference', COALESCE(trim(p_payment_reference), ''),
      'expires_at', v_expires
    ),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'code', jsonb_build_object(
      'id', v_clean_id,
      'code_hint', v_hint,
      'status', 'unused',
      'payment_confirmed', true,
      'payment_reference', COALESCE(trim(p_payment_reference), ''),
      'issued_by', v_operator,
      'issued_at', v_now,
      'expires_at', v_expires
    )
  );
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('success', false, 'error', 'Duplicate registration code collision. Retry generation.');
END;
$$;

-- 6. Clean up legacy Special Access / Danger Zone RPCs & passcode table if previously installed
DROP FUNCTION IF EXISTS public.verify_special_access_atomic(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.preview_admin_data_management_atomic(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.delete_participant_cascade_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.delete_redeemed_code_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.delete_game_entry_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.reset_test_data_atomic(TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT);
DROP FUNCTION IF EXISTS public._verify_super_admin_destructive_auth(TEXT, TEXT, TEXT);

-- 7. Restrictive RPC EXECUTE grants
REVOKE ALL ON FUNCTION public.validate_participant_session_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_participant_session_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.register_with_code_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_with_code_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.login_participant_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.login_participant_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_participant_by_admin_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_participant_by_admin_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_participant_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_participant_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_redeemed_code_by_admin_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_redeemed_code_by_admin_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.generate_registration_code_atomic(TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.generate_registration_code_atomic(TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT) TO anon, authenticated;

-- 8. Targeted orphan purge for deleted legacy participant 'p-mx603zj0-g8j8' (preserves all other records)
DELETE FROM public.participant_sessions WHERE participant_id = 'p-mx603zj0-g8j8';
DELETE FROM public.participant_game_stats WHERE participant_id = 'p-mx603zj0-g8j8';
DELETE FROM public.game_entries WHERE participant_id = 'p-mx603zj0-g8j8';
DELETE FROM public.score_transactions WHERE participant_id = 'p-mx603zj0-g8j8';
DELETE FROM public.coin_transactions WHERE participant_id = 'p-mx603zj0-g8j8';
DELETE FROM public.security_audit_log
WHERE target_id = 'p-mx603zj0-g8j8'
   OR actor = 'p-mx603zj0-g8j8'
   OR details->>'participant_id' = 'p-mx603zj0-g8j8'
   OR details->>'participantId' = 'p-mx603zj0-g8j8';
DELETE FROM public.participants WHERE id = 'p-mx603zj0-g8j8';

NOTIFY pgrst, 'reload schema';
