-- ====================================================================
-- FUNTOPIA DATABASE SCHEMA & ROW LEVEL SECURITY (RLS) POLICIES
-- Supports: USN-based Participant Authentication, Games Catalog with
-- Default Points, Performance Score Ledger, and Virtual Coin Economy.
-- ====================================================================

-- 1. Participants Table (USN-based Unique Identity with Hashed PIN)
CREATE TABLE IF NOT EXISTS public.participants (
  id TEXT PRIMARY KEY,
  usn TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  first_name TEXT,
  last_name TEXT,
  pin_hash TEXT NOT NULL,
  avatar TEXT DEFAULT '👾',
  coins INT NOT NULL DEFAULT 0 CHECK (coins >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Case-insensitive index for fast USN search and duplicate prevention
CREATE UNIQUE INDEX IF NOT EXISTS participants_usn_upper_idx 
  ON public.participants (UPPER(usn));

-- 2. Games Catalog Table (with Default Points Earned & Entry Cost)
CREATE TABLE IF NOT EXISTS public.games (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cost INT NOT NULL DEFAULT 50,
  default_points INT DEFAULT 10,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 3. Competition Score Transactions (Performance points for Leaderboard)
CREATE TABLE IF NOT EXISTS public.score_transactions (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT,
  event_id TEXT,
  participant_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  points_delta INT NOT NULL,
  note TEXT,
  admin TEXT NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS score_tx_participant_idx 
  ON public.score_transactions (participant_id);
CREATE INDEX IF NOT EXISTS score_tx_game_idx 
  ON public.score_transactions (game_id);
CREATE UNIQUE INDEX IF NOT EXISTS score_tx_idempotency_idx
  ON public.score_transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 4. Virtual Coin Transactions (Audit trail for entry fees & allocations)
CREATE TABLE IF NOT EXISTS public.coin_transactions (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT,
  participant_id TEXT NOT NULL,
  participant_name TEXT,
  game_id TEXT,
  game_name TEXT,
  amount_delta INT NOT NULL,
  new_balance INT NOT NULL,
  type TEXT NOT NULL,
  reason TEXT,
  admin TEXT,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS coin_tx_participant_idx 
  ON public.coin_transactions (participant_id);
CREATE UNIQUE INDEX IF NOT EXISTS coin_tx_idempotency_idx
  ON public.coin_transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 5. System Settings (Admin Configurable: Starting Coins, etc.)
CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Enable Row Level Security (RLS) on all tables
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- Hardened Read-Only Public Policies (All mutations require server-validated SECURITY DEFINER RPCs; see 20261202_arena_x_security_hardening.sql)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'participants' AND policyname = 'Read participants public fields') THEN
    CREATE POLICY "Read participants public fields" ON public.participants FOR SELECT USING (true);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'games' AND policyname = 'Read games public') THEN
    CREATE POLICY "Read games public" ON public.games FOR SELECT USING (true);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'score_transactions' AND policyname = 'Read score_transactions public') THEN
    CREATE POLICY "Read score_transactions public" ON public.score_transactions FOR SELECT USING (true);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'coin_transactions' AND policyname = 'Read coin_transactions public') THEN
    CREATE POLICY "Read coin_transactions public" ON public.coin_transactions FOR SELECT USING (true);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'system_settings' AND policyname = 'Read system_settings public') THEN
    CREATE POLICY "Read system_settings public" ON public.system_settings FOR SELECT USING (key = 'startingCoins');
  END IF;
END $$;

-- 6. Registration Codes & Game Entries (see 20261202_registration_codes_and_game_history.sql for SECURITY DEFINER RPCs)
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

ALTER TABLE public.registration_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_entries ENABLE ROW LEVEL SECURITY;
