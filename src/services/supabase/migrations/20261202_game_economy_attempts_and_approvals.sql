-- ============================================================================
-- ARENA X 2.0 — ESCALATING ENTRY COST, GAME ATTEMPTS & APPROVAL LEDGER
-- Non-destructive incremental migration (safe after 20261202_complete_security_registration_setup.sql)
-- Preserves all participants, games, coin_transactions, score_transactions,
-- registration_codes, and game_entries.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Extend game_entries with explicit attempt_number, entry_cost & outcome fields
ALTER TABLE public.game_entries
  ADD COLUMN IF NOT EXISTS attempt_number INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS entry_cost INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS outcome TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reviewed_by TEXT,
  ADD COLUMN IF NOT EXISTS reward_tx_id TEXT,
  ADD COLUMN IF NOT EXISTS review_note TEXT DEFAULT '';

DO $$
DECLARE
  c RECORD;
BEGIN
  -- Refresh status check constraint to support both legacy ('played') and explicit approval states
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.game_entries'::regclass
      AND contype = 'c'
      AND (pg_get_constraintdef(oid) ILIKE '%status%' OR pg_get_constraintdef(oid) ILIKE '%outcome%')
  LOOP
    EXECUTE format('ALTER TABLE public.game_entries DROP CONSTRAINT IF EXISTS %I', c.conname);
  END LOOP;

  ALTER TABLE public.game_entries
    ADD CONSTRAINT game_entries_status_check
      CHECK (status IN ('awaiting_play', 'played', 'approved_won', 'approved_lost', 'needs_review', 'cancelled')),
    ADD CONSTRAINT game_entries_outcome_check
      CHECK (outcome IN ('pending', 'won', 'lost', 'rejected'));
END $$;

CREATE INDEX IF NOT EXISTS game_entries_p_g_idx
  ON public.game_entries (participant_id, game_id, attempt_number DESC);
