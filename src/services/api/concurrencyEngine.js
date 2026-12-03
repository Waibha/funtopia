/**
 * ARENA X 2.0 — Atomic Concurrency & Idempotency Transaction Coordinator
 *
 * Provides per-participant asynchronous mutex serialization, idempotency-key
 * deduplication, coordinator identity enforcement, and negative-balance protection
 * mirroring the PostgreSQL FOR UPDATE RPC functions for local/hybrid deployments
 * and deterministic concurrency verification tests.
 */

const participantLocks = new Map();

/**
 * Acquires a FIFO mutex chain per participantId (or global resource key).
 */
export function withParticipantLock(participantId, fn) {
  const lockKey = String(participantId || '__global__');
  const prev = participantLocks.get(lockKey) || Promise.resolve();
  let releaseNext;
  const current = new Promise((resolve) => {
    releaseNext = resolve;
  });
  participantLocks.set(lockKey, prev.then(() => current));

  return prev.then(async () => {
    try {
      return await fn();
    } finally {
      releaseNext();
      if (participantLocks.get(lockKey) === current) {
        participantLocks.delete(lockKey);
      }
    }
  });
}

export function generateIdempotencyKey(prefix = 'op') {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}

/**
 * Creates a standalone atomic coordinator store (useful both for runtime
 * offline synchronization and for 8-coordinator simultaneous stress tests).
 */
export function createAtomicCoordinatorStore(initialState = {}) {
  const state = {
    participants: (initialState.participants || []).map((p) => ({ ...p, coins: Number(p.coins || 0) })),
    games: (initialState.games || []).map((g) => ({ ...g })),
    transactions: (initialState.transactions || []).map((t) => ({ ...t })),
    coinTransactions: (initialState.coinTransactions || []).map((t) => ({ ...t })),
  };

  // Simulate realistic async storage roundtrip when requested in concurrency stress tests
  const maybeJitter = async (delayMs = 0) => {
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  };

  return {
    getSnapshot() {
      return {
        participants: state.participants.map((p) => ({ ...p })),
        games: state.games.map((g) => ({ ...g })),
        transactions: state.transactions.map((t) => ({ ...t })),
        coinTransactions: state.coinTransactions.map((t) => ({ ...t })),
      };
    },

    async awardScore({
      txId,
      idempotencyKey,
      participantId,
      gameId,
      pointsDelta,
      note = '',
      admin,
      simulatedDelayMs = 0,
    }) {
      const cleanAdmin = String(admin || '').trim();
      if (!cleanAdmin) {
        return { success: false, error: 'Authorized coordinator identity is required.' };
      }
      const delta = Number(pointsDelta);
      if (!Number.isInteger(delta) || delta < 1 || delta > 10000) {
        return {
          success: false,
          error: 'Invalid XP award: must be a positive integer between 1 and 10000.',
        };
      }
      const key = String(idempotencyKey || txId || generateIdempotencyKey('score'));
      const finalTxId = String(txId || key);

      return withParticipantLock(`store:${participantId}`, async () => {
        const existing = state.transactions.find(
          (t) => (t.idempotencyKey && t.idempotencyKey === key) || t.id === finalTxId
        );
        if (existing) {
          const totalScore = state.transactions
            .filter((t) => t.participantId === existing.participantId)
            .reduce((sum, t) => sum + Number(t.pointsDelta || 0), 0);
          return {
            success: true,
            idempotent: true,
            transaction: { ...existing },
            newTotalScore: totalScore,
          };
        }

        const participant = state.participants.find((p) => p.id === participantId);
        if (!participant) {
          return { success: false, error: 'Participant record not found.' };
        }
        const game = state.games.find((g) => g.id === gameId);
        if (!game) {
          return { success: false, error: 'Target game record not found.' };
        }

        await maybeJitter(simulatedDelayMs);

        const tx = {
          id: finalTxId,
          idempotencyKey: key,
          participantId,
          gameId,
          pointsDelta: Math.round(delta),
          note: String(note || ''),
          admin: cleanAdmin,
          timestamp: new Date().toISOString(),
        };

        state.transactions.push(tx);
        const totalScore = state.transactions
          .filter((t) => t.participantId === participantId)
          .reduce((sum, t) => sum + Number(t.pointsDelta || 0), 0);

        return {
          success: true,
          idempotent: false,
          transaction: { ...tx },
          newTotalScore: totalScore,
        };
      });
    },

    async adjustCoins({
      txId,
      idempotencyKey,
      participantId,
      amountDelta,
      type,
      reason = '',
      admin,
      gameId = null,
      gameName = null,
      simulatedDelayMs = 0,
    }) {
      const cleanAdmin = String(admin || '').trim();
      if (!cleanAdmin) {
        return { success: false, error: 'Coordinator attribution is required.' };
      }
      const delta = Number(amountDelta);
      if (!Number.isFinite(delta) || delta === 0) {
        return { success: false, error: 'Coin delta must be non-zero.' };
      }
      const key = String(idempotencyKey || txId || generateIdempotencyKey('coin'));
      const finalTxId = String(txId || key);

      return withParticipantLock(`store:${participantId}`, async () => {
        const existing = state.coinTransactions.find(
          (t) => (t.idempotencyKey && t.idempotencyKey === key) || t.id === finalTxId
        );
        if (existing) {
          return {
            success: true,
            idempotent: true,
            newBalance: Number(existing.newBalance),
            transaction: { ...existing },
          };
        }

        const idx = state.participants.findIndex((p) => p.id === participantId);
        if (idx === -1) {
          return { success: false, error: 'Participant record not found.' };
        }

        const currentCoins = Number(state.participants[idx].coins || 0);
        await maybeJitter(simulatedDelayMs);

        const newBalance = currentCoins + Math.round(delta);
        if (newBalance < 0) {
          return {
            success: false,
            error: `Insufficient coins. Available: ${currentCoins}, Requested deduction: ${Math.abs(delta)}.`,
          };
        }

        state.participants[idx] = { ...state.participants[idx], coins: newBalance };

        const coinTx = {
          id: finalTxId,
          idempotencyKey: key,
          participantId,
          participantName: state.participants[idx].name,
          gameId,
          gameName,
          amountDelta: Math.round(delta),
          newBalance,
          type: type || (delta > 0 ? 'admin_grant' : 'admin_deduction'),
          reason: String(reason || ''),
          admin: cleanAdmin,
          timestamp: new Date().toISOString(),
        };
        state.coinTransactions.unshift(coinTx);

        return {
          success: true,
          idempotent: false,
          newBalance,
          transaction: { ...coinTx },
        };
      });
    },

    async joinGame({ txId, idempotencyKey, participantId, gameId, simulatedDelayMs = 0 }) {
      const game = state.games.find((g) => g.id === gameId);
      if (!game) return { success: false, error: 'Game not found.' };
      if (!game.isActive) return { success: false, error: 'Game is currently offline.' };

      const cost = Math.max(0, Number(game.cost !== undefined ? game.cost : game.entryFeeCoins || 0));
      if (cost === 0) {
        const p = state.participants.find((u) => u.id === participantId);
        if (!p) return { success: false, error: 'Participant profile not found.' };
        return { success: true, idempotent: false, newBalance: p.coins, gameName: game.name, cost: 0 };
      }

      const res = await this.adjustCoins({
        txId,
        idempotencyKey,
        participantId,
        amountDelta: -cost,
        type: 'game_entry',
        reason: `Entered ${game.name}`,
        admin: 'Participant Action',
        gameId: game.id,
        gameName: game.name,
        simulatedDelayMs,
      });

      return { ...res, gameName: game.name, cost };
    },
  };
}
