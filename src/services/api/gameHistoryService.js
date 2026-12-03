import { withParticipantLock } from './concurrencyEngine.js';

export const GAME_ENTRY_STATUS = {
  AWAITING_PLAY: 'awaiting_play',
  PLAYED: 'played',
  APPROVED_WON: 'approved_won',
  APPROVED_LOST: 'approved_lost',
  NEEDS_REVIEW: 'needs_review',
  CANCELLED: 'cancelled',
};

export const GAME_ENTRY_OUTCOME = {
  PENDING: 'pending',
  WON: 'won',
  LOST: 'lost',
  REJECTED: 'rejected',
};

/**
 * Authoritative escalating entry price formula:
 * NEXT COST = ORIGINAL GAME COST * 2^(NUMBER OF APPROVED WINS)
 */
export function calculateEscalatedCost(baseCost, approvedWins = 0) {
  const cleanBase = Math.max(0, Math.floor(Number(baseCost || 0)));
  const cleanWins = Math.min(20, Math.max(0, Math.floor(Number(approvedWins || 0))));
  return cleanBase * (2 ** cleanWins);
}

/**
 * Computes authoritative per-(participantId, gameId) stats combining stored stats rows
 * and gameEntries without allowing unapproved attempts to raise entry price.
 */
export function getParticipantGameSummary({
  participantId,
  game,
  gameEntries = [],
  participantGameStats = [],
}) {
  const baseCost = Math.max(0, Math.floor(Number(game?.cost || 0)));
  if (!participantId || !game?.id) {
    return {
      approvedWins: 0,
      totalAttempts: 0,
      lostCount: 0,
      pendingCount: 0,
      needsReviewCount: 0,
      baseCost,
      currentEntryCost: baseCost,
      lastAttempt: null,
    };
  }

  const statRow = (participantGameStats || []).find(
    (s) => s.participantId === participantId && s.gameId === game.id
  );

  const entriesForPair = (gameEntries || []).filter(
    (e) =>
      e.participantId === participantId &&
      e.gameId === game.id &&
      e.status !== GAME_ENTRY_STATUS.CANCELLED
  );

  let wonEntries = 0;
  let lostCount = 0;
  let pendingCount = 0;
  let needsReviewCount = 0;
  let maxAttemptNum = 0;
  let latestEntry = null;
  let latestTime = -1;

  for (const e of entriesForPair) {
    if (e.outcome === GAME_ENTRY_OUTCOME.WON || e.status === GAME_ENTRY_STATUS.APPROVED_WON) {
      wonEntries += 1;
    } else if (e.outcome === GAME_ENTRY_OUTCOME.LOST || e.status === GAME_ENTRY_STATUS.APPROVED_LOST) {
      lostCount += 1;
    } else if (e.outcome === GAME_ENTRY_OUTCOME.REJECTED || e.status === GAME_ENTRY_STATUS.NEEDS_REVIEW) {
      needsReviewCount += 1;
    } else {
      pendingCount += 1;
    }

    const attNum = Number(e.attemptNumber || 0);
    if (attNum > maxAttemptNum) maxAttemptNum = attNum;

    const ts = Date.parse(e.registeredAt || 0) || 0;
    if (ts >= latestTime) {
      latestTime = ts;
      latestEntry = e;
    }
  }

  const approvedWins = Math.max(Number(statRow?.approvedWins || 0), wonEntries);
  const totalAttempts = Math.max(Number(statRow?.totalAttempts || 0), entriesForPair.length, maxAttemptNum);

  return {
    approvedWins,
    totalAttempts,
    lostCount,
    pendingCount,
    needsReviewCount,
    baseCost,
    currentEntryCost: calculateEscalatedCost(baseCost, approvedWins),
    lastAttempt: latestEntry,
  };
}

/**
 * Builds a unique immutable game attempt record whenever a participant enters a game.
 */
