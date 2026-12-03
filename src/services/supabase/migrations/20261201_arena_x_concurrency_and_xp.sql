-- ============================================================================
-- ARENA X 2.0 — MULTI-COORDINATOR CONCURRENCY, IDEMPOTENCY & ATOMIC LEDGER
-- Non-destructive migration preserving all existing participants, games,
-- score_transactions, coin_transactions, and system_settings.
-- ============================================================================

-- 1. Ensure idempotency_key columns exist on score_transactions & coin_transactions
ALTER TABLE public.score_transactions
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

ALTER TABLE public.coin_transactions
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS score_tx_idempotency_idx
  ON public.score_transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS coin_tx_idempotency_idx
  ON public.coin_transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2. Clamp any legacy negative coin balances safely and enforce non-negative check
UPDATE public.participants
SET coins = 0
WHERE coins < 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'participants_coins_non_negative'
      AND conrelid = 'public.participants'::regclass
  ) THEN
    ALTER TABLE public.participants
      ADD CONSTRAINT participants_coins_non_negative CHECK (coins >= 0);
  END IF;
END $$;

-- 3. Atomic Score Award RPC (row-locked participant verification + idempotency)
CREATE OR REPLACE FUNCTION public.award_score_atomic(
  p_tx_id TEXT,
  p_idempotency_key TEXT,
  p_participant_id TEXT,
  p_game_id TEXT,
  p_points_delta INT,
  p_note TEXT DEFAULT '',
  p_admin TEXT DEFAULT 'Coordinator',
  p_event_id TEXT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing RECORD;
  v_participant RECORD;
  v_game RECORD;
  v_clean_admin TEXT;
  v_clean_key TEXT;
  v_new_total INT;
  v_ts TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  v_clean_admin := NULLIF(TRIM(COALESCE(p_admin, '')), '');
  IF v_clean_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Authorized coordinator identity is required.');
  END IF;

  IF p_points_delta IS NULL OR p_points_delta = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Points delta must be non-zero.');
  END IF;

  v_clean_key := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  IF v_clean_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.score_transactions
    WHERE idempotency_key = v_clean_key
    LIMIT 1;

    IF FOUND THEN
      SELECT COALESCE(SUM(points_delta), 0) INTO v_new_total
      FROM public.score_transactions
      WHERE participant_id = v_existing.participant_id;

      RETURN jsonb_build_object(
        'success', true,
        'idempotent', true,
        'newTotalScore', v_new_total,
        'transaction', jsonb_build_object(
          'id', v_existing.id,
          'idempotencyKey', v_existing.idempotency_key,
          'participantId', v_existing.participant_id,
          'gameId', v_existing.game_id,
          'pointsDelta', v_existing.points_delta,
          'note', v_existing.note,
          'admin', v_existing.admin,
          'timestamp', v_existing.timestamp
        )
      );
    END IF;
  END IF;

  -- Lock target participant row cleanly to serialize concurrent awards/checks
  SELECT id, name INTO v_participant
  FROM public.participants
  WHERE id = p_participant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Participant record not found.');
  END IF;

  SELECT id, name INTO v_game
  FROM public.games
  WHERE id = p_game_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Target game record not found.');
  END IF;

  INSERT INTO public.score_transactions (
    id, idempotency_key, event_id, participant_id, game_id, points_delta, note, admin, metadata, timestamp
  )
  VALUES (
    p_tx_id,
    v_clean_key,
    p_event_id,
    p_participant_id,
    p_game_id,
    p_points_delta,
    COALESCE(p_note, ''),
    v_clean_admin,
    COALESCE(p_metadata, '{}'::jsonb),
    v_ts
  );

  SELECT COALESCE(SUM(points_delta), 0) INTO v_new_total
  FROM public.score_transactions
  WHERE participant_id = p_participant_id;

  RETURN jsonb_build_object(
    'success', true,
    'idempotent', false,
    'newTotalScore', v_new_total,
    'transaction', jsonb_build_object(
      'id', p_tx_id,
      'idempotencyKey', v_clean_key,
      'participantId', p_participant_id,
      'gameId', p_game_id,
      'pointsDelta', p_points_delta,
      'note', COALESCE(p_note, ''),
      'admin', v_clean_admin,
      'timestamp', v_ts
    )
  );
EXCEPTION
  WHEN unique_violation THEN
    SELECT * INTO v_existing
    FROM public.score_transactions
    WHERE (v_clean_key IS NOT NULL AND idempotency_key = v_clean_key) OR id = p_tx_id
    LIMIT 1;
    SELECT COALESCE(SUM(points_delta), 0) INTO v_new_total
    FROM public.score_transactions
    WHERE participant_id = p_participant_id;

    RETURN jsonb_build_object(
      'success', true,
      'idempotent', true,
      'newTotalScore', v_new_total,
      'transaction', to_jsonb(v_existing)
    );
END;
$$;

-- 4. Atomic Coin Adjustment RPC (prevents lost updates & unintended negative balances)
CREATE OR REPLACE FUNCTION public.adjust_participant_coins_atomic(
  p_tx_id TEXT,
  p_idempotency_key TEXT,
  p_participant_id TEXT,
  p_amount_delta INT,
  p_type TEXT DEFAULT 'admin_grant',
  p_reason TEXT DEFAULT '',
  p_admin TEXT DEFAULT 'Coordinator',
  p_game_id TEXT DEFAULT NULL,
  p_game_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing RECORD;
  v_participant RECORD;
  v_clean_admin TEXT;
  v_clean_key TEXT;
  v_new_balance INT;
  v_ts TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  v_clean_admin := NULLIF(TRIM(COALESCE(p_admin, '')), '');
  IF v_clean_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Coordinator attribution is required.');
  END IF;

  IF p_amount_delta IS NULL OR p_amount_delta = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Coin delta must be non-zero.');
  END IF;

  v_clean_key := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  IF v_clean_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.coin_transactions
    WHERE idempotency_key = v_clean_key
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'success', true,
        'idempotent', true,
        'newBalance', v_existing.new_balance,
        'transaction', jsonb_build_object(
          'id', v_existing.id,
          'idempotencyKey', v_existing.idempotency_key,
          'participantId', v_existing.participant_id,
          'participantName', v_existing.participant_name,
          'gameId', v_existing.game_id,
          'gameName', v_existing.game_name,
          'amountDelta', v_existing.amount_delta,
          'newBalance', v_existing.new_balance,
          'type', v_existing.type,
          'reason', v_existing.reason,
          'admin', v_existing.admin,
          'timestamp', v_existing.timestamp
        )
      );
    END IF;
  END IF;

  -- Lock row FOR UPDATE to serialize concurrent adjustments on same participant
  SELECT id, name, coins INTO v_participant
  FROM public.participants
  WHERE id = p_participant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Participant record not found.');
  END IF;

  v_new_balance := v_participant.coins + p_amount_delta;
  IF v_new_balance < 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Insufficient coins. Available: %s, Requested deduction: %s.', v_participant.coins, ABS(p_amount_delta))
    );
  END IF;

  UPDATE public.participants
  SET coins = v_new_balance
  WHERE id = p_participant_id;

  INSERT INTO public.coin_transactions (
    id, idempotency_key, participant_id, participant_name, game_id, game_name,
    amount_delta, new_balance, type, reason, admin, timestamp
  )
  VALUES (
    p_tx_id,
    v_clean_key,
    p_participant_id,
    v_participant.name,
    p_game_id,
    p_game_name,
    p_amount_delta,
    v_new_balance,
    COALESCE(NULLIF(TRIM(COALESCE(p_type, '')), ''), CASE WHEN p_amount_delta > 0 THEN 'admin_grant' ELSE 'admin_deduction' END),
    COALESCE(p_reason, ''),
    v_clean_admin,
    v_ts
  );

  RETURN jsonb_build_object(
    'success', true,
    'idempotent', false,
    'newBalance', v_new_balance,
    'transaction', jsonb_build_object(
      'id', p_tx_id,
      'idempotencyKey', v_clean_key,
      'participantId', p_participant_id,
      'participantName', v_participant.name,
      'gameId', p_game_id,
      'gameName', p_game_name,
      'amountDelta', p_amount_delta,
      'newBalance', v_new_balance,
      'type', COALESCE(NULLIF(TRIM(COALESCE(p_type, '')), ''), CASE WHEN p_amount_delta > 0 THEN 'admin_grant' ELSE 'admin_deduction' END),
      'reason', COALESCE(p_reason, ''),
      'admin', v_clean_admin,
      'timestamp', v_ts
    )
  );
