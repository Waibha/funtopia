-- ============================================================================
-- ARENA X 2.0 — ADMIN-ISSUED REGISTRATION CODES & GAME HISTORY TRACKING
-- Non-destructive migration: preserves all existing participants, coins, XP,
-- games, and security hardening RPCs.
-- ============================================================================

-- 1. Add optional first_name / last_name columns to participants (preserve legacy rows)
ALTER TABLE public.participants
  ADD COLUMN IF NOT EXISTS first_name TEXT,
  ADD COLUMN IF NOT EXISTS last_name TEXT;

-- 2. Single-Use Registration Codes Table (stores SHA-256 hashes only)
CREATE TABLE IF NOT EXISTS public.registration_codes (
  id TEXT PRIMARY KEY,
  code_hash TEXT UNIQUE NOT NULL,
  code_hint TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unused' CHECK (status IN ('unused', 'redeemed', 'revoked')),
  payment_confirmed BOOLEAN NOT NULL DEFAULT true,
  payment_reference TEXT DEFAULT '',
  issued_by TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  redeemed_by_participant_id TEXT,
  redeemed_by_name TEXT,
  redeemed_at TIMESTAMPTZ,
  revoked_by TEXT,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS reg_codes_status_idx
  ON public.registration_codes (status, issued_at DESC);

ALTER TABLE public.registration_codes ENABLE ROW LEVEL SECURITY;

-- Column-scoped SELECT so code_hash stays completely unreadable from public/client queries
REVOKE ALL ON public.registration_codes FROM anon, authenticated;
GRANT SELECT (
  id,
  code_hint,
  status,
  payment_confirmed,
  payment_reference,
  issued_by,
  issued_at,
  redeemed_by_participant_id,
  redeemed_by_name,
  redeemed_at,
  revoked_by,
  revoked_at
) ON public.registration_codes TO anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'registration_codes' AND policyname = 'Read registration_codes metadata'
  ) THEN
    CREATE POLICY "Read registration_codes metadata"
      ON public.registration_codes
      FOR SELECT
      USING (true);
  END IF;
END $$;

-- 3. Game Entries History Table (Unique entryId per game registration)
CREATE TABLE IF NOT EXISTS public.game_entries (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT,
  participant_id TEXT NOT NULL,
  participant_name TEXT,
  game_id TEXT NOT NULL,
  game_name TEXT,
  coin_tx_id TEXT,
  status TEXT NOT NULL DEFAULT 'awaiting_play' CHECK (status IN ('awaiting_play', 'played', 'cancelled')),
  registered_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  played_at TIMESTAMPTZ,
  marked_by TEXT
);

CREATE INDEX IF NOT EXISTS game_entries_participant_idx
  ON public.game_entries (participant_id, registered_at DESC);
CREATE INDEX IF NOT EXISTS game_entries_game_status_idx
  ON public.game_entries (game_id, status, registered_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS game_entries_idempotency_idx
  ON public.game_entries (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.game_entries ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE ON public.game_entries FROM anon, authenticated;
GRANT SELECT ON public.game_entries TO anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'game_entries' AND policyname = 'Read game_entries public'
  ) THEN
    CREATE POLICY "Read game_entries public"
      ON public.game_entries
      FOR SELECT
      USING (true);
  END IF;
END $$;

-- 4. RPC: Coordinator Generates Single-Use Registration Code (Payment Confirmed)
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
  v_clean_id TEXT;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized coordinator session. Please sign out and sign in again to Admin Portal.');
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
    id, code_hash, code_hint, status, payment_confirmed, payment_reference, issued_by, issued_at
  )
  VALUES (
    v_clean_id,
    lower(trim(p_code_hash)),
    COALESCE(NULLIF(trim(p_code_hint), ''), 'AX2-CODE'),
    'unused',
    true,
    COALESCE(trim(p_payment_reference), ''),
    v_operator,
    v_now
  );

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'REGISTRATION_CODE_ISSUED',
    v_operator,
    v_clean_id,
    jsonb_build_object(
      'code_hint', COALESCE(NULLIF(trim(p_code_hint), ''), 'AX2-CODE'),
      'payment_confirmed', true,
      'payment_reference', COALESCE(trim(p_payment_reference), '')
    ),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'code', jsonb_build_object(
      'id', v_clean_id,
      'code_hint', COALESCE(NULLIF(trim(p_code_hint), ''), 'AX2-CODE'),
      'status', 'unused',
      'payment_confirmed', true,
      'payment_reference', COALESCE(trim(p_payment_reference), ''),
      'issued_by', v_operator,
      'issued_at', v_now
    )
  );
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('success', false, 'error', 'Duplicate registration code collision. Retry generation.');
END;
$$;

