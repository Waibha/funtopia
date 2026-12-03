/**
 * FUNTOPIA PERSISTENCE & SUPABASE DATABASE SERVICE
 * 
 * Manages persistent storage in Supabase for:
 * 1. Participants (USN, Name, Hashed PIN, Avatar, Coin balance)
 * 2. Games catalog (Name, Coin entry cost, Default points earned, Active status)
 * 3. Competition score transactions (Points ledger for Live Leaderboard)
 * 4. Virtual coin transactions (Economy ledger for audit trail)
 * 5. System settings (Admin-controlled starting coins)
 */

import { supabase, isSupabaseConfigured } from '../supabaseClient.js';
import { withParticipantLock, generateIdempotencyKey } from './concurrencyEngine.js';

function isNetworkOrOfflineError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('fetch failed') ||
    msg.includes('enotfound') ||
    msg.includes('etimedout') ||
    msg.includes('econnrefused') ||
    msg.includes('rpc unavailable in offline mode')
  );
}

function isMissingRpcOrColumnError(err) {
  const msg = String(err?.message || err?.details || err || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('function') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

export const dbService = {
  /**
   * Loads all application data from Supabase.
   * Returns null if Supabase is offline or tables have not been created yet.
   */
  async loadFromSupabase() {
    if (!supabase) return null;

    try {
      const [
        { data: participants, error: pErr },
        { data: games, error: gErr },
        { data: scoreTxs, error: sErr },
        { data: coinTxs, error: cErr },
        { data: settingsRows, error: setErr },
      ] = await Promise.all([
        supabase.from('participants').select('id, usn, name, avatar, coins, created_at').order('created_at', { ascending: true }),
        supabase.from('games').select('*').order('created_at', { ascending: true }),
        supabase.from('score_transactions').select('*').order('timestamp', { ascending: false }),
        supabase.from('coin_transactions').select('*').order('timestamp', { ascending: false }),
        supabase.from('system_settings').select('*'),
      ]);

      // If any core table is missing in Supabase, return null to allow graceful fallback
      if (pErr || gErr || sErr || cErr) {
        console.warn('[dbService] Supabase tables not ready or query returned error:', {
          pErr: pErr?.message,
          gErr: gErr?.message,
          sErr: sErr?.message,
          cErr: cErr?.message,
        });
        return null;
      }

      // Map participants (pin_hash never exposed to public client state)
      const mappedParticipants = (participants || []).map((p) => ({
        id: p.id,
        usn: p.usn,
        name: p.name,
        firstName: p.first_name || undefined,
        lastName: p.last_name || undefined,
        avatar: p.avatar || 'steve',
        coins: Number(p.coins || 0),
        registeredAt: p.created_at,
      }));

      // Map games
      const mappedGames = (games || []).map((g) => ({
        id: g.id,
        name: g.name,
        cost: Number(g.cost || 0),
        defaultPoints: g.default_points !== undefined && g.default_points !== null ? Number(g.default_points) : 10,
        defaultCoinRefund:
          g.default_coin_refund !== undefined && g.default_coin_refund !== null
            ? Math.max(0, Number(g.default_coin_refund))
            : 0,
        isActive: Boolean(g.is_active),
      }));

      // Map score transactions
      const mappedScoreTxs = (scoreTxs || []).map((s) => ({
        id: s.id,
        idempotencyKey: s.idempotency_key || null,
        eventId: s.event_id || null,
        participantId: s.participant_id,
        gameId: s.game_id,
        pointsDelta: Number(s.points_delta || 0),
        note: s.note || '',
        admin: s.admin || 'Coordinator',
        metadata: s.metadata || {},
        timestamp: s.timestamp,
      }));

      // Map coin transactions
      const mappedCoinTxs = (coinTxs || []).map((c) => ({
        id: c.id,
        idempotencyKey: c.idempotency_key || null,
        participantId: c.participant_id,
        participantName: c.participant_name,
        gameId: c.game_id,
        gameName: c.game_name,
        amountDelta: Number(c.amount_delta || 0),
        newBalance: Number(c.new_balance || 0),
        type: c.type,
        reason: c.reason,
        admin: c.admin || 'Coordinator',
        timestamp: c.timestamp,
      }));

      // Map system settings
      let startingCoins = 5;
      if (Array.isArray(settingsRows)) {
        const row = settingsRows.find((r) => r.key === 'startingCoins');
        if (row && row.value && typeof row.value.amount === 'number') {
          startingCoins = row.value.amount;
        }
      }

      // Optional new tables (registration_codes, game_entries, participant_game_stats) - graceful if migration pending
      let mappedRegCodes = null;
      let mappedGameEntries = null;
      let mappedGameStats = null;
      try {
        const [
          { data: codeRows, error: codeErr },
          { data: entryRows, error: entryErr },
          { data: statRows, error: statErr },
        ] = await Promise.all([
          supabase
            .from('registration_codes')
            .select(
              'id, code_hint, status, payment_confirmed, payment_reference, issued_by, issued_at, expires_at, redeemed_by_participant_id, redeemed_by_name, redeemed_at, revoked_by, revoked_at'
            )
            .order('issued_at', { ascending: false }),
          supabase.from('game_entries').select('*').order('registered_at', { ascending: false }),
          supabase.from('participant_game_stats').select('*'),
        ]);

        if (!codeErr && Array.isArray(codeRows)) {
          mappedRegCodes = codeRows.map((c) => ({
            id: c.id,
            codeHint: c.code_hint,
            status: c.status,
            paymentConfirmed: Boolean(c.payment_confirmed),
            paymentReference: c.payment_reference || '',
            issuedBy: c.issued_by,
            issuedAt: c.issued_at,
            expiresAt: c.expires_at || null,
            redeemedByParticipantId: c.redeemed_by_participant_id || null,
            redeemedByName: c.redeemed_by_name || null,
            redeemedAt: c.redeemed_at || null,
            revokedBy: c.revoked_by || null,
            revokedAt: c.revoked_at || null,
          }));
        }

        if (!entryErr && Array.isArray(entryRows)) {
          mappedGameEntries = entryRows.map((e) => ({
            id: e.id,
            idempotencyKey: e.idempotency_key || null,
            participantId: e.participant_id,
            participantName: e.participant_name || 'Unknown Player',
            gameId: e.game_id,
            gameName: e.game_name || 'Arena Challenge',
            coinTxId: e.coin_tx_id || null,
            attemptNumber: Number(e.attempt_number || 1),
            entryCost: Number(e.entry_cost || 0),
            status: e.status || 'awaiting_play',
            outcome: e.outcome || 'pending',
            registeredAt: e.registered_at,
            playedAt: e.played_at || null,
            markedBy: e.marked_by || null,
            reviewedAt: e.reviewed_at || null,
            reviewedBy: e.reviewed_by || null,
            rewardTxId: e.reward_tx_id || null,
            coinRefundAmount: Number(e.coin_refund_amount || 0),
            coinRefundTxId: e.coin_refund_tx_id || null,
            reviewNote: e.review_note || '',
          }));
        }

        if (!statErr && Array.isArray(statRows)) {
          mappedGameStats = statRows.map((s) => ({
            participantId: s.participant_id,
            gameId: s.game_id,
            approvedWins: Number(s.approved_wins || 0),
            totalAttempts: Number(s.total_attempts || 0),
            lastAttemptAt: s.last_attempt_at || null,
            updatedAt: s.updated_at || null,
          }));
        }
      } catch {
        // Pre-migration database: fall back silently to local arrays
      }

      return {
        participants: mappedParticipants,
        games: mappedGames,
        transactions: mappedScoreTxs,
        coinTransactions: mappedCoinTxs,
        registrationCodes: mappedRegCodes,
        gameEntries: mappedGameEntries,
        participantGameStats: mappedGameStats,
        settings: {
          startingCoins,
          lastUpdated: new Date().toISOString(),
        },
      };
    } catch (err) {
      console.warn('[dbService] Exception loading data from Supabase:', err.message);
      return null;
    }
  },

  /**
   * Persists or updates a participant in Supabase.
   */
  async saveParticipant(participant) {
    if (!supabase || !participant) return;
    try {
      await supabase.from('participants').upsert(
        {
          id: participant.id,
          usn: (participant.usn || '').trim().toUpperCase(),
          name: participant.name,
          pin_hash: participant.pinHash,
          avatar: participant.avatar || '👾',
          coins: Number(participant.coins || 0),
          created_at: participant.registeredAt || new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
    } catch (e) {
      console.warn('[dbService] saveParticipant error:', e);
    }
  },

  /**
   * Updates only a participant's emblem safely via session-verified RPC.
   */
  async updateParticipantAvatarAtomic({ participantId, sessionToken, avatar }) {
    if (!isSupabaseConfigured() || !supabase) {
      return { success: true, offline: true, avatar };
    }
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('update_participant_avatar_atomic', {
        p_participant_id: participantId,
        p_session_token: sessionToken || null,
        p_avatar: avatar,
      });
      if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
        return rpcRes;
      }
      if (rpcErr && isNetworkOrOfflineError(rpcErr)) {
        return { success: true, offline: true, avatar };
      }
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        await supabase.from('participants').update({ avatar }).eq('id', participantId);
        return { success: true, avatar };
      }
      return { success: false, error: rpcErr?.message || 'Avatar update failed.' };
    } catch (e) {
      if (isNetworkOrOfflineError(e)) return { success: true, offline: true, avatar };
      return { success: false, error: e.message };
    }
  },

  /**
   * Deletes a participant and ALL associated records atomically from Supabase
   * (requires valid coordinator session token).
   */
  async deleteParticipant(participantId, adminToken = null) {
    if (!isSupabaseConfigured() || !supabase || !participantId) return { success: true, offline: true };
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('delete_participant_by_admin_atomic', {
        p_participant_id: participantId,
        p_admin_token: adminToken || null,
      });
      if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
        return { ...rpcRes, handled: true };
      }
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        const { data: legacyRes, error: legacyErr } = await supabase.rpc('delete_participant_atomic', {
          p_participant_id: participantId,
          p_admin_token: adminToken || null,
        });
        if (!legacyErr && legacyRes && typeof legacyRes === 'object') {
          return { ...legacyRes, handled: true };
        }
        return {
          success: false,
          handled: true,
          errorKind: 'migration_missing',
          error:
            'Database migration required: run 20261202_name_login_and_admin_deletions.sql in Supabase SQL Editor for complete participant deletion.',
        };
      }
      if (rpcErr && isNetworkOrOfflineError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'network_error',
          error: 'Database connection error while deleting participant.',
        };
      }
      return {
        success: false,
        handled: true,
        errorKind: 'database_error',
        error: rpcErr?.message || 'Participant deletion failed.',
      };
    } catch (e) {
      return {
        success: false,
        handled: true,
        errorKind: 'network_error',
        error: e?.message || 'Database connection error while deleting participant.',
      };
    }
  },

  /**
   * Permanently deletes a redeemed registration code directly from Admin Portal.
   */
  async deleteRedeemedCodeByAdminAtomic({ codeId, adminToken }) {
    if (!isSupabaseConfigured() || !supabase || !codeId) return { success: true, offline: true, handled: false };
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('delete_redeemed_code_by_admin_atomic', {
        p_code_id: codeId,
        p_admin_token: adminToken || null,
      });
      if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
        return { ...rpcRes, handled: true };
      }
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'migration_missing',
          error:
            'Database migration required: run 20261202_name_login_and_admin_deletions.sql in Supabase SQL Editor.',
        };
      }
      if (rpcErr && isNetworkOrOfflineError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'network_error',
          error: 'Database connection error while deleting redeemed code.',
        };
      }
      return {
        success: false,
        handled: true,
        errorKind: 'database_error',
        error: rpcErr?.message || 'Redeemed code deletion rejected.',
      };
    } catch (e) {
      return {
        success: false,
        handled: true,
        errorKind: 'network_error',
        error: e?.message || 'Network error while deleting redeemed code.',
      };
    }
  },

  /**
   * Persists or updates a game in Supabase (requires valid coordinator session token).
   */
  async saveGame(game, adminToken = null) {
    if (!supabase || !game) return { success: true };
    const cleanRefund = Math.max(0, Math.floor(Number(game.defaultCoinRefund || 0)));
    const cleanPoints = game.defaultPoints !== undefined && game.defaultPoints !== null ? Number(game.defaultPoints) : 10;
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('save_game_atomic', {
        p_id: game.id,
        p_name: game.name,
        p_cost: Number(game.cost || 0),
        p_default_points: cleanPoints,
        p_is_active: Boolean(game.isActive),
        p_admin_token: adminToken,
        p_default_coin_refund: cleanRefund,
      });
      if (!rpcErr && rpcRes) return rpcRes;
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        // Fallback if win-refund migration hasn't been executed yet on Supabase
        const { data: legacyRes, error: legacyErr } = await supabase.rpc('save_game_atomic', {
          p_id: game.id,
          p_name: game.name,
          p_cost: Number(game.cost || 0),
          p_default_points: cleanPoints,
          p_is_active: Boolean(game.isActive),
          p_admin_token: adminToken,
        });
        if (!legacyErr && legacyRes) return legacyRes;

        await supabase.from('games').upsert(
          {
            id: game.id,
            name: game.name,
            cost: Number(game.cost || 0),
            default_points: cleanPoints,
            is_active: Boolean(game.isActive),
          },
          { onConflict: 'id' }
        );
      }
      return { success: true };
    } catch (e) {
      console.warn('[dbService] saveGame error:', e);
      return { success: false, error: e.message };
    }
  },

  /**
   * Deletes a game from Supabase (requires valid coordinator session token).
   */
  async deleteGame(gameId, adminToken = null) {
    if (!supabase || !gameId) return { success: true };
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('delete_game_atomic', {
        p_game_id: gameId,
        p_admin_token: adminToken,
      });
      if (!rpcErr && rpcRes) return rpcRes;
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        await supabase.from('games').delete().eq('id', gameId);
      }
      return { success: true };
    } catch (e) {
      console.warn('[dbService] deleteGame error:', e);
      return { success: false, error: e.message };
    }
  },

  /**
   * Inserts a score transaction in Supabase.
   */
  async saveScoreTransaction(tx) {
    if (!supabase || !tx) return { ok: true };
    try {
      const basePayload = {
        id: tx.id,
        event_id: tx.eventId || null,
        participant_id: tx.participantId,
        game_id: tx.gameId,
        points_delta: Number(tx.pointsDelta || 0),
        note: tx.note || '',
        admin: tx.admin || 'Coordinator',
        metadata: {
          ...(tx.metadata || {}),
          ...(tx.idempotencyKey ? { idempotencyKey: tx.idempotencyKey } : {}),
        },
        timestamp: tx.timestamp || new Date().toISOString(),
      };
      const payload = tx.idempotencyKey
        ? { ...basePayload, idempotency_key: tx.idempotencyKey }
        : basePayload;

      let { error } = await supabase.from('score_transactions').insert(payload);
      if (error && isMissingRpcOrColumnError(error)) {
        ({ error } = await supabase.from('score_transactions').insert(basePayload));
      }
      if (error) {
        if (isNetworkOrOfflineError(error)) {
          return { ok: true, offline: true };
        }
        console.warn('[dbService] saveScoreTransaction error:', error.message);
        return { ok: false, error: error.message };
      }
      return { ok: true };
    } catch (e) {
      if (isNetworkOrOfflineError(e)) {
        return { ok: true, offline: true };
      }
      console.warn('[dbService] saveScoreTransaction error:', e);
      return { ok: false, error: e.message };
    }
  },

  /**
   * Atomic score award with coordinator attribution & idempotency protection.
   */
  async awardScoreAtomic(tx) {
    if (!tx) return { success: false, ok: false, error: 'Missing transaction payload.' };
    const cleanAdmin = String(tx.admin || '').trim();
    if (!cleanAdmin) {
      return { success: false, ok: false, error: 'Authorized coordinator identity is required.' };
    }
    const idempotencyKey = tx.idempotencyKey || tx.id || generateIdempotencyKey('score');
    const enriched = { ...tx, idempotencyKey, admin: cleanAdmin };

    if (!isSupabaseConfigured() || !supabase) {
      return { success: true, ok: true, idempotent: false, offline: true, transaction: enriched };
    }

    return withParticipantLock(`rpc-score:${tx.participantId}`, async () => {
      try {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('award_score_atomic', {
          p_tx_id: enriched.id,
          p_idempotency_key: idempotencyKey,
          p_participant_id: enriched.participantId,
          p_game_id: enriched.gameId,
          p_points_delta: Number(enriched.pointsDelta || 0),
          p_note: enriched.note || '',
          p_admin: cleanAdmin,
          p_event_id: enriched.eventId || null,
          p_metadata: enriched.metadata || {},
          p_admin_token: tx.adminToken || null,
        });

        if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
          return {
            success: Boolean(rpcRes.success),
            ok: Boolean(rpcRes.success),
            idempotent: Boolean(rpcRes.idempotent),
            error: rpcRes.error || null,
            newTotalScore: rpcRes.newTotalScore,
            transaction: rpcRes.transaction || enriched,
          };
        }

        if (rpcErr && isNetworkOrOfflineError(rpcErr)) {
          return { success: true, ok: true, idempotent: false, offline: true, transaction: enriched };
        }

        if (rpcErr && !isMissingRpcOrColumnError(rpcErr)) {
          return { success: false, ok: false, error: rpcErr.message };
        }

        const direct = await this.saveScoreTransaction(enriched);
        if (!direct.ok) {
          return { success: false, ok: false, error: direct.error };
        }
        return {
          success: true,
          ok: true,
          idempotent: false,
          offline: Boolean(direct.offline),
          transaction: enriched,
        };
      } catch (e) {
        if (isNetworkOrOfflineError(e)) {
          return { success: true, ok: true, idempotent: false, offline: true, transaction: enriched };
        }
        return { success: false, ok: false, error: e.message || 'Score award failed.' };
      }
    });
  },

  /**
   * Atomic participant coin adjustment via Supabase RPC (FOR UPDATE locked).
   */
  async adjustParticipantCoinsAtomic({
    txId,
    idempotencyKey,
    participantId,
    amountDelta,
    type,
    reason,
    admin,
    adminToken = null,
    gameId = null,
    gameName = null,
  }) {
    const cleanAdmin = String(admin || '').trim();
    if (!cleanAdmin) {
      return { success: false, error: 'Coordinator attribution is required.' };
    }
    const key = idempotencyKey || txId || generateIdempotencyKey('coin');
    const finalTxId = txId || key;

    if (!isSupabaseConfigured() || !supabase) {
      return { success: true, idempotent: false, offline: true, idempotencyKey: key, txId: finalTxId };
    }

    return withParticipantLock(`rpc-coin:${participantId}`, async () => {
      try {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('adjust_participant_coins_atomic', {
          p_tx_id: finalTxId,
          p_idempotency_key: key,
          p_participant_id: participantId,
          p_amount_delta: Number(amountDelta || 0),
          p_type: type || (Number(amountDelta) > 0 ? 'admin_grant' : 'admin_deduction'),
          p_reason: reason || '',
          p_admin: cleanAdmin,
          p_game_id: gameId,
          p_game_name: gameName,
          p_admin_token: adminToken,
        });

        if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
          return rpcRes;
        }

        if (rpcErr && isNetworkOrOfflineError(rpcErr)) {
          return { success: true, idempotent: false, offline: true, idempotencyKey: key, txId: finalTxId };
        }

        // Legacy fallback when RPC isn't yet deployed: read authoritative row directly first
        const { data: row, error: fetchErr } = await supabase
          .from('participants')
          .select('id, name, coins')
          .eq('id', participantId)
          .single();

        if (fetchErr && isNetworkOrOfflineError(fetchErr)) {
          return { success: true, idempotent: false, offline: true, idempotencyKey: key, txId: finalTxId };
        }

        if (fetchErr || !row) {
          return { success: false, error: fetchErr?.message || 'Participant not found.' };
        }
        const currentCoins = Number(row.coins || 0);
        const nextCoins = currentCoins + Number(amountDelta || 0);
        if (nextCoins < 0) {
          return {
            success: false,
            error: `Insufficient coins. Available: ${currentCoins}, Required deduction: ${Math.abs(Number(amountDelta || 0))}.`,
          };
        }

        // Optimistic compare-and-swap update using previous coins value to catch concurrent writes
        const { data: updatedRows, error: upErr } = await supabase
          .from('participants')
          .update({ coins: nextCoins })
          .eq('id', participantId)
          .eq('coins', currentCoins)
          .select('id, coins');

        if (upErr && isNetworkOrOfflineError(upErr)) {
          return { success: true, idempotent: false, offline: true, idempotencyKey: key, txId: finalTxId };
        }

        if (upErr || !updatedRows || updatedRows.length === 0) {
          return {
            success: false,
            error: 'Concurrent coin update conflict detected. Please retry.',
          };
        }

        const coinTx = {
          id: finalTxId,
          idempotencyKey: key,
          participantId,
          participantName: row.name,
          gameId,
          gameName,
          amountDelta: Number(amountDelta || 0),
          newBalance: nextCoins,
          type: type || (Number(amountDelta) > 0 ? 'admin_grant' : 'admin_deduction'),
          reason: reason || '',
          admin: cleanAdmin,
          timestamp: new Date().toISOString(),
        };
        await this.saveCoinTransaction(coinTx);
        return { success: true, idempotent: false, newBalance: nextCoins, transaction: coinTx };
      } catch (e) {
        if (isNetworkOrOfflineError(e)) {
          return { success: true, idempotent: false, offline: true, idempotencyKey: key, txId: finalTxId };
        }
        return { success: false, error: e.message || 'Coin adjustment failed.' };
      }
    });
  },

  /**
   * Atomic game join with authoritative server fee check, session verification & idempotency.
   */
  async joinGameAtomic({ txId, idempotencyKey, participantId, gameId, sessionToken = null }) {
    const key = idempotencyKey || txId || generateIdempotencyKey('join');
    const finalTxId = txId || key;

    if (!isSupabaseConfigured() || !supabase) {
      return { success: true, offline: true, idempotencyKey: key, txId: finalTxId };
    }

    return withParticipantLock(`rpc-coin:${participantId}`, async () => {
      try {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('join_game_atomic', {
          p_tx_id: finalTxId,
          p_idempotency_key: key,
          p_participant_id: participantId,
          p_game_id: gameId,
          p_session_token: sessionToken,
        });
        if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
          return rpcRes;
        }

        if (rpcErr && isNetworkOrOfflineError(rpcErr)) {
          return { success: false, error: 'Database connection error: could not reach Supabase to start game attempt.' };
        }

        if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
          return {
            success: false,
            error: 'Game economy migration required: run 20261202_game_economy_attempts_and_approvals.sql on Supabase.',
          };
        }

        return { success: false, error: rpcErr?.message || 'Unable to start game attempt.' };
      } catch (e) {
        if (isNetworkOrOfflineError(e)) {
          return { success: true, offline: true, idempotencyKey: key, txId: finalTxId };
        }
        return { success: false, error: e.message || 'Game join failed.' };
      }
    });
  },

  /**
   * Rolls back a score transaction from Supabase (requires valid coordinator session token).
   */
  async deleteScoreTransaction(txId, admin = 'Coordinator', adminToken = null) {
    if (!supabase || !txId) return { success: true };
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('rollback_score_atomic', {
        p_tx_id: txId,
        p_admin: admin,
        p_admin_token: adminToken,
      });
      if (!rpcErr && rpcRes) return rpcRes;
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        await supabase.from('score_transactions').delete().eq('id', txId);
      }
      return { success: true };
    } catch (e) {
      console.warn('[dbService] deleteScoreTransaction error:', e);
      return { success: false, error: e.message };
    }
  },

  /**
   * Inserts a coin transaction in Supabase.
   */
  async saveCoinTransaction(tx) {
    if (!supabase || !tx) return;
    try {
      const basePayload = {
        id: tx.id,
        participant_id: tx.participantId,
        participant_name: tx.participantName,
        game_id: tx.gameId || null,
        game_name: tx.gameName || null,
        amount_delta: Number(tx.amountDelta || 0),
        new_balance: Number(tx.newBalance || 0),
        type: tx.type,
        reason: tx.reason || '',
        admin: tx.admin || 'Coordinator',
        timestamp: tx.timestamp || new Date().toISOString(),
      };
      const payload = tx.idempotencyKey
        ? { ...basePayload, idempotency_key: tx.idempotencyKey }
        : basePayload;

      let { error } = await supabase.from('coin_transactions').insert(payload);
      if (error && isMissingRpcOrColumnError(error)) {
        await supabase.from('coin_transactions').insert(basePayload);
      }
    } catch (e) {
      console.warn('[dbService] saveCoinTransaction error:', e);
    }
  },

  /**
   * Subscribes to committed realtime changes across all 4 tournament tables
   * so up to 8 concurrent coordinators & participants sync live.
   */
  subscribeToRealtimeSync(onSync) {
    if (!isSupabaseConfigured() || !supabase || typeof onSync !== 'function') {
      return () => {};
    }
    try {
      const channel = supabase
        .channel(`arena_x_sync_${Math.random().toString(36).slice(2, 7)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'participants' }, () => onSync('participants'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'coin_transactions' }, () => onSync('coin_transactions'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'score_transactions' }, () => onSync('score_transactions'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'games' }, () => onSync('games'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'registration_codes' }, () => onSync('registration_codes'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'game_entries' }, () => onSync('game_entries'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'participant_game_stats' }, () => onSync('participant_game_stats'))
        .subscribe();

      return () => {
        try {
          supabase.removeChannel(channel);
        } catch {}
      };
    } catch {
      return () => {};
    }
  },

  /**
   * Saves system starting coins setting in Supabase (requires valid coordinator session token).
   */
  async saveStartingCoinsSetting(amount, adminToken = null) {
    if (!supabase) return { success: true };
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('update_starting_coins_atomic', {
        p_amount: Number(amount || 0),
        p_admin_token: adminToken,
      });
      if (!rpcErr && rpcRes) return rpcRes;
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        await supabase.from('system_settings').upsert(
          {
            key: 'startingCoins',
            value: { amount: Number(amount || 0) },
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'key' }
        );
      }
      return { success: true };
    } catch (e) {
      console.warn('[dbService] saveStartingCoinsSetting error:', e);
      return { success: false, error: e.message };
    }
  },

  async generateRegistrationCodeAtomic({ codeId, codeHash, codeHint, paymentConfirmed, paymentReference, adminToken }) {
    if (!isSupabaseConfigured() || !supabase) return { success: true, offline: true, handled: false };
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('generate_registration_code_atomic', {
        p_code_id: codeId,
        p_code_hash: codeHash,
        p_code_hint: codeHint,
        p_payment_confirmed: Boolean(paymentConfirmed),
        p_payment_reference: paymentReference || '',
        p_admin_token: adminToken || null,
      });
      if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
        return { ...rpcRes, handled: true };
      }
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'migration_missing',
          error:
            'Database migration required: registration_codes table or RPC is missing/outdated on Supabase. Run 20261202_registration_codes_and_game_history.sql in your Supabase SQL Editor.',
        };
      }
      if (rpcErr && isNetworkOrOfflineError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'network_error',
          error: 'Database connection error: could not reach Supabase to save the generated code. Check network/Supabase status and retry.',
        };
      }
      return {
        success: false,
        handled: true,
        errorKind: 'database_error',
        error: rpcErr?.message || 'Failed to persist registration code to database.',
      };
    } catch (e) {
      return {
        success: false,
        handled: true,
        errorKind: 'network_error',
        error: e?.message || 'Database connection error while issuing registration code.',
      };
    }
  },

  async revokeRegistrationCodeAtomic({ codeId, adminToken }) {
    if (!isSupabaseConfigured() || !supabase) return { success: true, offline: true, handled: false };
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('revoke_registration_code_atomic', {
        p_code_id: codeId,
        p_admin_token: adminToken || null,
      });
      if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
        return { ...rpcRes, handled: true };
      }
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'migration_missing',
          error: 'Database migration required: revoke_registration_code_atomic is not installed on Supabase.',
        };
      }
      if (rpcErr && isNetworkOrOfflineError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'network_error',
          error: 'Database connection error: unable to revoke registration code right now.',
        };
      }
      return {
        success: false,
        handled: true,
        errorKind: 'database_error',
        error: rpcErr?.message || 'Failed to revoke registration code.',
      };
    } catch (e) {
      return {
        success: false,
        handled: true,
        errorKind: 'network_error',
        error: e?.message || 'Database connection error while revoking registration code.',
      };
    }
  },

  async registerWithCodeAtomic({ participantId, usn, firstName, lastName, pinHash, avatar, codeHash, idempotencyKey }) {
    if (!isSupabaseConfigured() || !supabase) return { handled: false, offline: true };
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('register_with_code_atomic', {
        p_participant_id: participantId,
        p_usn: usn,
        p_first_name: firstName,
        p_last_name: lastName,
        p_pin_hash: pinHash,
        p_avatar: avatar || 'steve',
        p_code_hash: codeHash,
        p_idempotency_key: idempotencyKey || null,
      });
      if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
        return { ...rpcRes, handled: true };
      }
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'migration_missing',
          error:
            'Registration backend is not ready: Supabase registration_codes migration is missing or outdated. Ask an admin to run 20261202_registration_codes_and_game_history.sql.',
        };
      }
      if (rpcErr && isNetworkOrOfflineError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'network_error',
          error: 'Connection error: unable to reach Supabase to validate your registration code. Please check your connection and try again.',
        };
      }
      return {
        success: false,
        handled: true,
        errorKind: 'database_error',
        error: rpcErr?.message || 'Registration service returned a database error.',
      };
    } catch (e) {
      return {
        success: false,
        handled: true,
        errorKind: 'network_error',
        error: e?.message || 'Network error while connecting to Supabase registration service.',
      };
    }
  },

  async markGameEntryPlayedAtomic({ entryId, adminToken }) {
    if (!isSupabaseConfigured() || !supabase) return { success: true, offline: true, handled: false };
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('mark_game_entry_played_atomic', {
        p_entry_id: entryId,
        p_admin_token: adminToken || null,
      });
      if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
        return { ...rpcRes, handled: true };
      }
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'migration_missing',
          error: 'Database migration required: mark_game_entry_played_atomic is missing in Supabase.',
        };
      }
      if (rpcErr && isNetworkOrOfflineError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'network_error',
          error: 'Database connection error while updating game entry.',
        };
      }
      return {
        success: false,
        handled: true,
        errorKind: 'database_error',
        error: rpcErr?.message || 'Failed to update game entry.',
      };
    } catch (e) {
      return {
        success: false,
        handled: true,
        errorKind: 'network_error',
        error: e?.message || 'Database connection error while updating game entry.',
      };
    }
  },

  async reviewGameAttemptAtomic({ entryId, outcome, note = '', pointsOverride = null, adminToken = null }) {
    if (!isSupabaseConfigured() || !supabase) return { success: true, offline: true, handled: false };
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('review_game_attempt_atomic', {
        p_entry_id: entryId,
        p_outcome: outcome,
        p_note: note || '',
        p_points_override: pointsOverride ? Number(pointsOverride) : null,
        p_admin_token: adminToken || null,
      });
      if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
        return { ...rpcRes, handled: true };
      }
      if (rpcErr && isMissingRpcOrColumnError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'migration_missing',
          error:
            'Database migration required: review_game_attempt_atomic is missing in Supabase. Run 20261202_game_economy_attempts_and_approvals.sql.',
        };
      }
      if (rpcErr && isNetworkOrOfflineError(rpcErr)) {
        return {
          success: false,
          handled: true,
          errorKind: 'network_error',
          error: 'Database connection error while reviewing game attempt.',
        };
      }
      return {
        success: false,
        handled: true,
        errorKind: 'database_error',
        error: rpcErr?.message || 'Failed to review game attempt.',
      };
    } catch (e) {
      return {
        success: false,
        handled: true,
        errorKind: 'network_error',
        error: e?.message || 'Database connection error while reviewing game attempt.',
      };
    }
  },
};