export function createGameEntryRecord({
  entryId = null,
  idempotencyKey = null,
  participantId,
  participantName,
  gameId,
  gameName,
  coinTxId = null,
  attemptNumber = 1,
  entryCost = 0,
  registeredAt = null,
}) {
  const now = registeredAt || new Date().toISOString();
  return {
    id: entryId || `ge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    idempotencyKey: idempotencyKey || null,
    participantId,
    participantName: participantName || 'Unknown Player',
    gameId,
    gameName: gameName || 'Arena Challenge',
    coinTxId: coinTxId || null,
    attemptNumber: Math.max(1, Number(attemptNumber || 1)),
    entryCost: Math.max(0, Number(entryCost || 0)),
    status: GAME_ENTRY_STATUS.AWAITING_PLAY,
    outcome: GAME_ENTRY_OUTCOME.PENDING,
    registeredAt: now,
    playedAt: null,
    markedBy: null,
    reviewedAt: null,
    reviewedBy: null,
    rewardTxId: null,
    coinRefundAmount: 0,
    coinRefundTxId: null,
    reviewNote: '',
  };
}

/**
 * Coordinator atomic outcome review in local/offline mode under mutex lock.
 * Enforces single finalization, escalates price on win, awards game points once,
 * credits configured win coin refund atomically (once per winning entry),
 * and prevents outcome reversal or duplicate reward transactions.
 */
export async function reviewGameAttemptLocal({
  entryId,
  outcome,
  note = '',
  pointsOverride = null,
  operatorIdentity = 'Coordinator',
  gameEntries = [],
  games = [],
  participantGameStats = [],
  participants = [],
  coinTransactions = [],
}) {
  const cleanOutcome = String(outcome || '').trim().toLowerCase();
  if (!['won', 'lost', 'rejected'].includes(cleanOutcome)) {
    return { success: false, error: 'Invalid outcome. Choose won, lost, or rejected.' };
  }

  return withParticipantLock(`game_entry_review:${entryId}`, async () => {
    const target = (gameEntries || []).find((entry) => entry.id === entryId);
    if (!target) {
      return { success: false, error: 'Game attempt record not found.' };
    }
    if (target.status === GAME_ENTRY_STATUS.CANCELLED) {
      return { success: false, error: 'Cancelled game attempts cannot be reviewed.' };
    }

    const currentOutcome = target.outcome || GAME_ENTRY_OUTCOME.PENDING;
    if (currentOutcome === GAME_ENTRY_OUTCOME.WON || currentOutcome === GAME_ENTRY_OUTCOME.LOST) {
      if (currentOutcome === cleanOutcome) {
        return { success: true, idempotent: true, entry: target };
      }
      return {
        success: false,
        error: `Attempt already finalized as ${currentOutcome.toUpperCase()} by ${target.reviewedBy || 'Coordinator'} and cannot be modified.`,
      };
    }

    const game = (games || []).find((g) => g.id === target.gameId);
    const now = new Date().toISOString();
    const cleanNote = String(note || '').trim();
    const existingStats = (participantGameStats || []).find(
      (s) => s.participantId === target.participantId && s.gameId === target.gameId
    );
    const prevSummary = getParticipantGameSummary({
      participantId: target.participantId,
      game: game || { id: target.gameId, cost: target.entryCost || 0 },
      gameEntries,
      participantGameStats,
    });

    if (cleanOutcome === GAME_ENTRY_OUTCOME.WON) {
      const pointsAwarded = Math.max(
        1,
        Math.min(10000, Number(pointsOverride || game?.defaultPoints || 10))
      );
      const rewardTxId = `tx-win-${target.id}`;
      const rewardIdem = `win-reward:${target.id}`;
      const nextWins = prevSummary.approvedWins + 1;
      const baseCost = Math.max(0, Number(game?.cost ?? target.entryCost ?? 0));
      const nextCost = calculateEscalatedCost(baseCost, nextWins);

      // Atomic Win Coin Refund (only if configured defaultCoinRefund > 0 and not already issued)
      const refundAmount = Math.max(0, Math.floor(Number(game?.defaultCoinRefund || 0)));
      const refundIdem = `win-refund:${target.id}`;
      let refundTxId = target.coinRefundTxId || null;
      let refundCoinTx = null;
      let newCoinBalance = null;

      if (refundAmount > 0) {
        const participant = (participants || []).find((p) => p.id === target.participantId);
        const existingRefund = (coinTransactions || []).find(
          (t) => t.idempotencyKey === refundIdem || t.id === `ctx-refund-${target.id}`
        );
        if (existingRefund) {
          refundTxId = existingRefund.id;
          newCoinBalance = participant ? Number(participant.coins || 0) : existingRefund.newBalance;
        } else {
          refundTxId = `ctx-refund-${target.id}`;
          const prevCoins = Math.max(0, Number(participant?.coins || 0));
          newCoinBalance = prevCoins + refundAmount;
          refundCoinTx = {
            id: refundTxId,
            idempotencyKey: refundIdem,
            participantId: target.participantId,
            participantName: participant?.name || target.participantName || 'Player',
            gameId: target.gameId,
            gameName: game?.name || target.gameName || 'Arena Challenge',
            amountDelta: refundAmount,
            newBalance: newCoinBalance,
            type: 'win_refund',
            reason: `Win Coin Refund • ${game?.name || target.gameName} (Attempt #${target.attemptNumber || 1})`,
            admin: operatorIdentity || 'Coordinator',
            timestamp: now,
          };
        }
      }

      const updatedEntry = {
        ...target,
        status: GAME_ENTRY_STATUS.APPROVED_WON,
        outcome: GAME_ENTRY_OUTCOME.WON,
        playedAt: target.playedAt || now,
        markedBy: target.markedBy || operatorIdentity || 'Coordinator',
        reviewedAt: now,
        reviewedBy: operatorIdentity || 'Coordinator',
        rewardTxId,
        coinRefundAmount: refundAmount,
        coinRefundTxId: refundTxId,
        reviewNote: cleanNote,
      };

      const scoreTx = {
        id: rewardTxId,
        idempotencyKey: rewardIdem,
        participantId: target.participantId,
        gameId: target.gameId,
        pointsDelta: pointsAwarded,
        note:
          cleanNote ||
          `Approved Win • ${game?.name || target.gameName} (Attempt #${target.attemptNumber || 1})`,
        timestamp: now,
        admin: operatorIdentity || 'Coordinator',
        metadata: {
          entryId: target.id,
          attemptNumber: target.attemptNumber || 1,
          outcome: 'won',
          coinRefundAmount: refundAmount,
        },
      };

      const updatedStats = {
        participantId: target.participantId,
        gameId: target.gameId,
        approvedWins: nextWins,
        totalAttempts: Math.max(prevSummary.totalAttempts, Number(existingStats?.totalAttempts || 1)),
        nextCost,
        updatedAt: now,
      };

      return {
        success: true,
        idempotent: false,
        entry: updatedEntry,
        stats: updatedStats,
        transaction: scoreTx,
        coinTransaction: refundCoinTx,
        newCoinBalance,
      };
    }

    if (cleanOutcome === GAME_ENTRY_OUTCOME.LOST) {
      const updatedEntry = {
        ...target,
        status: GAME_ENTRY_STATUS.APPROVED_LOST,
        outcome: GAME_ENTRY_OUTCOME.LOST,
        playedAt: target.playedAt || now,
        markedBy: target.markedBy || operatorIdentity || 'Coordinator',
        reviewedAt: now,
        reviewedBy: operatorIdentity || 'Coordinator',
        rewardTxId: null,
        coinRefundAmount: 0,
        coinRefundTxId: null,
        reviewNote: cleanNote,
      };

      const baseCost = Math.max(0, Number(game?.cost ?? target.entryCost ?? 0));
      const updatedStats = {
        participantId: target.participantId,
        gameId: target.gameId,
        approvedWins: prevSummary.approvedWins,
        totalAttempts: Math.max(prevSummary.totalAttempts, Number(existingStats?.totalAttempts || 1)),
        nextCost: calculateEscalatedCost(baseCost, prevSummary.approvedWins),
        updatedAt: now,
      };

      return {
        success: true,
        idempotent: false,
        entry: updatedEntry,
        stats: updatedStats,
        transaction: null,
        coinTransaction: null,
      };
    }

    // rejected / needs_review
    const updatedEntry = {
      ...target,
      status: GAME_ENTRY_STATUS.NEEDS_REVIEW,
      outcome: GAME_ENTRY_OUTCOME.REJECTED,
      reviewedAt: now,
      reviewedBy: operatorIdentity || 'Coordinator',
      coinRefundAmount: 0,
      coinRefundTxId: null,
      reviewNote: cleanNote,
    };

    return {
      success: true,
      idempotent: false,
      entry: updatedEntry,
      stats: existingStats || null,
      transaction: null,
    };
  });
}

