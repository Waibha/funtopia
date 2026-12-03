import { supabase, isSupabaseConfigured } from '../supabaseClient.js';
import { calculateLeaderboard } from '../../utilities/leaderboardEngine.js';

const ACK_STORAGE_KEY = 'arena_x_ack_awards_v1';
const LEGACY_ACK_STORAGE_KEY = 'madagascar_ack_awards_v1';
const CHANNEL_NAME = 'arena_x_score_awards';
const REFILL_CHANNEL_NAME = 'arena_x_coin_refills';

function readAckStore() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(ACK_STORAGE_KEY) || localStorage.getItem(LEGACY_ACK_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeAckStore(store) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(ACK_STORAGE_KEY, JSON.stringify(store));
  } catch {}
}

export function getAcknowledgedAwardIds(participantId) {
  if (!participantId) return [];
  const store = readAckStore();
  return Array.isArray(store[participantId]) ? store[participantId] : [];
}

export async function fetchRemoteAcknowledgedAwardIds(participantId) {
  const localIds = getAcknowledgedAwardIds(participantId);
  if (!participantId || !isSupabaseConfigured() || !supabase) return localIds;

  try {
    const queryPromise = supabase
      .from('system_settings')
      .select('value')
      .eq('key', `ack_awards_${participantId}`)
      .maybeSingle();

    const timeoutPromise = new Promise((resolve) =>
      setTimeout(() => resolve({ data: null, timedOut: true }), 850)
    );

    const { data, timedOut } = await Promise.race([queryPromise, timeoutPromise]);
    if (timedOut) return localIds;

    const remoteIds = Array.isArray(data?.value?.ids) ? data.value.ids : [];
    const merged = Array.from(new Set([...localIds, ...remoteIds]));
    const store = readAckStore();
    store[participantId] = merged.slice(-200);
    writeAckStore(store);
    return store[participantId];
  } catch {
    return localIds;
  }
}

export async function markAwardsAcknowledged(participantId, txIds = []) {
  if (!participantId || !txIds.length) return;
  const store = readAckStore();
  const prev = Array.isArray(store[participantId]) ? store[participantId] : [];
  const next = Array.from(new Set([...prev, ...txIds])).slice(-200);
  store[participantId] = next;
  writeAckStore(store);

  if (isSupabaseConfigured() && supabase) {
    try {
      await supabase.from('system_settings').upsert(
        {
          key: `ack_awards_${participantId}`,
          value: { ids: next },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
      );
    } catch {}
  }
}

/**
 * Finds unseen positive score awards for a participant.
 */
export function findUnseenScoreAwards({ participantId, transactions = [], acknowledgedIds = [] }) {
  if (!participantId) return [];
  const ackSet = new Set(acknowledgedIds);
  return (transactions || []).filter(
    (tx) =>
      tx &&
      tx.participantId === participantId &&
      Number(tx.pointsDelta || 0) > 0 &&
      !ackSet.has(tx.id)
  );
}

/**
 * Computes exact before/after scores and ranks using the authoritative leaderboard engine.
 */
export function buildHighStrikerEvent({
  participantId,
  unseenTxs = [],
  allTransactions = [],
  participants = [],
  games = [],
}) {
  if (!participantId || !unseenTxs.length) return null;

  const unseenIdSet = new Set(unseenTxs.map((t) => t.id));
  const txsBefore = (allTransactions || []).filter((t) => !unseenIdSet.has(t.id));

  const boardBefore = calculateLeaderboard(participants, txsBefore, null, games);
  const boardAfter = calculateLeaderboard(participants, allTransactions, null, games);

  const beforeEntry = boardBefore.find((p) => p.id === participantId);
  const afterEntry = boardAfter.find((p) => p.id === participantId);

  const participant = participants.find((p) => p.id === participantId);
  const latestTx = unseenTxs[unseenTxs.length - 1];
  const game = games.find((g) => g.id === latestTx?.gameId);

  const pointsEarned = unseenTxs.reduce((sum, tx) => sum + Number(tx.pointsDelta || 0), 0);
  const oldScore = beforeEntry ? beforeEntry.totalPoints : 0;
  const newScore = afterEntry ? afterEntry.totalPoints : oldScore + pointsEarned;

  return {
    txIds: unseenTxs.map((t) => t.id),
    participantId,
    participantName: participant?.name || afterEntry?.name || 'Contender',
    participantAvatar: participant?.avatar || afterEntry?.avatar || 'steve',
    gameName: unseenTxs.length > 1 ? `${unseenTxs.length} Game Awards` : game?.name || 'Championship Event',
    pointsEarned,
    oldScore,
    newScore,
    oldRank: beforeEntry?.rank || null,
    newRank: afterEntry?.rank || null,
    note: latestTx?.note || '',
  };
}

/**
 * Emits a confirmed score transaction to listening participant tabs/devices.
 */
export function broadcastConfirmedScoreAward(tx) {
  if (!tx || Number(tx.pointsDelta || 0) <= 0) return;

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const bc = new BroadcastChannel(CHANNEL_NAME);
      bc.postMessage({ type: 'SCORE_AWARDED', tx });
      bc.close();
    } catch {}
  }

  if (isSupabaseConfigured() && supabase) {
    try {
      const ch = supabase.channel(CHANNEL_NAME);
      ch.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          ch.send({
            type: 'broadcast',
            event: 'SCORE_AWARDED',
            payload: { tx },
          });
          setTimeout(() => {
            try {
              supabase.removeChannel(ch);
            } catch {}
          }, 800);
        }
      });
    } catch {}
  }
}