-- 5. RPC: Coordinator Revokes an Unused Registration Code
CREATE OR REPLACE FUNCTION public.revoke_registration_code_atomic(
  p_code_id TEXT,
  p_admin_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_row public.registration_codes%ROWTYPE;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized coordinator session.');
  END IF;

  SELECT * INTO v_row
  FROM public.registration_codes
  WHERE id = p_code_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Registration code not found.');
  END IF;

  IF v_row.status = 'revoked' THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'code_id', v_row.id, 'status', 'revoked');
  END IF;

  IF v_row.status <> 'unused' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only unused codes can be revoked.');
  END IF;

  UPDATE public.registration_codes
  SET status = 'revoked', revoked_by = v_operator, revoked_at = v_now
  WHERE id = v_row.id;

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'REGISTRATION_CODE_REVOKED',
    v_operator,
    v_row.id,
    jsonb_build_object('code_hint', v_row.code_hint),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'code', jsonb_build_object(
      'id', v_row.id,
      'code_hint', v_row.code_hint,
      'status', 'revoked',
      'revoked_by', v_operator,
      'revoked_at', v_now
    )
  );
END;
$$;

-- 6. RPC: Atomic Registration With Single-Use Code + Exactly 20 Welcome Coins
CREATE OR REPLACE FUNCTION public.register_with_code_atomic(
  p_participant_id TEXT,
  p_usn TEXT,
  p_first_name TEXT,
  p_last_name TEXT,
  p_pin_hash TEXT,
  p_avatar TEXT DEFAULT 'steve',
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
  v_code_hash TEXT := lower(trim(COALESCE(p_code_hash, '')));
  v_code_row public.registration_codes%ROWTYPE;
  v_existing public.participants%ROWTYPE;
  v_idem TEXT := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_rl JSONB;
  v_tx_id TEXT;
  v_token TEXT;
BEGIN
  IF length(v_first) < 1 OR length(v_last) < 1 THEN
    RETURN jsonb_build_object('success', false, 'error', 'First Name and Last Name are required.');
  END IF;

  IF p_pin_hash IS NULL OR length(trim(p_pin_hash)) <> 64 OR trim(p_pin_hash) !~ '^[0-9a-fA-F]{64}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Valid hashed password is required.');
  END IF;

  IF length(v_code_hash) <> 64 OR v_code_hash !~ '^[0-9a-fA-F]{64}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'A valid admin-issued registration code is required.');
  END IF;

  v_rl := public._check_rate_limit('reg_code:' || v_code_hash, 12, 60, 60);
  IF NOT COALESCE((v_rl->>'allowed')::BOOLEAN, false) THEN
    RETURN jsonb_build_object('success', false, 'error', COALESCE(v_rl->>'error', 'Too many registration attempts. Please wait a moment.'));
  END IF;

  -- Idempotency protection against double clicks / retries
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

  -- Lock registration code row to eliminate race conditions / double redemption
  SELECT * INTO v_code_row
  FROM public.registration_codes
  WHERE code_hash = v_code_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid registration code. Please verify with an administrator.');
  END IF;

  IF v_code_row.status = 'revoked' THEN
    RETURN jsonb_build_object('success', false, 'error', 'This registration code has been revoked.');
  END IF;

  IF v_code_row.status <> 'unused' THEN
    RETURN jsonb_build_object('success', false, 'error', 'This registration code has already been redeemed.');
  END IF;

  IF v_code_row.payment_confirmed IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'error', 'Registration code lacks coordinator payment confirmation.');
  END IF;

  v_full_name := v_first || ' ' || v_last;
  IF v_clean_id = '' THEN
    v_clean_id := 'p-' || replace(gen_random_uuid()::text, '-', '');
  END IF;
  IF v_clean_usn = '' THEN
    v_clean_usn := 'AX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  END IF;

  INSERT INTO public.participants (
    id, usn, name, first_name, last_name, pin_hash, avatar, coins, created_at
  )
  VALUES (
    v_clean_id,
    v_clean_usn,
    v_full_name,
    v_first,
    v_last,
    lower(trim(p_pin_hash)),
    COALESCE(NULLIF(trim(p_avatar), ''), 'steve'),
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
    amount_delta, new_balance, type, reason, admin, timestamp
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
    v_clean_usn,
    v_clean_id,
    jsonb_build_object(
      'code_id', v_code_row.id,
      'code_hint', v_code_row.code_hint,
      'welcome_coins', v_welcome_coins,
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
      'avatar', COALESCE(NULLIF(trim(p_avatar), ''), 'steve'),
      'coins', v_welcome_coins,
      'created_at', v_now
    )
  );
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('success', false, 'error', 'Duplicate Participant ID collision. Please submit again.');
END;
$$;

