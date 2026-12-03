-- ============================================================================
-- ARENA X 2.0 — CONFIGURABLE GAME WIN COIN REFUNDS (ATOMIC & IDEMPOTENT)
-- ============================================================================
-- Non-destructive incremental migration.
-- Run in Supabase SQL Editor AFTER:
--   1. 20261202_complete_security_registration_setup.sql
--   2. 20261202_game_economy_attempts_and_approvals.sql
--
-- Features:
--   - Adds default_coin_refund INT NOT NULL DEFAULT 0 (>= 0) on public.games
--   - Adds coin_refund_amount & coin_refund_tx_id audit columns on public.game_entries
--   - Updates save_game_atomic to persist default_coin_refund safely
--   - Updates review_game_attempt_atomic so ONLY 'won' approvals credit the
--     configured coin refund atomically inside the same DB transaction with
--     coin_transactions idempotency_key ('win-refund:' || entry_id) protection
--   - Lost and Needs Review outcomes NEVER credit refunds
-- ============================================================================

-- 1. Non-destructive schema additions
ALTER TABLE public.games
  ADD COLUMN IF NOT EXISTS default_coin_refund INT NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'games_default_coin_refund_nonneg'
      AND conrelid = 'public.games'::regclass
  ) THEN
    ALTER TABLE public.games
      ADD CONSTRAINT games_default_coin_refund_nonneg CHECK (default_coin_refund >= 0);
  END IF;
END $$;

ALTER TABLE public.game_entries
  ADD COLUMN IF NOT EXISTS coin_refund_amount INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS coin_refund_tx_id TEXT;

-- 2. Update save_game_atomic cleanly (drop old overload to prevent PostgREST ambiguity)
DROP FUNCTION IF EXISTS public.save_game_atomic(TEXT, TEXT, INT, INT, BOOLEAN, TEXT);