CREATE INDEX IF NOT EXISTS game_entries_outcome_idx
  ON public.game_entries (outcome, registered_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS game_entries_reward_tx_uidx
  ON public.game_entries (reward_tx_id)
  WHERE reward_tx_id IS NOT NULL;

-- Performance indexes for 400+ participants & high-concurrency lookups
CREATE INDEX IF NOT EXISTS score_tx_p_ts_idx
  ON public.score_transactions (participant_id, "timestamp" DESC);
CREATE INDEX IF NOT EXISTS coin_tx_p_ts_idx
  ON public.coin_transactions (participant_id, "timestamp" DESC);

-- 2. Authoritative Per-(Participant, Game) Stats Table (Escalating Price State)
CREATE TABLE IF NOT EXISTS public.participant_game_stats (
  participant_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  approved_wins INT NOT NULL DEFAULT 0 CHECK (approved_wins >= 0),
  total_attempts INT NOT NULL DEFAULT 0 CHECK (total_attempts >= 0),
  last_attempt_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (participant_id, game_id)
);

CREATE INDEX IF NOT EXISTS participant_game_stats_game_idx
  ON public.participant_game_stats (game_id, approved_wins DESC);

-- Non-destructive backfill from any pre-existing game_entries
INSERT INTO public.participant_game_stats (participant_id, game_id, approved_wins, total_attempts, last_attempt_at)
SELECT
  participant_id,
  game_id,
  COUNT(*) FILTER (WHERE outcome = 'won')::INT AS approved_wins,
  COUNT(*)::INT AS total_attempts,
  MAX(registered_at) AS last_attempt_at
FROM public.game_entries
WHERE status <> 'cancelled'
GROUP BY participant_id, game_id
ON CONFLICT (participant_id, game_id) DO NOTHING;

ALTER TABLE public.participant_game_stats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Read participant_game_stats public" ON public.participant_game_stats;
CREATE POLICY "Read participant_game_stats public"
  ON public.participant_game_stats
  FOR SELECT
  USING (true);

REVOKE ALL ON public.participant_game_stats FROM anon, authenticated;
GRANT SELECT ON public.participant_game_stats TO anon, authenticated;

-- 3. Authoritative Cost Helper: BASE_COST * 2^(APPROVED_WINS)
CREATE OR REPLACE FUNCTION public._compute_escalated_cost(p_base_cost INT, p_approved_wins INT)
RETURNS INT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_base INT := GREATEST(0, COALESCE(p_base_cost, 0));
  v_wins INT := LEAST(20, GREATEST(0, COALESCE(p_approved_wins, 0)));
  v_mult BIGINT := 1;
  i INT := 0;
BEGIN
  WHILE i < v_wins LOOP
    v_mult := v_mult * 2;
    i := i + 1;
  END LOOP;
  RETURN LEAST(2147483647::BIGINT, v_base::BIGINT * v_mult)::INT;
END;
$$;

REVOKE ALL ON FUNCTION public._compute_escalated_cost(INT, INT) FROM PUBLIC, anon, authenticated;

-- 4. Update register_with_code_atomic: accept valid emblem (including 'golem' & 'iron_golem')
--    while enforcing random automatic selection if 'auto' is passed.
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

  IF p_pin_hash IS NULL OR length(trim(p_pin_hash)) <> 64 OR trim(p_pin_hash) !~ '^[0-9a-fA-F]{64}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Valid hashed password is required.');
  END IF;

  IF length(v_code_hash) <> 64 OR v_code_hash !~ '^[0-9a-fA-F]{64}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'A valid admin-issued registration code is required.');
  END IF;

  IF v_clean_avatar = 'iron_golem' THEN
    v_clean_avatar := 'golem';
  END IF;

  IF NOT (v_clean_avatar = ANY(v_allowed_avatars)) THEN
    -- Choose least-used emblem with randomized tie-break on server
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

  -- Explicit coordinator payment verification check required prior to awarding 20 welcome coins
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
    v_clean_usn,
    v_clean_id,
    jsonb_build_object(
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
  RETURN jsonb_build_object('success', false, 'error', 'Duplicate Participant ID collision. Please submit again.');
END;
$$;

-- 5. Lock emblem against participant self-regeneration once permanently allocated
CREATE OR REPLACE FUNCTION public.update_participant_avatar_atomic(
  p_participant_id TEXT,
  p_session_token TEXT,
  p_avatar TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_existing RECORD;
BEGIN
  IF NOT public._verify_participant_session(p_session_token, p_participant_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized or expired participant session.');
  END IF;

  SELECT id, avatar INTO v_existing FROM public.participants WHERE id = p_participant_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Participant record not found.');
  END IF;

  RETURN jsonb_build_object(
    'success', false,
    'error', 'Arena emblems are permanently assigned at registration and cannot be changed.'
  );
END;
$$;

-- 6. Escalating-Cost Atomic Game Attempt Creation (join_game_atomic)
--    NEXT COST = ORIGINAL_GAME_COST * 2^(APPROVED_WINS)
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
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_game RECORD;
  v_participant RECORD;
  v_stats RECORD;
  v_existing RECORD;
  v_existing_entry RECORD;
  v_clean_key TEXT := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  v_approved_wins INT := 0;
  v_prior_attempts INT := 0;
  v_attempt_number INT := 1;
  v_cost INT := 0;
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
        'attemptNumber', COALESCE(v_existing_entry.attempt_number, 1),
        'entryId', v_existing_entry.id
      );
    END IF;
  END IF;

  SELECT id, name, cost, default_points, is_active INTO v_game
  FROM public.games
  WHERE id = p_game_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Game not found.');
  END IF;
  IF v_game.is_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'error', 'Game is currently offline.');
  END IF;

  SELECT * INTO v_participant
  FROM public.participants
  WHERE id = p_participant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Participant profile not found.');
  END IF;

  -- Lock or initialize per-(participant, game) stats row
  INSERT INTO public.participant_game_stats (participant_id, game_id, approved_wins, total_attempts, updated_at)
  VALUES (p_participant_id, p_game_id, 0, 0, v_ts)
  ON CONFLICT (participant_id, game_id) DO NOTHING;

  SELECT * INTO v_stats
  FROM public.participant_game_stats
  WHERE participant_id = p_participant_id AND game_id = p_game_id
  FOR UPDATE;

  -- Also verify approved_wins and attempt_number against game_entries cleanly
  SELECT
    GREATEST(
      COALESCE(v_stats.approved_wins, 0),
      COUNT(*) FILTER (WHERE outcome = 'won')::INT
    ),
    GREATEST(
      COALESCE(v_stats.total_attempts, 0),
      COALESCE(MAX(attempt_number), 0)::INT
    )
  INTO v_approved_wins, v_prior_attempts
  FROM public.game_entries
  WHERE participant_id = p_participant_id AND game_id = p_game_id AND status <> 'cancelled';

  v_cost := public._compute_escalated_cost(COALESCE(v_game.cost, 0), v_approved_wins);
  v_attempt_number := v_prior_attempts + 1;

  IF COALESCE(v_participant.coins, 0) < v_cost THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Insufficient coins. Required: %s, Available: %s.', v_cost, COALESCE(v_participant.coins, 0)),
      'requiredCost', v_cost,
      'approvedWins', v_approved_wins
    );
  END IF;

  v_new_balance := COALESCE(v_participant.coins, 0) - v_cost;
  v_entry_id := 'ge-' || replace(gen_random_uuid()::text, '-', '');

  UPDATE public.participants
  SET coins = v_new_balance
  WHERE id = p_participant_id;

  UPDATE public.participant_game_stats
  SET approved_wins = v_approved_wins,
      total_attempts = v_attempt_number,
      last_attempt_at = v_ts,
      updated_at = v_ts
  WHERE participant_id = p_participant_id AND game_id = p_game_id;

  INSERT INTO public.coin_transactions (
    id, idempotency_key, participant_id, participant_name, game_id, game_name,
    amount_delta, new_balance, type, reason, admin, "timestamp"
  )
  VALUES (
    p_tx_id, v_clean_key, p_participant_id, v_participant.name, v_game.id, v_game.name,
    -v_cost, v_new_balance, 'game_entry',
    format('Entry fee for %s (Attempt #%s)', v_game.name, v_attempt_number),
    'Participant Action', v_ts
  );

  INSERT INTO public.game_entries (
    id, idempotency_key, participant_id, participant_name, game_id, game_name,
    coin_tx_id, attempt_number, entry_cost, status, outcome, registered_at
  )
  VALUES (
    v_entry_id, v_clean_key, p_participant_id, v_participant.name, v_game.id, v_game.name,
    p_tx_id, v_attempt_number, v_cost, 'awaiting_play', 'pending', v_ts
  );

  RETURN jsonb_build_object(
    'success', true,
    'idempotent', false,
    'newBalance', v_new_balance,
    'gameName', v_game.name,
    'cost', v_cost,
    'baseCost', GREATEST(0, COALESCE(v_game.cost, 0)),
    'approvedWins', v_approved_wins,
    'attemptNumber', v_attempt_number,
    'entryId', v_entry_id,
    'transaction', jsonb_build_object(
      'id', p_tx_id, 'idempotencyKey', v_clean_key, 'participantId', p_participant_id,
      'participantName', v_participant.name, 'gameId', v_game.id, 'gameName', v_game.name,
      'amountDelta', -v_cost, 'newBalance', v_new_balance,
      'type', 'game_entry',
      'reason', format('Entry fee for %s (Attempt #%s)', v_game.name, v_attempt_number),
      'admin', 'Participant Action',
      'timestamp', v_ts
    ),
    'entry', jsonb_build_object(
      'id', v_entry_id, 'idempotencyKey', v_clean_key, 'participantId', p_participant_id,
      'participantName', v_participant.name, 'gameId', v_game.id, 'gameName', v_game.name,
      'coinTxId', p_tx_id, 'attemptNumber', v_attempt_number, 'entryCost', v_cost,
      'status', 'awaiting_play', 'outcome', 'pending',
      'registeredAt', v_ts, 'playedAt', NULL, 'markedBy', NULL,
      'reviewedAt', NULL, 'reviewedBy', NULL, 'rewardTxId', NULL, 'reviewNote', ''
    ),
    'stats', jsonb_build_object(
      'participantId', p_participant_id,
      'gameId', v_game.id,
      'approvedWins', v_approved_wins,
      'totalAttempts', v_attempt_number,
      'nextCost', v_cost
    )
  );