EXCEPTION
  WHEN unique_violation THEN
    SELECT * INTO v_existing
    FROM public.coin_transactions
    WHERE (v_clean_key IS NOT NULL AND idempotency_key = v_clean_key) OR id = p_tx_id
    LIMIT 1;
    RETURN jsonb_build_object(
      'success', true,
      'idempotent', true,
      'newBalance', COALESCE(v_existing.new_balance, 0),
      'transaction', to_jsonb(v_existing)
    );
END;
$$;

-- 5. Atomic Join Game RPC (validates authoritative DB fee & participant coins)
CREATE OR REPLACE FUNCTION public.join_game_atomic(
  p_tx_id TEXT,
  p_idempotency_key TEXT,
  p_participant_id TEXT,
  p_game_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_game RECORD;
BEGIN
  SELECT id, name, cost, is_active INTO v_game
  FROM public.games
  WHERE id = p_game_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Game not found.');
  END IF;

  IF NOT v_game.is_active THEN
    RETURN jsonb_build_object('success', false, 'error', 'Game is currently offline.');
  END IF;

  IF v_game.cost = 0 THEN
    -- Free game entry still requires participant existence check
    IF NOT EXISTS (SELECT 1 FROM public.participants WHERE id = p_participant_id) THEN
      RETURN jsonb_build_object('success', false, 'error', 'Participant profile not found.');
    END IF;
    RETURN jsonb_build_object(
      'success', true,
      'idempotent', false,
      'gameName', v_game.name,
      'cost', 0,
      'newBalance', (SELECT coins FROM public.participants WHERE id = p_participant_id)
    );
  END IF;

  RETURN public.adjust_participant_coins_atomic(
    p_tx_id,
    p_idempotency_key,
    p_participant_id,
    -ABS(v_game.cost),
    'game_entry',
    format('Entered %s', v_game.name),
    'Participant Action',
    v_game.id,
    v_game.name
  ) || jsonb_build_object('gameName', v_game.name, 'cost', v_game.cost);
END;
$$;

-- 6. Atomic Score Rollback RPC
CREATE OR REPLACE FUNCTION public.rollback_score_atomic(
  p_tx_id TEXT,
  p_admin TEXT DEFAULT 'Coordinator'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted RECORD;
BEGIN
  DELETE FROM public.score_transactions
  WHERE id = p_tx_id
  RETURNING * INTO v_deleted;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Transaction already reverted or not found.');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'deletedId', v_deleted.id,
    'participantId', v_deleted.participant_id,
    'revertedBy', COALESCE(NULLIF(TRIM(COALESCE(p_admin, '')), ''), 'Coordinator')
  );
END;
$$;

-- 7. Ensure Realtime publication broadcasts committed rows cleanly
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.participants;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.score_transactions;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.coin_transactions;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.games;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
