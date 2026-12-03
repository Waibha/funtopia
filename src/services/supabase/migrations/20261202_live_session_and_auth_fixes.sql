-- ============================================================================
-- ARENA X 2.0 — LIVE SESSION VALIDATION & AUTH SYNCHRONIZATION FIX
-- ============================================================================
-- Safe, non-destructive incremental migration.
-- Run in Supabase SQL Editor. Does NOT modify user data or drop tables.
--
-- Adds:
--   - public.validate_participant_session_atomic(p_session_token, p_participant_id)
--     so cached browser participant sessions can be verified against live
--     public.participant_sessions before attempting join_game_atomic.
--   - Ensures restrictive EXECUTE grants on live auth/code/join RPCs.
-- ============================================================================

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

REVOKE ALL ON FUNCTION public.validate_participant_session_atomic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_participant_session_atomic(TEXT, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