-- 7. Update join_game_atomic (preserving exact parameter signature & _verify_participant_session arg order)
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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_game RECORD;
  v_participant RECORD;
  v_existing RECORD;
  v_existing_entry RECORD;
  v_clean_key TEXT := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  v_new_balance INT;
  v_entry_id TEXT;
  v_ts TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  IF NOT public._verify_participant_session(p_session_token, p_participant_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED: Valid participant login session required.');
  END IF;

  IF v_clean_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.coin_transactions WHERE idempotency_key = v_clean_key LIMIT 1;
    IF FOUND THEN
      SELECT * INTO v_existing_entry FROM public.game_entries WHERE coin_tx_id = v_existing.id LIMIT 1;
      RETURN jsonb_build_object(
        'success', true,
        'idempotent', true,
        'newBalance', v_existing.new_balance,
        'gameName', v_existing.game_name,
        'cost', ABS(v_existing.amount_delta),
        'entryId', v_existing_entry.id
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

  SELECT * INTO v_participant FROM public.participants WHERE id = p_participant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Participant profile not found.');
  END IF;

  IF COALESCE(v_participant.coins, 0) < GREATEST(0, COALESCE(v_game.cost, 0)) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Insufficient coins. Required: %s, Available: %s.', GREATEST(0, COALESCE(v_game.cost, 0)), COALESCE(v_participant.coins, 0))
    );
  END IF;

  v_new_balance := COALESCE(v_participant.coins, 0) - GREATEST(0, COALESCE(v_game.cost, 0));
  v_entry_id := 'ge-' || replace(gen_random_uuid()::text, '-', '');

  UPDATE public.participants SET coins = v_new_balance WHERE id = p_participant_id;

  INSERT INTO public.coin_transactions (
    id, idempotency_key, participant_id, participant_name, game_id, game_name,
    amount_delta, new_balance, type, reason, admin, timestamp
  )
  VALUES (
    p_tx_id, v_clean_key, p_participant_id, v_participant.name, v_game.id, v_game.name,
    -GREATEST(0, COALESCE(v_game.cost, 0)), v_new_balance, 'game_entry', format('Entered %s', v_game.name), 'Participant Action', v_ts
  );

  INSERT INTO public.game_entries (
    id, idempotency_key, participant_id, participant_name, game_id, game_name,
    coin_tx_id, status, registered_at
  )
  VALUES (
    v_entry_id, v_clean_key, p_participant_id, v_participant.name, v_game.id, v_game.name,
    p_tx_id, 'awaiting_play', v_ts
  );

  RETURN jsonb_build_object(
    'success', true,
    'idempotent', false,
    'newBalance', v_new_balance,
    'gameName', v_game.name,
    'cost', GREATEST(0, COALESCE(v_game.cost, 0)),
    'entryId', v_entry_id,
    'transaction', jsonb_build_object(
      'id', p_tx_id, 'idempotencyKey', v_clean_key, 'participantId', p_participant_id,
      'participantName', v_participant.name, 'gameId', v_game.id, 'gameName', v_game.name,
      'amountDelta', -GREATEST(0, COALESCE(v_game.cost, 0)), 'newBalance', v_new_balance,
      'type', 'game_entry', 'reason', format('Entered %s', v_game.name), 'admin', 'Participant Action', 'timestamp', v_ts
    ),
    'entry', jsonb_build_object(
      'id', v_entry_id, 'idempotencyKey', v_clean_key, 'participantId', p_participant_id,
      'participantName', v_participant.name, 'gameId', v_game.id, 'gameName', v_game.name,
      'coinTxId', p_tx_id, 'status', 'awaiting_play', 'registeredAt', v_ts, 'playedAt', NULL, 'markedBy', NULL
    )
  );
END;
$$;

-- 8. RPC: Coordinator Marks a Specific Game Entry as Played (Zero coin/XP mutations)
CREATE OR REPLACE FUNCTION public.mark_game_entry_played_atomic(
  p_entry_id TEXT,
  p_admin_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_operator TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_entry public.game_entries%ROWTYPE;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized coordinator session.');
  END IF;

  SELECT * INTO v_entry
  FROM public.game_entries
  WHERE id = p_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Game registration entry not found.');
  END IF;

  IF v_entry.status = 'played' THEN
    RETURN jsonb_build_object(
      'success', true,
      'idempotent', true,
      'entry', jsonb_build_object(
        'id', v_entry.id,
        'status', v_entry.status,
        'played_at', v_entry.played_at,
        'marked_by', v_entry.marked_by
      )
    );
  END IF;

  IF v_entry.status <> 'awaiting_play' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Cannot mark a cancelled entry as played.');
  END IF;

  UPDATE public.game_entries
  SET status = 'played', played_at = v_now, marked_by = v_operator
  WHERE id = v_entry.id;

  INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    'GAME_ENTRY_MARKED_PLAYED',
    v_operator,
    v_entry.id,
    jsonb_build_object(
      'participant_id', v_entry.participant_id,
      'game_id', v_entry.game_id,
      'game_name', v_entry.game_name
    ),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'entry', jsonb_build_object(
      'id', v_entry.id,
      'participant_id', v_entry.participant_id,
      'participant_name', v_entry.participant_name,
      'game_id', v_entry.game_id,
      'game_name', v_entry.game_name,
      'status', 'played',
      'registered_at', v_entry.registered_at,
      'played_at', v_now,
      'marked_by', v_operator
    )
  );
END;
$$;

-- 9. Grants & Realtime Publication
REVOKE ALL ON FUNCTION public.generate_registration_code_atomic(TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.generate_registration_code_atomic(TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.revoke_registration_code_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_registration_code_atomic(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.register_with_code_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_with_code_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.mark_game_entry_played_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_game_entry_played_atomic(TEXT, TEXT) TO anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND tablename = 'registration_codes'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.registration_codes;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND tablename = 'game_entries'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.game_entries;
    END IF;
  END IF;
END $$;