/**
 * Legacy helper kept for backward-compatibility when marking queue status only.
 * Never modifies coins or XP.
 */
export async function markGameEntryPlayedLocal({
  entryId,
  gameEntries = [],
  operatorIdentity = 'Coordinator',
}) {
  return withParticipantLock(`game_entry:${entryId}`, async () => {
    const target = (gameEntries || []).find((entry) => entry.id === entryId);
    if (!target) {
      return { success: false, error: 'Game registration entry not found.' };
    }
    if (
      target.status === GAME_ENTRY_STATUS.PLAYED ||
      target.status === GAME_ENTRY_STATUS.APPROVED_WON ||
      target.status === GAME_ENTRY_STATUS.APPROVED_LOST
    ) {
      return { success: true, idempotent: true, entry: target };
    }
    if (target.status === GAME_ENTRY_STATUS.CANCELLED) {
      return { success: false, error: 'Cancelled game entries cannot be marked as played.' };
    }

    const updated = {
      ...target,
      status: GAME_ENTRY_STATUS.PLAYED,
      playedAt: new Date().toISOString(),
      markedBy: operatorIdentity || 'Coordinator',
    };
    return { success: true, idempotent: false, entry: updated };
  });
}

/**
 * Merges persisted gameEntries with any legacy coinTransactions (type === 'game_entry')
 * that predate the game_entries table so historical records remain visible without mutating state.
 */