END;
$$;

-- 7. Coordinator Atomic Approval / Review of Game Attempts
--    Approve Won -> records win, increments approved_wins, doubles next cost, awards game points ONCE
--    Approve Lost -> records loss, leaves approved_wins and next cost unchanged
--    Reject / Needs Review -> flags outcome='rejected', status='needs_review' without rewards
CREATE OR REPLACE FUNCTION public.review_game_attempt_atomic(
  p_entry_id TEXT,
  p_outcome TEXT,
  p_note TEXT DEFAULT '',
  p_points_override INT DEFAULT NULL,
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
  v_clean_outcome TEXT := lower(trim(COALESCE(p_outcome, '')));
  v_clean_note TEXT := trim(COALESCE(p_note, ''));
  v_entry public.game_entries%ROWTYPE;
  v_game RECORD;
  v_stats RECORD;
  v_points_awarded INT := 0;
  v_reward_tx_id TEXT := NULL;
  v_reward_idem TEXT;
  v_new_wins INT := 0;
  v_next_cost INT := 0;
  v_score_tx_row RECORD;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED: Valid coordinator session required.');
  END IF;

  IF v_clean_outcome NOT IN ('won', 'lost', 'rejected') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid review outcome. Must be won, lost, or rejected.');
  END IF;

  SELECT * INTO v_entry
  FROM public.game_entries
  WHERE id = p_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Game attempt record not found.');
  END IF;

  IF v_entry.status = 'cancelled' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Cancelled game attempts cannot be reviewed.');
  END IF;

  -- Prevent duplicate approvals or tampering after outcome is finalized
  IF v_entry.outcome IN ('won', 'lost') THEN
    IF v_entry.outcome = v_clean_outcome THEN
      RETURN jsonb_build_object(
        'success', true,
        'idempotent', true,
        'entry', jsonb_build_object(
          'id', v_entry.id,
          'participantId', v_entry.participant_id,
          'gameId', v_entry.game_id,
          'status', v_entry.status,
          'outcome', v_entry.outcome,
          'reviewedAt', v_entry.reviewed_at,
          'reviewedBy', v_entry.reviewed_by,
          'rewardTxId', v_entry.reward_tx_id
        )
      );
    END IF;
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Attempt already finalized as %s by %s and cannot be changed.', upper(v_entry.outcome), COALESCE(v_entry.reviewed_by, 'Coordinator'))
    );
  END IF;

  SELECT id, name, cost, default_points INTO v_game
  FROM public.games
  WHERE id = v_entry.game_id;

  -- Lock stats row cleanly
  INSERT INTO public.participant_game_stats (participant_id, game_id, approved_wins, total_attempts, updated_at)
  VALUES (v_entry.participant_id, v_entry.game_id, 0, COALESCE(v_entry.attempt_number, 1), v_now)
  ON CONFLICT (participant_id, game_id) DO NOTHING;

  SELECT * INTO v_stats
  FROM public.participant_game_stats
  WHERE participant_id = v_entry.participant_id AND game_id = v_entry.game_id
  FOR UPDATE;

  IF v_clean_outcome = 'won' THEN
    v_points_awarded := GREATEST(
      1,
      LEAST(
        10000,
        COALESCE(
          NULLIF(p_points_override, 0),
          v_game.default_points,
          10
        )
      )
    );
    v_new_wins := COALESCE(v_stats.approved_wins, 0) + 1;
    v_reward_idem := 'win-reward:' || v_entry.id;

    -- Check idempotency if reward transaction somehow already exists
    SELECT * INTO v_score_tx_row FROM public.score_transactions WHERE idempotency_key = v_reward_idem LIMIT 1;
    IF FOUND THEN
      v_reward_tx_id := v_score_tx_row.id;
    ELSE
      v_reward_tx_id := 'tx-win-' || v_entry.id;
      INSERT INTO public.score_transactions (
        id, idempotency_key, participant_id, game_id, points_delta, note, admin, metadata, "timestamp"
      )
      VALUES (
        v_reward_tx_id,
        v_reward_idem,
        v_entry.participant_id,
        v_entry.game_id,
        v_points_awarded,
        COALESCE(NULLIF(v_clean_note, ''), format('Approved Win • %s (Attempt #%s)', COALESCE(v_game.name, v_entry.game_name), COALESCE(v_entry.attempt_number, 1))),
        v_operator,
        jsonb_build_object('entryId', v_entry.id, 'attemptNumber', COALESCE(v_entry.attempt_number, 1), 'outcome', 'won'),
        v_now
      );
    END IF;

    UPDATE public.participant_game_stats
    SET approved_wins = v_new_wins,
        updated_at = v_now
    WHERE participant_id = v_entry.participant_id AND game_id = v_entry.game_id;

    UPDATE public.game_entries
    SET status = 'approved_won',
        outcome = 'won',
        played_at = COALESCE(played_at, v_now),
        marked_by = v_operator,
        reviewed_at = v_now,
        reviewed_by = v_operator,
        reward_tx_id = v_reward_tx_id,
        review_note = v_clean_note
    WHERE id = v_entry.id;

    v_next_cost := public._compute_escalated_cost(COALESCE(v_game.cost, 0), v_new_wins);

    INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
    VALUES (
      'aud-' || replace(gen_random_uuid()::text, '-', ''),
      'GAME_ATTEMPT_APPROVED_WON',
      v_operator,
      v_entry.id,
      jsonb_build_object(
        'participant_id', v_entry.participant_id,
        'game_id', v_entry.game_id,
        'attempt_number', v_entry.attempt_number,
        'points_awarded', v_points_awarded,
        'approved_wins', v_new_wins,
        'next_cost', v_next_cost
      ),
      v_now
    );

    RETURN jsonb_build_object(
      'success', true,
      'idempotent', false,
      'entry', jsonb_build_object(
        'id', v_entry.id,
        'participantId', v_entry.participant_id,
        'participantName', v_entry.participant_name,
        'gameId', v_entry.game_id,
        'gameName', COALESCE(v_game.name, v_entry.game_name),
        'attemptNumber', COALESCE(v_entry.attempt_number, 1),
        'entryCost', COALESCE(v_entry.entry_cost, 0),
        'status', 'approved_won',
        'outcome', 'won',
        'registeredAt', v_entry.registered_at,
        'playedAt', COALESCE(v_entry.played_at, v_now),
        'markedBy', v_operator,
        'reviewedAt', v_now,
        'reviewedBy', v_operator,
        'rewardTxId', v_reward_tx_id,
        'reviewNote', v_clean_note
      ),
      'stats', jsonb_build_object(
        'participantId', v_entry.participant_id,
        'gameId', v_entry.game_id,
        'approvedWins', v_new_wins,
        'totalAttempts', COALESCE(v_stats.total_attempts, COALESCE(v_entry.attempt_number, 1)),
        'nextCost', v_next_cost
      ),
      'transaction', jsonb_build_object(
        'id', v_reward_tx_id,
        'idempotencyKey', v_reward_idem,
        'participantId', v_entry.participant_id,
        'gameId', v_entry.game_id,
        'pointsDelta', v_points_awarded,
        'note', COALESCE(NULLIF(v_clean_note, ''), format('Approved Win • %s (Attempt #%s)', COALESCE(v_game.name, v_entry.game_name), COALESCE(v_entry.attempt_number, 1))),
        'admin', v_operator,
        'timestamp', v_now
      )
    );
  ELSIF v_clean_outcome = 'lost' THEN
    v_new_wins := COALESCE(v_stats.approved_wins, 0);
    v_next_cost := public._compute_escalated_cost(COALESCE(v_game.cost, 0), v_new_wins);

    UPDATE public.game_entries
    SET status = 'approved_lost',
        outcome = 'lost',
        played_at = COALESCE(played_at, v_now),
        marked_by = v_operator,
        reviewed_at = v_now,
        reviewed_by = v_operator,
        review_note = v_clean_note
    WHERE id = v_entry.id;

    INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
    VALUES (
      'aud-' || replace(gen_random_uuid()::text, '-', ''),
      'GAME_ATTEMPT_APPROVED_LOST',
      v_operator,
      v_entry.id,
      jsonb_build_object(
        'participant_id', v_entry.participant_id,
        'game_id', v_entry.game_id,
        'attempt_number', v_entry.attempt_number,
        'approved_wins', v_new_wins,
        'next_cost', v_next_cost
      ),
      v_now
    );

    RETURN jsonb_build_object(
      'success', true,
      'idempotent', false,
      'entry', jsonb_build_object(
        'id', v_entry.id,
        'participantId', v_entry.participant_id,
        'participantName', v_entry.participant_name,
        'gameId', v_entry.game_id,
        'gameName', COALESCE(v_game.name, v_entry.game_name),
        'attemptNumber', COALESCE(v_entry.attempt_number, 1),
        'entryCost', COALESCE(v_entry.entry_cost, 0),
        'status', 'approved_lost',
        'outcome', 'lost',
        'registeredAt', v_entry.registered_at,
        'playedAt', COALESCE(v_entry.played_at, v_now),
        'markedBy', v_operator,
        'reviewedAt', v_now,
        'reviewedBy', v_operator,
        'rewardTxId', NULL,
        'reviewNote', v_clean_note
      ),
      'stats', jsonb_build_object(
        'participantId', v_entry.participant_id,
        'gameId', v_entry.game_id,
        'approvedWins', v_new_wins,
        'totalAttempts', COALESCE(v_stats.total_attempts, COALESCE(v_entry.attempt_number, 1)),
        'nextCost', v_next_cost
      )
    );
  ELSE
    -- rejected / needs_review
    v_new_wins := COALESCE(v_stats.approved_wins, 0);
    v_next_cost := public._compute_escalated_cost(COALESCE(v_game.cost, 0), v_new_wins);

    UPDATE public.game_entries
    SET status = 'needs_review',
        outcome = 'rejected',
        reviewed_at = v_now,
        reviewed_by = v_operator,
        review_note = v_clean_note
    WHERE id = v_entry.id;

    INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
    VALUES (
      'aud-' || replace(gen_random_uuid()::text, '-', ''),
      'GAME_ATTEMPT_NEEDS_REVIEW',
      v_operator,
      v_entry.id,
      jsonb_build_object('note', v_clean_note),
      v_now
    );

    RETURN jsonb_build_object(
      'success', true,
      'idempotent', false,
      'entry', jsonb_build_object(
        'id', v_entry.id,
        'participantId', v_entry.participant_id,
        'participantName', v_entry.participant_name,
        'gameId', v_entry.game_id,
        'gameName', COALESCE(v_game.name, v_entry.game_name),
        'attemptNumber', COALESCE(v_entry.attempt_number, 1),
        'entryCost', COALESCE(v_entry.entry_cost, 0),
        'status', 'needs_review',
        'outcome', 'rejected',
        'registeredAt', v_entry.registered_at,
        'playedAt', v_entry.played_at,
        'markedBy', v_operator,
        'reviewedAt', v_now,
        'reviewedBy', v_operator,
        'rewardTxId', NULL,
        'reviewNote', v_clean_note
      ),
      'stats', jsonb_build_object(
        'participantId', v_entry.participant_id,
        'gameId', v_entry.game_id,
        'approvedWins', v_new_wins,
        'totalAttempts', COALESCE(v_stats.total_attempts, COALESCE(v_entry.attempt_number, 1)),
        'nextCost', v_next_cost
      )
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.review_game_attempt_atomic(TEXT, TEXT, TEXT, INT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_game_attempt_atomic(TEXT, TEXT, TEXT, INT, TEXT) TO anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND tablename = 'participant_game_stats'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.participant_game_stats;
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