/**
 * Subscribes to verified score transactions across Supabase Realtime + same-browser tabs.
 */
export function subscribeToScoreAwards(onTransaction) {
  const seenLocal = new Set();

  const handleIncoming = (rawTx) => {
    if (!rawTx || !rawTx.id) return;
    if (seenLocal.has(rawTx.id)) return;
    seenLocal.add(rawTx.id);
    onTransaction(rawTx);
  };

  let bc = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.onmessage = (event) => {
        if (event.data?.type === 'SCORE_AWARDED' && event.data?.tx) {
          handleIncoming(event.data.tx);
        }
      };
    } catch {}
  }

  let sbChannel = null;
  if (isSupabaseConfigured() && supabase) {
    try {
      sbChannel = supabase
        .channel(`${CHANNEL_NAME}_listener_${Math.random().toString(36).slice(2, 7)}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'score_transactions' },
          (payload) => {
            const row = payload?.new;
            if (!row) return;
            handleIncoming({
              id: row.id,
              eventId: row.event_id || null,
              participantId: row.participant_id,
              gameId: row.game_id,
              pointsDelta: Number(row.points_delta || 0),
              note: row.note || '',
              admin: row.admin || 'Admin Operator',
              metadata: row.metadata || {},
              timestamp: row.timestamp,
            });
          }
        )
        .on('broadcast', { event: 'SCORE_AWARDED' }, (payload) => {
          if (payload?.payload?.tx) {
            handleIncoming(payload.payload.tx);
          }
        })
        .subscribe();
    } catch {}
  }

  return () => {
    if (bc) {
      try {
        bc.close();
      } catch {}
    }
    if (sbChannel && supabase) {
      try {
        supabase.removeChannel(sbChannel);
      } catch {}
    }
  };
}

/**
 * Broadcasts an authorised, committed positive coin refill (`admin_grant`).
 * Strictly visual notification trigger; never grants coins itself.
 */
export function broadcastConfirmedCoinRefill(coinTx) {
  if (!coinTx || Number(coinTx.amountDelta || 0) <= 0 || coinTx.type !== 'admin_grant') return;

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const bc = new BroadcastChannel(REFILL_CHANNEL_NAME);
      bc.postMessage({ type: 'COIN_REFILLED', tx: coinTx });
      bc.close();
    } catch {}
  }
}

/**
 * Subscribes to committed positive coin refills across browser tabs + Supabase Realtime.
 */
export function subscribeToCoinRefills(onRefill) {
  const seen = new Set();
  const deliver = (tx) => {
    if (!tx || !tx.id || seen.has(tx.id)) return;
    if (Number(tx.amountDelta || 0) <= 0 || tx.type !== 'admin_grant') return;
    seen.add(tx.id);
    onRefill(tx);
  };

  let bc = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(REFILL_CHANNEL_NAME);
      bc.onmessage = (e) => {
        if (e.data?.type === 'COIN_REFILLED' && e.data?.tx) deliver(e.data.tx);
      };
    } catch {}
  }

  let sbCh = null;
  if (isSupabaseConfigured() && supabase) {
    try {
      sbCh = supabase
        .channel(`${REFILL_CHANNEL_NAME}_${Math.random().toString(36).slice(2, 7)}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'coin_transactions' },
          (payload) => {
            const row = payload?.new;
            if (!row) return;
            deliver({
              id: row.id,
              participantId: row.participant_id,
              participantName: row.participant_name,
              amountDelta: Number(row.amount_delta || 0),
              newBalance: Number(row.new_balance || 0),
              type: row.type,
              reason: row.reason || '',
              admin: row.admin || 'Coordinator',
              timestamp: row.timestamp,
            });
          }
        )
        .subscribe();
    } catch {}
  }

  return () => {
    if (bc) {
      try {
        bc.close();
      } catch {}
    }
    if (sbCh && supabase) {
      try {
        supabase.removeChannel(sbCh);
      } catch {}
    }
  };
}