export function buildMergedGameHistory(gameEntries = [], coinTransactions = []) {
  const byTxId = new Set();
  const byId = new Set();
  const list = [];

  for (const entry of gameEntries || []) {
    if (!entry?.id || byId.has(entry.id)) continue;
    byId.add(entry.id);
    if (entry.coinTxId) byTxId.add(entry.coinTxId);
    list.push({
      ...entry,
      attemptNumber: Number(entry.attemptNumber || 1),
      entryCost: Number(entry.entryCost || 0),
      outcome: entry.outcome || GAME_ENTRY_OUTCOME.PENDING,
      status: entry.status || GAME_ENTRY_STATUS.AWAITING_PLAY,
    });
  }

  for (const tx of coinTransactions || []) {
    if (tx?.type !== 'game_entry' || !tx?.id) continue;
    if (byTxId.has(tx.id)) continue;
    list.push({
      id: `legacy-${tx.id}`,
      idempotencyKey: tx.idempotencyKey || null,
      participantId: tx.participantId,
      participantName: tx.participantName || 'Unknown Player',
      gameId: tx.gameId,
      gameName: tx.gameName || 'Arena Challenge',
      coinTxId: tx.id,
      attemptNumber: 1,
      entryCost: Math.abs(Number(tx.amountDelta || 0)),
      status: GAME_ENTRY_STATUS.AWAITING_PLAY,
      outcome: GAME_ENTRY_OUTCOME.PENDING,
      registeredAt: tx.timestamp,
      playedAt: null,
      markedBy: null,
      reviewedAt: null,
      reviewedBy: null,
      rewardTxId: null,
      reviewNote: '',
      isLegacyDerived: true,
    });
  }

  return list.sort((a, b) => {
    const tA = Date.parse(a.registeredAt || 0) || 0;
    const tB = Date.parse(b.registeredAt || 0) || 0;
    return tB - tA;
  });
}
