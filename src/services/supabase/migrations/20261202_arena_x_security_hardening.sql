-- ============================================================================
-- ARENA X 2.0 — SECURITY HARDENING MIGRATION (NON-DESTRUCTIVE)
-- Target: Existing project database (oojbyzjulijurpqusguj.supabase.co)
-- Preserves all existing participants, games, score_transactions, coin_transactions,
-- and system_settings while closing anonymous write loopholes, column leaks,
-- unauthenticated RPC execution, session spoofing, and brute-force attacks.
-- ============================================================================

-- 1. Ensure base idempotency & constraints exist (idempotent / safe re-run)
ALTER TABLE public.score_transactions ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE public.coin_transactions ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS score_tx_idempotency_idx
  ON public.score_transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS coin_tx_idempotency_idx
  ON public.coin_transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

UPDATE public.participants SET coins = 0 WHERE coins < 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'participants_coins_non_negative'
      AND conrelid = 'public.participants'::regclass
  ) THEN
    ALTER TABLE public.participants
      ADD CONSTRAINT participants_coins_non_negative CHECK (coins >= 0);
  END IF;
END $$;

-- 2. Private server-side auth, coordinator access, rate limiting & security audit tables
CREATE TABLE IF NOT EXISTS public.admin_passkeys (
  passkey_hash TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Preserve existing passkey hashes safely (no plaintext passkeys stored)
INSERT INTO public.admin_passkeys (passkey_hash, label, is_active)
VALUES
  ('adf7f07c08e82e70ee5aca8d7fab6b63444e71498645a587c2943d6d1706d3a5', 'Tournament Operator Passkey', true),
  ('10719878e0a5386a3d3b207636abfe3edb14069ae56c831dc54ced40b8b752df', 'Tournament Master Passkey', true)
ON CONFLICT (passkey_hash) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.admin_coordinators (
  operator_email TEXT PRIMARY KEY,
  is_active BOOLEAN NOT NULL DEFAULT true,
  revoked_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.admin_sessions (
  token TEXT PRIMARY KEY,
  operator_email TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.participant_sessions (
  token TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  scope_key TEXT PRIMARY KEY,
  attempts INT NOT NULL DEFAULT 0,
  window_start TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  locked_until TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.security_audit_log (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  target_id TEXT,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Enable RLS with ZERO public policies on internal auth/security tables
ALTER TABLE public.admin_passkeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_coordinators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participant_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_audit_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.admin_passkeys, public.admin_coordinators, public.admin_sessions,
  public.participant_sessions, public.auth_rate_limits, public.security_audit_log
  FROM anon, authenticated;

-- 3. LOCK DOWN TOURNAMENT TABLES: Remove unsafe Public write policies!
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('participants', 'games', 'score_transactions', 'coin_transactions', 'system_settings')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;

-- Read-only public SELECT policies; writes MUST go strictly through verified SECURITY DEFINER RPCs
CREATE POLICY "Read participants public fields" ON public.participants FOR SELECT USING (true);
CREATE POLICY "Read games public" ON public.games FOR SELECT USING (true);
CREATE POLICY "Read score_transactions public" ON public.score_transactions FOR SELECT USING (true);
CREATE POLICY "Read coin_transactions public" ON public.coin_transactions FOR SELECT USING (true);
CREATE POLICY "Read system_settings public" ON public.system_settings FOR SELECT USING (key = 'startingCoins');

-- Column-level restriction: NEVER expose pin_hash to anon or authenticated REST reads!
REVOKE ALL ON public.participants, public.games, public.score_transactions, public.coin_transactions, public.system_settings
  FROM anon, authenticated;

GRANT SELECT (id, usn, name, avatar, coins, created_at) ON public.participants TO anon, authenticated;
GRANT SELECT ON public.games, public.score_transactions, public.coin_transactions, public.system_settings TO anon, authenticated;

-- 4. INTERNAL HELPER FUNCTIONS (Not executable directly by public!)
CREATE OR REPLACE FUNCTION public._check_rate_limit(
  p_scope_key TEXT,
  p_max_attempts INT DEFAULT 5,
  p_window_seconds INT DEFAULT 300,
  p_lock_seconds INT DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec RECORD;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  SELECT * INTO v_rec FROM public.auth_rate_limits WHERE scope_key = p_scope_key FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.auth_rate_limits (scope_key, attempts, window_start, locked_until)
    VALUES (p_scope_key, 0, v_now, NULL);
    RETURN jsonb_build_object('allowed', true);
  END IF;

  IF v_rec.locked_until IS NOT NULL AND v_rec.locked_until > v_now THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'retryAfterSeconds', GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_rec.locked_until - v_now)))::INT),
      'error', format('Too many attempts. Please wait %s seconds before trying again.',
        GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_rec.locked_until - v_now)))::INT))
    );
  END IF;

  IF v_rec.window_start + (p_window_seconds || ' seconds')::INTERVAL < v_now THEN
    UPDATE public.auth_rate_limits
    SET attempts = 0, window_start = v_now, locked_until = NULL
    WHERE scope_key = p_scope_key;
  END IF;

  RETURN jsonb_build_object('allowed', true);