CREATE OR REPLACE FUNCTION public.save_game_atomic(
  p_id TEXT,
  p_name TEXT,
  p_cost INT,
  p_default_points INT,
  p_is_active BOOLEAN,
  p_admin_token TEXT,
  p_default_coin_refund INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_operator TEXT;
BEGIN
  v_operator := public._verify_admin_session(p_admin_token);
  IF v_operator IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED');
  END IF;

  INSERT INTO public.games (id, name, cost, default_points, default_coin_refund, is_active)
  VALUES (
    p_id,
    TRIM(p_name),
    GREATEST(0, COALESCE(p_cost, 0)),
    GREATEST(1, LEAST(10000, COALESCE(p_default_points, 10))),
    GREATEST(0, COALESCE(p_default_coin_refund, 0)),
    COALESCE(p_is_active, true)
  )
  ON CONFLICT (id) DO UPDATE
    SET name = EXCLUDED.name,
        cost = EXCLUDED.cost,
        default_points = EXCLUDED.default_points,
        default_coin_refund = EXCLUDED.default_coin_refund,
        is_active = EXCLUDED.is_active;

  RETURN jsonb_build_object('success', true);
END;
$$;

-- 3. Update review_game_attempt_atomic with atomic idempotent Win Coin Refund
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
  v_participant RECORD;
  v_points_awarded INT := 0;
  v_reward_tx_id TEXT := NULL;
  v_reward_idem TEXT;
  v_refund_amount INT := 0;
  v_refund_tx_id TEXT := NULL;
  v_refund_idem TEXT;
  v_refund_credited BOOLEAN := false;
  v_existing_refund_tx RECORD;
  v_new_balance INT := NULL;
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

  -- Prevent duplicate approvals, duplicate XP, or duplicate coin refunds after outcome is finalized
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
          'rewardTxId', v_entry.reward_tx_id,
          'coinRefundAmount', COALESCE(v_entry.coin_refund_amount, 0),
          'coinRefundTxId', v_entry.coin_refund_tx_id
        )
      );
    END IF;
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Attempt already finalized as %s by %s and cannot be changed.', upper(v_entry.outcome), COALESCE(v_entry.reviewed_by, 'Coordinator'))
    );
  END IF;

  SELECT id, name, cost, default_points, COALESCE(default_coin_refund, 0) AS default_coin_refund
  INTO v_game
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

    -- Idempotent XP award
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

    -- Atomic & Idempotent Win Coin Refund (only when game's configured refund > 0)
    v_refund_amount := GREATEST(0, COALESCE(v_game.default_coin_refund, 0));
    IF v_refund_amount > 0 THEN
      v_refund_idem := 'win-refund:' || v_entry.id;

      SELECT * INTO v_participant
      FROM public.participants
      WHERE id = v_entry.participant_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Participant account not found for refund credit.');
      END IF;

      SELECT * INTO v_existing_refund_tx
      FROM public.coin_transactions
      WHERE idempotency_key = v_refund_idem
      LIMIT 1;

      IF FOUND THEN
        v_refund_tx_id := v_existing_refund_tx.id;
        v_new_balance := COALESCE(v_participant.coins, 0);
        v_refund_credited := false;
      ELSE
        v_refund_tx_id := 'ctx-refund-' || v_entry.id;
        v_new_balance := COALESCE(v_participant.coins, 0) + v_refund_amount;
        v_refund_credited := true;

        UPDATE public.participants
        SET coins = v_new_balance
        WHERE id = v_entry.participant_id;

        INSERT INTO public.coin_transactions (
          id, idempotency_key, participant_id, participant_name, game_id, game_name,
          amount_delta, new_balance, type, reason, admin, "timestamp"
        )
        VALUES (
          v_refund_tx_id,
          v_refund_idem,
          v_entry.participant_id,
          v_participant.name,
          v_entry.game_id,
          COALESCE(v_game.name, v_entry.game_name),
          v_refund_amount,
          v_new_balance,
          'win_refund',
          format('Win Coin Refund • %s (Attempt #%s)', COALESCE(v_game.name, v_entry.game_name), COALESCE(v_entry.attempt_number, 1)),
          v_operator,
          v_now
        );
      END IF;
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
        coin_refund_amount = v_refund_amount,
        coin_refund_tx_id = v_refund_tx_id,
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
        'coin_refund_amount', v_refund_amount,
        'coin_refund_tx_id', v_refund_tx_id,
        'approved_wins', v_new_wins,
        'next_cost', v_next_cost
      ),
      v_now
    );

    RETURN jsonb_build_object(
      'success', true,
      'idempotent', false,
      'newCoinBalance', v_new_balance,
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
        'coinRefundAmount', v_refund_amount,
        'coinRefundTxId', v_refund_tx_id,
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
      ),
      'coinTransaction', CASE
        WHEN v_refund_amount > 0 AND v_refund_tx_id IS NOT NULL AND v_refund_credited THEN jsonb_build_object(
          'id', v_refund_tx_id,
          'idempotencyKey', v_refund_idem,
          'participantId', v_entry.participant_id,
          'participantName', COALESCE(v_participant.name, v_entry.participant_name),
          'gameId', v_entry.game_id,
          'gameName', COALESCE(v_game.name, v_entry.game_name),
          'amountDelta', v_refund_amount,
          'newBalance', v_new_balance,
          'type', 'win_refund',
          'reason', format('Win Coin Refund • %s (Attempt #%s)', COALESCE(v_game.name, v_entry.game_name), COALESCE(v_entry.attempt_number, 1)),
          'admin', v_operator,
          'timestamp', v_now
        )
        ELSE NULL
      END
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
        coin_refund_amount = 0,
        coin_refund_tx_id = NULL,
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
        'coinRefundAmount', 0,
        'coinRefundTxId', NULL,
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
    -- rejected / needs_review (zero refund)
    v_new_wins := COALESCE(v_stats.approved_wins, 0);
    v_next_cost := public._compute_escalated_cost(COALESCE(v_game.cost, 0), v_new_wins);

    UPDATE public.game_entries
    SET status = 'needs_review',
        outcome = 'rejected',
        reviewed_at = v_now,
        reviewed_by = v_operator,
        coin_refund_amount = 0,
        coin_refund_tx_id = NULL,
        review_note = v_clean_note
    WHERE id = v_entry.id;

    INSERT INTO public.security_audit_log (id, action, actor, target_id, details, created_at)
    VALUES (
      'aud-' || replace(gen_random_uuid()::text, '-', ''),
      'GAME_ATTEMPT_NEEDS_REVIEW',
      v_operator,
      v_entry.id,
      jsonb_build_object('participant_id', v_entry.participant_id, 'game_id', v_entry.game_id),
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
        'markedBy', v_entry.marked_by,
        'reviewedAt', v_now,
        'reviewedBy', v_operator,
        'rewardTxId', NULL,
        'coinRefundAmount', 0,
        'coinRefundTxId', NULL,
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

-- 4. Restrictive Execute Grants
REVOKE ALL ON FUNCTION public.save_game_atomic(TEXT, TEXT, INT, INT, BOOLEAN, TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_game_atomic(TEXT, TEXT, INT, INT, BOOLEAN, TEXT, INT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.review_game_attempt_atomic(TEXT, TEXT, TEXT, INT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_game_attempt_atomic(TEXT, TEXT, TEXT, INT, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