END;
$$;

CREATE OR REPLACE FUNCTION public._record_rate_failure(
  p_scope_key TEXT,
  p_max_attempts INT DEFAULT 5,
  p_lock_seconds INT DEFAULT 60
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_attempts INT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  INSERT INTO public.auth_rate_limits (scope_key, attempts, window_start)
  VALUES (p_scope_key, 1, v_now)
  ON CONFLICT (scope_key) DO UPDATE
    SET attempts = public.auth_rate_limits.attempts + 1
  RETURNING attempts INTO v_attempts;

  IF v_attempts >= p_max_attempts THEN
    UPDATE public.auth_rate_limits
    SET locked_until = v_now + (p_lock_seconds || ' seconds')::INTERVAL
    WHERE scope_key = p_scope_key;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public._verify_admin_session(p_admin_token TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sess RECORD;
  v_coord RECORD;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  IF NULLIF(TRIM(COALESCE(p_admin_token, '')), '') IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_sess
  FROM public.admin_sessions
  WHERE token = p_admin_token
    AND revoked_at IS NULL
    AND expires_at > v_now;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_coord
  FROM public.admin_coordinators
  WHERE operator_email = v_sess.operator_email;

  IF FOUND AND (v_coord.is_active = false OR v_coord.revoked_at IS NOT NULL) THEN
    RETURN NULL;
  END IF;

  RETURN v_sess.operator_email;
END;
$$;

CREATE OR REPLACE FUNCTION public._verify_participant_session(p_session_token TEXT, p_participant_id TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sess RECORD;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  IF NULLIF(TRIM(COALESCE(p_session_token, '')), '') IS NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_sess
  FROM public.participant_sessions
  WHERE token = p_session_token
    AND participant_id = p_participant_id
    AND revoked_at IS NULL
    AND expires_at > v_now;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public._check_rate_limit(TEXT, INT, INT, INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._record_rate_failure(TEXT, INT, INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._verify_admin_session(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._verify_participant_session(TEXT, TEXT) FROM PUBLIC;

-- 5. HARDENED AUTHENTICATION & REGISTRATION RPCs
CREATE OR REPLACE FUNCTION public.admin_login_atomic(
  p_passkey_hash TEXT,
  p_operator_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_email TEXT;
  v_rl JSONB;
  v_coord RECORD;
  v_token TEXT;
  v_expires TIMESTAMPTZ := timezone('utc'::text, now()) + INTERVAL '8 hours';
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

  IF NOT EXISTS (
    SELECT 1 FROM public.admin_passkeys
    WHERE passkey_hash = TRIM(COALESCE(p_passkey_hash, '')) AND is_active = true
  ) THEN
    PERFORM public._record_rate_failure('adm_login:' || v_clean_email, 5, 120);
    INSERT INTO public.security_audit_log (id, action, actor, details)
    VALUES ('aud-' || md5(random()::text || clock_timestamp()::text), 'ADMIN_LOGIN_FAILED', v_clean_email, '{}'::jsonb);
    RETURN jsonb_build_object('success', false, 'error', 'ACCESS DENIED: Invalid administrator passkey.');
  END IF;

  DELETE FROM public.auth_rate_limits WHERE scope_key = 'adm_login:' || v_clean_email;

  INSERT INTO public.admin_coordinators (operator_email, is_active)
  VALUES (v_clean_email, true)
  ON CONFLICT (operator_email) DO NOTHING;

  v_token := 'adm-' || encode(digest(random()::text || clock_timestamp()::text || v_clean_email, 'sha256'), 'hex');
  INSERT INTO public.admin_sessions (token, operator_email, expires_at)
  VALUES (v_token, v_clean_email, v_expires);

  INSERT INTO public.security_audit_log (id, action, actor, details)
  VALUES ('aud-' || md5(random()::text || clock_timestamp()::text), 'ADMIN_LOGIN_SUCCESS', v_clean_email, '{}'::jsonb);

  RETURN jsonb_build_object(
    'success', true,
    'token', v_token,
    'operator', v_clean_email,
    'expiresAt', FLOOR(EXTRACT(EPOCH FROM v_expires) * 1000)::BIGINT
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_admin_session_atomic(p_admin_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_operator TEXT;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('valid', false);
  END IF;
  RETURN jsonb_build_object('valid', true, 'operator', v_operator);
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_session_atomic(p_token TEXT, p_kind TEXT DEFAULT 'admin')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  IF p_kind = 'participant' THEN
    UPDATE public.participant_sessions SET revoked_at = v_now WHERE token = p_token;
  ELSE
    UPDATE public.admin_sessions SET revoked_at = v_now WHERE token = p_token;
  END IF;
  RETURN jsonb_build_object('success', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.register_participant_atomic(
  p_id TEXT,
  p_usn TEXT,
  p_name TEXT,
  p_pin_hash TEXT,
  p_avatar TEXT DEFAULT 'steve',
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_usn TEXT := UPPER(TRIM(COALESCE(p_usn, '')));
  v_clean_name TEXT := TRIM(COALESCE(p_name, ''));
  v_clean_pin TEXT := LOWER(TRIM(COALESCE(p_pin_hash, '')));
  v_clean_avatar TEXT := LOWER(TRIM(COALESCE(p_avatar, 'steve')));
  v_allowed_avatars TEXT[] := ARRAY['steve','alex','creeper','slime','enderman','diamond','emerald','tnt','iron_golem','fox'];
  v_starting_coins INT := 10;
  v_rl JSONB;
  v_token TEXT;
  v_expires TIMESTAMPTZ := timezone('utc'::text, now()) + INTERVAL '24 hours';
  v_existing RECORD;
BEGIN
  IF LENGTH(v_clean_name) < 2 OR LENGTH(v_clean_name) > 80 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Full name must be between 2 and 80 characters.');
  END IF;
  IF LENGTH(v_clean_usn) < 3 OR LENGTH(v_clean_usn) > 32 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Valid USN is required (3 to 32 characters).');
  END IF;
  IF v_clean_pin !~ '^[a-f0-9]{64}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid security credential format.');
  END IF;
  IF NOT (v_clean_avatar = ANY(v_allowed_avatars)) THEN
    v_clean_avatar := 'steve';
  END IF;

  v_rl := public._check_rate_limit('reg:' || v_clean_usn, 5, 300, 60);
  IF NOT COALESCE((v_rl->>'allowed')::BOOLEAN, false) THEN
    RETURN jsonb_build_object('success', false, 'error', v_rl->>'error');
  END IF;

  -- Check duplicate USN safely inside transaction
  SELECT id, usn, name, avatar, coins, created_at INTO v_existing
  FROM public.participants
  WHERE UPPER(usn) = v_clean_usn
  FOR UPDATE;

  IF FOUND THEN
    PERFORM public._record_rate_failure('reg:' || v_clean_usn, 5, 60);
    RETURN jsonb_build_object('success', false, 'error', format('USN "%s" is already registered. Please sign in with your PIN.', v_clean_usn));
  END IF;

  -- Read authoritative startingCoins from system_settings (never trust client coin input!)
  SELECT COALESCE((value->>'amount')::INT, 10) INTO v_starting_coins
  FROM public.system_settings WHERE key = 'startingCoins';
  v_starting_coins := GREATEST(0, COALESCE(v_starting_coins, 10));

  INSERT INTO public.participants (id, usn, name, pin_hash, avatar, coins)
  VALUES (p_id, v_clean_usn, v_clean_name, v_clean_pin, v_clean_avatar, v_starting_coins);

  INSERT INTO public.coin_transactions (
    id, idempotency_key, participant_id, participant_name, amount_delta, new_balance, type, reason, admin
  )
  VALUES (
    'ctx-start-' || p_id,
    NULLIF(TRIM(COALESCE(p_idempotency_key, '')), ''),
    p_id,
    v_clean_name,
    v_starting_coins,
    v_starting_coins,
    'starting_allocation',
    'Welcome Starting Coin Allocation',
    'System Automation'
  );

  v_token := 'prt-' || encode(digest(random()::text || clock_timestamp()::text || p_id, 'sha256'), 'hex');
  INSERT INTO public.participant_sessions (token, participant_id, expires_at)
  VALUES (v_token, p_id, v_expires);

  RETURN jsonb_build_object(
    'success', true,
    'token', v_token,
    'expiresAt', FLOOR(EXTRACT(EPOCH FROM v_expires) * 1000)::BIGINT,
    'participant', jsonb_build_object(
      'id', p_id,
      'usn', v_clean_usn,
      'name', v_clean_name,
      'avatar', v_clean_avatar,
      'coins', v_starting_coins
    )
  );
EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'error', format('USN "%s" is already registered.', v_clean_usn));
END;
$$;

CREATE OR REPLACE FUNCTION public.login_participant_atomic(
  p_usn TEXT,
  p_pin_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_usn TEXT := UPPER(TRIM(COALESCE(p_usn, '')));
  v_rl JSONB;
  v_p RECORD;
  v_token TEXT;
  v_expires TIMESTAMPTZ := timezone('utc'::text, now()) + INTERVAL '24 hours';
BEGIN
  v_rl := public._check_rate_limit('prt_login:' || v_clean_usn, 5, 300, 60);
  IF NOT COALESCE((v_rl->>'allowed')::BOOLEAN, false) THEN
    RETURN jsonb_build_object('success', false, 'error', v_rl->>'error');
  END IF;

  SELECT * INTO v_p FROM public.participants WHERE UPPER(usn) = v_clean_usn;
  IF NOT FOUND THEN
    PERFORM public._record_rate_failure('prt_login:' || v_clean_usn, 5, 60);
    RETURN jsonb_build_object('success', false, 'error', format('No account found for USN "%s".', v_clean_usn));
  END IF;

  IF v_p.pin_hash <> LOWER(TRIM(COALESCE(p_pin_hash, ''))) THEN
    PERFORM public._record_rate_failure('prt_login:' || v_clean_usn, 5, 60);
    RETURN jsonb_build_object('success', false, 'error', 'Incorrect PIN. Access denied.');
  END IF;

  DELETE FROM public.auth_rate_limits WHERE scope_key = 'prt_login:' || v_clean_usn;

  v_token := 'prt-' || encode(digest(random()::text || clock_timestamp()::text || v_p.id, 'sha256'), 'hex');
  INSERT INTO public.participant_sessions (token, participant_id, expires_at)
  VALUES (v_token, v_p.id, v_expires);

  RETURN jsonb_build_object(
    'success', true,
    'token', v_token,
    'expiresAt', FLOOR(EXTRACT(EPOCH FROM v_expires) * 1000)::BIGINT,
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

CREATE OR REPLACE FUNCTION public.update_participant_avatar_atomic(
  p_participant_id TEXT,
  p_session_token TEXT,
  p_avatar TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allowed TEXT[] := ARRAY['steve','alex','creeper','slime','enderman','diamond','emerald','tnt','iron_golem','fox'];
  v_clean_avatar TEXT := LOWER(TRIM(COALESCE(p_avatar, '')));
BEGIN
  IF NOT public._verify_participant_session(p_session_token, p_participant_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized or expired participant session.');
  END IF;

  IF NOT (v_clean_avatar = ANY(v_allowed)) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid emblem selection.');
  END IF;

  UPDATE public.participants SET avatar = v_clean_avatar WHERE id = p_participant_id;
  RETURN jsonb_build_object('success', true, 'avatar', v_clean_avatar);
END;
$$;

-- 6. HARDENED PRIVILEGED RPCs (Admin session verified server-side + bounds + audit log)
CREATE OR REPLACE FUNCTION public.award_score_atomic(
  p_tx_id TEXT,
  p_idempotency_key TEXT,
  p_participant_id TEXT,
  p_game_id TEXT,
  p_points_delta INT,
  p_note TEXT DEFAULT '',
  p_admin TEXT DEFAULT '',
  p_event_id TEXT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb,
  p_admin_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_operator TEXT;
  v_existing RECORD;
  v_participant RECORD;
  v_game RECORD;
  v_clean_key TEXT;
  v_new_total INT;
  v_ts TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED: Valid non-revoked coordinator session required.');
  END IF;

  IF p_points_delta IS NULL OR p_points_delta < 1 OR p_points_delta > 10000 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid XP amount: must be a positive integer between 1 and 10000.');
  END IF;

  v_clean_key := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  IF v_clean_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.score_transactions WHERE idempotency_key = v_clean_key LIMIT 1;
    IF FOUND THEN
      SELECT COALESCE(SUM(points_delta), 0) INTO v_new_total FROM public.score_transactions WHERE participant_id = v_existing.participant_id;
      RETURN jsonb_build_object(
        'success', true, 'idempotent', true, 'newTotalScore', v_new_total,
        'transaction', jsonb_build_object(
          'id', v_existing.id, 'idempotencyKey', v_existing.idempotency_key,
          'participantId', v_existing.participant_id, 'gameId', v_existing.game_id,
          'pointsDelta', v_existing.points_delta, 'note', v_existing.note,
          'admin', v_existing.admin, 'timestamp', v_existing.timestamp
        )
      );
    END IF;
  END IF;

  SELECT id, name INTO v_participant FROM public.participants WHERE id = p_participant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Participant record not found.');
  END IF;

  SELECT id, name INTO v_game FROM public.games WHERE id = p_game_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Target game record not found.');
  END IF;

  INSERT INTO public.score_transactions (
    id, idempotency_key, event_id, participant_id, game_id, points_delta, note, admin, metadata, timestamp
  )
  VALUES (
    p_tx_id, v_clean_key, p_event_id, p_participant_id, p_game_id, p_points_delta,
    COALESCE(p_note, ''), v_operator, COALESCE(p_metadata, '{}'::jsonb), v_ts
  );

  SELECT COALESCE(SUM(points_delta), 0) INTO v_new_total FROM public.score_transactions WHERE participant_id = p_participant_id;

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details)
  VALUES ('aud-' || md5(random()::text || clock_timestamp()::text), 'XP_AWARDED', v_operator, p_participant_id,
    jsonb_build_object('txId', p_tx_id, 'xpDelta', p_points_delta, 'gameId', p_game_id));

  RETURN jsonb_build_object(
    'success', true, 'idempotent', false, 'newTotalScore', v_new_total,
    'transaction', jsonb_build_object(
      'id', p_tx_id, 'idempotencyKey', v_clean_key, 'participantId', p_participant_id,
      'gameId', p_game_id, 'pointsDelta', p_points_delta, 'note', COALESCE(p_note, ''),
      'admin', v_operator, 'timestamp', v_ts
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_participant_coins_atomic(
  p_tx_id TEXT,
  p_idempotency_key TEXT,
  p_participant_id TEXT,
  p_amount_delta INT,
  p_type TEXT DEFAULT 'admin_grant',
  p_reason TEXT DEFAULT '',
  p_admin TEXT DEFAULT '',
  p_game_id TEXT DEFAULT NULL,
  p_game_name TEXT DEFAULT NULL,
  p_admin_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_operator TEXT;
  v_existing RECORD;
  v_participant RECORD;
  v_clean_key TEXT;
  v_new_balance INT;
  v_ts TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED: Valid coordinator session required.');
  END IF;

  IF p_amount_delta IS NULL OR p_amount_delta = 0 OR ABS(p_amount_delta) > 10000 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Coin delta must be a non-zero integer within allowed range.');
  END IF;

  v_clean_key := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  IF v_clean_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.coin_transactions WHERE idempotency_key = v_clean_key LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'success', true, 'idempotent', true, 'newBalance', v_existing.new_balance,
        'transaction', jsonb_build_object(
          'id', v_existing.id, 'idempotencyKey', v_existing.idempotency_key,
          'participantId', v_existing.participant_id, 'participantName', v_existing.participant_name,
          'gameId', v_existing.game_id, 'gameName', v_existing.game_name,
          'amountDelta', v_existing.amount_delta, 'newBalance', v_existing.new_balance,
          'type', v_existing.type, 'reason', v_existing.reason,
          'admin', v_existing.admin, 'timestamp', v_existing.timestamp
        )
      );
    END IF;
  END IF;

  SELECT id, name, coins INTO v_participant FROM public.participants WHERE id = p_participant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Participant record not found.');
  END IF;

  v_new_balance := v_participant.coins + p_amount_delta;
  IF v_new_balance < 0 THEN
    RETURN jsonb_build_object('success', false, 'error', format('Insufficient coins. Available: %s.', v_participant.coins));
  END IF;

  UPDATE public.participants SET coins = v_new_balance WHERE id = p_participant_id;

  INSERT INTO public.coin_transactions (
    id, idempotency_key, participant_id, participant_name, game_id, game_name,
    amount_delta, new_balance, type, reason, admin, timestamp
  )
  VALUES (
    p_tx_id, v_clean_key, p_participant_id, v_participant.name, p_game_id, p_game_name,
    p_amount_delta, v_new_balance,
    CASE WHEN p_amount_delta > 0 THEN 'admin_grant' ELSE 'admin_deduction' END,
    COALESCE(p_reason, ''), v_operator, v_ts
  );

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details)
  VALUES ('aud-' || md5(random()::text || clock_timestamp()::text), 'COINS_ADJUSTED', v_operator, p_participant_id,
    jsonb_build_object('txId', p_tx_id, 'amountDelta', p_amount_delta, 'newBalance', v_new_balance));

  RETURN jsonb_build_object(
    'success', true, 'idempotent', false, 'newBalance', v_new_balance,
    'transaction', jsonb_build_object(
      'id', p_tx_id, 'idempotencyKey', v_clean_key, 'participantId', p_participant_id,
      'participantName', v_participant.name, 'gameId', p_game_id, 'gameName', p_game_name,
      'amountDelta', p_amount_delta, 'newBalance', v_new_balance,
      'type', CASE WHEN p_amount_delta > 0 THEN 'admin_grant' ELSE 'admin_deduction' END,
      'reason', COALESCE(p_reason, ''), 'admin', v_operator, 'timestamp', v_ts
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.join_game_atomic(
  p_tx_id TEXT,
  p_idempotency_key TEXT,
  p_participant_id TEXT,
  p_game_id TEXT,
  p_session_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_game RECORD;
  v_participant RECORD;
  v_existing RECORD;
  v_clean_key TEXT := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  v_new_balance INT;
  v_ts TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  IF NOT public._verify_participant_session(p_session_token, p_participant_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED: Valid participant login session required.');
  END IF;

  IF v_clean_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.coin_transactions WHERE idempotency_key = v_clean_key LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'success', true, 'idempotent', true, 'newBalance', v_existing.new_balance,
        'gameName', v_existing.game_name, 'cost', ABS(v_existing.amount_delta)
      );
    END IF;
  END IF;

  SELECT id, name, cost, is_active INTO v_game FROM public.games WHERE id = p_game_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Game not found.');
  END IF;
  IF NOT v_game.is_active THEN
    RETURN jsonb_build_object('success', false, 'error', 'Game is currently offline.');
  END IF;

  SELECT id, name, coins INTO v_participant FROM public.participants WHERE id = p_participant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Participant profile not found.');
  END IF;

  IF v_participant.coins < GREATEST(0, v_game.cost) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Insufficient coins. Required: %s, Available: %s.', GREATEST(0, v_game.cost), v_participant.coins)
    );
  END IF;

  v_new_balance := v_participant.coins - GREATEST(0, v_game.cost);
  UPDATE public.participants SET coins = v_new_balance WHERE id = p_participant_id;

  INSERT INTO public.coin_transactions (
    id, idempotency_key, participant_id, participant_name, game_id, game_name,
    amount_delta, new_balance, type, reason, admin, timestamp
  )
  VALUES (
    p_tx_id, v_clean_key, p_participant_id, v_participant.name, v_game.id, v_game.name,
    -GREATEST(0, v_game.cost), v_new_balance, 'game_entry', format('Entered %s', v_game.name), 'Participant Action', v_ts
  );

  RETURN jsonb_build_object(
    'success', true, 'idempotent', false, 'newBalance', v_new_balance,
    'gameName', v_game.name, 'cost', GREATEST(0, v_game.cost),
    'transaction', jsonb_build_object(
      'id', p_tx_id, 'idempotencyKey', v_clean_key, 'participantId', p_participant_id,
      'participantName', v_participant.name, 'gameId', v_game.id, 'gameName', v_game.name,
      'amountDelta', -GREATEST(0, v_game.cost), 'newBalance', v_new_balance,
      'type', 'game_entry', 'reason', format('Entered %s', v_game.name), 'admin', 'Participant Action', 'timestamp', v_ts
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rollback_score_atomic(
  p_tx_id TEXT,
  p_admin TEXT DEFAULT '',
  p_admin_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_operator TEXT;
  v_deleted RECORD;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED: Valid coordinator session required.');
  END IF;

  DELETE FROM public.score_transactions WHERE id = p_tx_id RETURNING * INTO v_deleted;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Transaction already reverted or not found.');
  END IF;

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details)
  VALUES ('aud-' || md5(random()::text || clock_timestamp()::text), 'XP_ROLLBACK', v_operator, v_deleted.participant_id,
    jsonb_build_object('txId', v_deleted.id, 'xpDelta', v_deleted.points_delta));

  RETURN jsonb_build_object('success', true, 'deletedId', v_deleted.id, 'participantId', v_deleted.participant_id, 'revertedBy', v_operator);
END;
$$;

-- Game, starting coins & roster admin RPCs
CREATE OR REPLACE FUNCTION public.save_game_atomic(
  p_id TEXT, p_name TEXT, p_cost INT, p_default_points INT, p_is_active BOOLEAN, p_admin_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_operator TEXT;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED');
  END IF;
  INSERT INTO public.games (id, name, cost, default_points, is_active)
  VALUES (p_id, TRIM(p_name), GREATEST(0, p_cost), GREATEST(1, LEAST(10000, p_default_points)), COALESCE(p_is_active, true))
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, cost = EXCLUDED.cost, default_points = EXCLUDED.default_points, is_active = EXCLUDED.is_active;
  RETURN jsonb_build_object('success', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_game_atomic(p_game_id TEXT, p_admin_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_operator TEXT;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED');
  END IF;
  DELETE FROM public.games WHERE id = p_game_id;
  RETURN jsonb_build_object('success', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_starting_coins_atomic(p_amount INT, p_admin_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_operator TEXT;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED');
  END IF;
  INSERT INTO public.system_settings (key, value, updated_at)
  VALUES ('startingCoins', jsonb_build_object('amount', GREATEST(0, p_amount)), timezone('utc'::text, now()))
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;
  RETURN jsonb_build_object('success', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_participant_atomic(p_participant_id TEXT, p_admin_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_operator TEXT;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED');
  END IF;
  DELETE FROM public.participants WHERE id = p_participant_id;
  DELETE FROM public.participant_sessions WHERE participant_id = p_participant_id;
  RETURN jsonb_build_object('success', true);
END;
$$;

-- Restrictive GRANT EXECUTE on public RPC entry points only
REVOKE ALL ON FUNCTION public.admin_login_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_login_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.validate_admin_session_atomic(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_admin_session_atomic(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.revoke_session_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_session_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.register_participant_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_participant_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.login_participant_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.login_participant_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.update_participant_avatar_atomic(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_participant_avatar_atomic(TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.award_score_atomic(TEXT, TEXT, TEXT, TEXT, INT, TEXT, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.award_score_atomic(TEXT, TEXT, TEXT, TEXT, INT, TEXT, TEXT, TEXT, JSONB, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.adjust_participant_coins_atomic(TEXT, TEXT, TEXT, INT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.adjust_participant_coins_atomic(TEXT, TEXT, TEXT, INT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.join_game_atomic(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.join_game_atomic(TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.rollback_score_atomic(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rollback_score_atomic(TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.save_game_atomic(TEXT, TEXT, INT, INT, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_game_atomic(TEXT, TEXT, INT, INT, BOOLEAN, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_game_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_game_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.update_starting_coins_atomic(INT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_starting_coins_atomic(INT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_participant_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_participant_atomic(TEXT, TEXT) TO anon, authenticated;
