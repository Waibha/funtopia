import React, { useState, useEffect, useMemo } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import confetti from 'canvas-confetti';

// Persistent 3D Minecraft World Backdrop
import MinecraftWorld3D from './components/minecraft/MinecraftWorld3D';

// Championship Platform Pages
import WelcomeHomepage from './pages/WelcomeHomepage';
import PortalSelectPage from './pages/PortalSelectPage';
import ParticipantPortal from './pages/ParticipantPortal';
import AdminPortal from './pages/AdminPortal';
import ErrorBoundary from './components/ErrorBoundary';

// Public Informational Pages
import LeaderboardPage from './pages/public/LeaderboardPage';
import SchedulePage from './pages/public/SchedulePage';
import RulesPage from './pages/public/RulesPage';

// Services and Utilities
import { dbService } from './services/api/dbService';
import { loadStoredData, saveStoredData } from './services/mockData';
import { calculateLeaderboard } from './utilities/leaderboardEngine';
import { soundFx } from './utilities/soundFx';
import {
  createRegistrationCodeRecord,
  registerParticipantWithCode,
  revokeRegistrationCodeLocal,
} from './services/api/registrationCodeService';
import {
  createGameEntryRecord,
  markGameEntryPlayedLocal,
  getParticipantGameSummary,
  reviewGameAttemptLocal,
} from './services/api/gameHistoryService';
import {
  broadcastConfirmedScoreAward,
  subscribeToScoreAwards,
  broadcastConfirmedCoinRefill,
} from './services/api/awardNotificationService';
import {
  withParticipantLock,
  generateIdempotencyKey,
} from './services/api/concurrencyEngine';
import {
  getAdminSession,
  validateAdminSession,
  getParticipantSession,
  validateParticipantSession,
  ALLOWED_EMBLEMS,
} from './services/api/authService';

function PersistentWorldLayer({ warpActive, worldMode, resetSignal, moveVectorRef }) {
  const location = useLocation();
  const isHome = location.pathname === '/';
  return (
    <MinecraftWorld3D
      variant={isHome ? 'hero' : 'ambient'}
      worldMode={worldMode}
      warpActive={isHome && warpActive}
      resetSignal={resetSignal}
      moveVectorRef={moveVectorRef}
    />
  );
}

export default function App() {
  const [data, setData] = useState(() => {
    return loadStoredData();
  });

  const [soundEnabled, setSoundEnabled] = useState(soundFx.enabled);
  const [worldWarp, setWorldWarp] = useState(false);
  const [worldMode, setWorldMode] = useState(() => {
    try {
      const saved =
        localStorage.getItem('arena_x_world_mode') ||
        localStorage.getItem('madagascar_world_mode');
      return saved === 'night' ? 'night' : 'day';
    } catch {
      return 'day';
    }
  });
  const [resetCamSignal, setResetCamSignal] = useState(0);
  const moveVectorRef = React.useRef({ forward: 0, right: 0 });
  const dataRef = React.useRef(data);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const handleWorldModeChange = (mode) => {
    const next = mode === 'night' ? 'night' : 'day';
    setWorldMode(next);
    try {
      localStorage.setItem('arena_x_world_mode', next);
    } catch {}
  };

  // Sync state changes to localStorage & stay synchronized across browser tabs
  useEffect(() => {
    saveStoredData(data);
  }, [data]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.addEventListener) return;
    const handleStorageSync = (event) => {
      if (event.key && event.key !== 'funtopia_arcade_db_v1') return;
      const fresh = loadStoredData();
      if (!fresh) return;
      setData((prev) => ({
        ...prev,
        participants: Array.isArray(fresh.participants) ? fresh.participants : prev.participants,
        games: Array.isArray(fresh.games) && fresh.games.length > 0 ? fresh.games : prev.games,
        transactions: Array.isArray(fresh.transactions) ? fresh.transactions : prev.transactions,
        coinTransactions: Array.isArray(fresh.coinTransactions) ? fresh.coinTransactions : prev.coinTransactions,
        registrationCodes: Array.isArray(fresh.registrationCodes) ? fresh.registrationCodes : (prev.registrationCodes || []),
        gameEntries: Array.isArray(fresh.gameEntries) ? fresh.gameEntries : (prev.gameEntries || []),
        participantGameStats: Array.isArray(fresh.participantGameStats)
          ? fresh.participantGameStats
          : (prev.participantGameStats || []),
      }));
    };
    window.addEventListener('storage', handleStorageSync);
    return () => window.removeEventListener('storage', handleStorageSync);
  }, []);

  // Load persistent state from Supabase on mount + sync committed multi-coordinator changes
  useEffect(() => {
    let active = true;
    async function syncSupabaseData() {
      const remote = await dbService.loadFromSupabase();
      if (active && remote) {
        setData((prev) => ({
          ...prev,
          participants: remote.participants,
          games: remote.games.length > 0 ? remote.games : prev.games,
          transactions: remote.transactions,
          coinTransactions: remote.coinTransactions,
          registrationCodes: Array.isArray(remote.registrationCodes)
            ? remote.registrationCodes
            : (prev.registrationCodes || []),
          gameEntries: Array.isArray(remote.gameEntries)
            ? remote.gameEntries
            : (prev.gameEntries || []),
          participantGameStats: Array.isArray(remote.participantGameStats)
            ? remote.participantGameStats
            : (prev.participantGameStats || []),
          settings: remote.settings || prev.settings,
        }));
      }
    }
    syncSupabaseData();

    let debounceTimer = null;
    const unsubscribeSync = dbService.subscribeToRealtimeSync(() => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        syncSupabaseData();
      }, 220);
    });

    return () => {
      active = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      unsubscribeSync();
    };
  }, []);

  // Subscribe to realtime verified score awards across tabs / Supabase Realtime
  useEffect(() => {
    const unsubscribe = subscribeToScoreAwards((incomingTx) => {
      if (!incomingTx || !incomingTx.id) return;
      setData((prev) => {
        const exists = (prev.transactions || []).some((t) => t.id === incomingTx.id);
        if (exists) return prev;
        return {
          ...prev,
          transactions: [...(prev.transactions || []), incomingTx],
        };
      });
    });
    return unsubscribe;
  }, []);

  // Dynamic individual leaderboard computed in real-time
  const leaderboard = useMemo(() => {
    return calculateLeaderboard(data.participants || [], data.transactions || [], null, data.games || []);
  }, [data.participants, data.transactions, data.games]);

  // Confetti Blast Celebration
  const triggerCelebration = () => {
    try {
      confetti({
        particleCount: 150,
        spread: 100,
        origin: { y: 0.6 },
        colors: ['#55FF55', '#FFD038', '#4EE2EC', '#E57A25', '#3C8527', '#8B5A2B'],
      });
    } catch (e) {
      console.warn('Confetti trigger error', e);
    }
  };

  const requireAuthorizedCoordinator = async () => {
    const sess = getAdminSession();
    const ok = await validateAdminSession(sess);
    if (!ok) {
      return { ok: false, sessionExpired: true, error: 'UNAUTHORIZED: Valid coordinator session required. Please sign in again.' };
    }
    return { ok: true, session: getAdminSession() || sess };
  };

  const requireAuthorizedActor = async (targetParticipantId) => {
    const pSess = getParticipantSession();
    if (pSess && pSess.participantId === targetParticipantId && (await validateParticipantSession(pSess))) {
      return { ok: true, mode: 'participant', session: pSess };
    }
    const aSess = getAdminSession();
    if (aSess && (await validateAdminSession(aSess))) {
      return { ok: true, mode: 'admin', session: aSess };
    }
    return { ok: false, error: 'UNAUTHORIZED: Please sign in with your own USN and PIN.' };
  };

  // Game Handlers (Coordinator-Authorized Only)
  const handleSaveGame = async (updatedGame) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) return { success: false, error: auth.error };

    const normalizedGame = {
      ...updatedGame,
      cost: Math.max(0, Math.floor(Number(updatedGame.cost || 0))),
      defaultPoints:
        updatedGame.defaultPoints !== undefined && updatedGame.defaultPoints !== null
          ? Number(updatedGame.defaultPoints)
          : 10,
      defaultCoinRefund: Math.max(0, Math.floor(Number(updatedGame.defaultCoinRefund || 0))),
    };

    await dbService.saveGame(normalizedGame, auth.session?.token || null);
    setData((prev) => {
      const exists = prev.games.some((g) => g.id === normalizedGame.id);
      const newGames = exists
        ? prev.games.map((g) => (g.id === normalizedGame.id ? normalizedGame : g))
        : [...prev.games, normalizedGame];
      return { ...prev, games: newGames };
    });
    return { success: true };
  };

  const handleDeleteGame = async (gameId) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) return { success: false, error: auth.error };

    await dbService.deleteGame(gameId, auth.session?.token || null);
    setData((prev) => ({
      ...prev,
      games: prev.games.filter((g) => g.id !== gameId),
      transactions: prev.transactions.filter((tx) => tx.gameId !== gameId),
    }));
    return { success: true };
  };

  const handleToggleGameActive = async (gameId) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) return { success: false, error: auth.error };

    setData((prev) => {
      const updatedGames = prev.games.map((g) =>
        g.id === gameId ? { ...g, isActive: !g.isActive } : g
      );
      const target = updatedGames.find((g) => g.id === gameId);
      if (target) dbService.saveGame(target, auth.session?.token || null);
      return { ...prev, games: updatedGames };
    });
    return { success: true };
  };

  // Scoring Handlers (Coordinator-Authorized, Positive Integer XP, Atomic, Idempotent)
  const handleAwardScore = async (newTransaction) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }

    const numericXp = Number(newTransaction?.pointsDelta);
    if (!Number.isInteger(numericXp) || numericXp < 1 || numericXp > 10000) {
      return {
        success: false,
        error: 'Invalid XP amount: must be a positive integer between 1 and 10000.',
      };
    }

    const enriched = {
      ...newTransaction,
      pointsDelta: numericXp,
      idempotencyKey: newTransaction.idempotencyKey || newTransaction.id || generateIdempotencyKey('score'),
      admin: auth.session.operator || newTransaction.admin || 'Coordinator',
      adminToken: auth.session.token || null,
    };

    const res = await dbService.awardScoreAtomic(enriched);
    if (!res?.success) {
      return { success: false, error: res?.error || 'Failed to commit XP update.' };
    }

    const committedTx = res.transaction || enriched;
    setData((prev) => {
      const exists = (prev.transactions || []).some(
        (t) => t.id === committedTx.id || (committedTx.idempotencyKey && t.idempotencyKey === committedTx.idempotencyKey)
      );
      if (exists) return prev;
      return {
        ...prev,
        transactions: [...(prev.transactions || []), committedTx],
      };
    });

    if (!res.idempotent && Number(committedTx.pointsDelta || 0) > 0) {
      broadcastConfirmedScoreAward(committedTx);
    }
    return {
      success: true,
      idempotent: Boolean(res.idempotent),
      transaction: committedTx,
      newTotalScore: res.newTotalScore,
    };
  };

  const handleRollbackTransaction = async (txId) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }
    const res = await dbService.deleteScoreTransaction(txId, auth.session.operator, auth.session.token || null);
    setData((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((tx) => tx.id !== txId),
    }));
    return res;
  };

  // Starting Coins Setting Handler (Coordinator-Authorized Only)
  const handleUpdateStartingCoins = async (amount) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) return { success: false, error: auth.error };

    const val = Math.max(0, Math.round(Number(amount || 0)));
    await dbService.saveStartingCoinsSetting(val, auth.session.token || null);
    setData((prev) => ({
      ...prev,
      settings: {
        ...(prev.settings || {}),
        startingCoins: val,
        lastUpdated: new Date().toISOString(),
      },
    }));
    return { success: true };
  };

  // Atomic Coin Adjustment Handler (Coordinator-Authorized, Negative-Balance Protected)
  const handleAdjustParticipantCoins = async ({
    participantId,
    amountDelta,
    reason,
    admin,
    idempotencyKey,
  }) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }

    const delta = Math.round(Number(amountDelta || 0));
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10000) {
      return { success: false, error: 'Coin adjustment must be a non-zero integer within allowed range.' };
    }

    const operatorName = auth.session.operator || admin || 'Coordinator';
    const key = idempotencyKey || generateIdempotencyKey('coin');
    const txId = `ctx-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const txType = delta > 0 ? 'admin_grant' : 'admin_deduction';

    return withParticipantLock(participantId, async () => {
      const rpcRes = await dbService.adjustParticipantCoinsAtomic({
        txId,
        idempotencyKey: key,
        participantId,
        amountDelta: delta,
        type: txType,
        reason: reason || (delta > 0 ? 'Admin Coin Grant' : 'Admin Coin Deduction'),
        admin: operatorName,
        adminToken: auth.session.token || null,
      });

      if (!rpcRes?.success) {
        return { success: false, error: rpcRes?.error || 'Coin adjustment failed.' };
      }

      if (rpcRes.offline) {
        let localResult = { success: false, error: 'Participant not found.' };
        setData((prev) => {
          const existing = (prev.coinTransactions || []).find(
            (t) => (t.idempotencyKey && t.idempotencyKey === key) || t.id === txId
          );
          if (existing) {
            localResult = { success: true, idempotent: true, newBalance: existing.newBalance, transaction: existing };
            return prev;
          }
          const participant = (prev.participants || []).find((p) => p.id === participantId);
          if (!participant) return prev;

          const current = Number(participant.coins || 0);
          const nextBalance = current + delta;
          if (nextBalance < 0) {
            localResult = {
              success: false,
              error: `Insufficient coins. Available: ${current}, Requested deduction: ${Math.abs(delta)}.`,
            };
            return prev;
          }

          const coinTx = {
            id: txId,
            idempotencyKey: key,
            participantId: participant.id,
            participantName: participant.name,
            amountDelta: delta,
            newBalance: nextBalance,
            type: txType,
            reason: reason || (delta > 0 ? 'Admin Coin Grant' : 'Admin Coin Deduction'),
            timestamp: new Date().toISOString(),
            admin: operatorName,
          };

          localResult = { success: true, idempotent: false, newBalance: nextBalance, transaction: coinTx };
          return {
            ...prev,
            participants: prev.participants.map((p) =>
              p.id === participant.id ? { ...p, coins: nextBalance } : p
            ),
            coinTransactions: [coinTx, ...(prev.coinTransactions || [])],
          };
        });

        if (localResult.success && !localResult.idempotent && delta > 0) {
          broadcastConfirmedCoinRefill(localResult.transaction);
        }
        return localResult;
      }

      const committedTx = rpcRes.transaction || {
        id: txId,
        idempotencyKey: key,
        participantId,
        amountDelta: delta,
        newBalance: rpcRes.newBalance,
        type: txType,
        reason,
        admin: operatorName,
        timestamp: new Date().toISOString(),
      };

      setData((prev) => ({
        ...prev,
        participants: (prev.participants || []).map((p) =>
          p.id === participantId ? { ...p, coins: Number(rpcRes.newBalance) } : p
        ),
        coinTransactions: (prev.coinTransactions || []).some((t) => t.id === committedTx.id)
          ? prev.coinTransactions
          : [committedTx, ...(prev.coinTransactions || [])],
      }));

      if (!rpcRes.idempotent && delta > 0) {
        broadcastConfirmedCoinRefill(committedTx);
      }

      return {
        success: true,
        idempotent: Boolean(rpcRes.idempotent),
        newBalance: Number(rpcRes.newBalance),
        transaction: committedTx,
      };
    });
  };

  // Game Entry Handler (Session-Verified, Atomic, Idempotent, Per-Participant Locked)
  const handleJoinGame = async ({ participantId, gameId, idempotencyKey }) => {
    const cleanId = String(participantId || '').trim();
    const snapshot = dataRef.current || data;
    const participantMatch = (snapshot.participants || []).find(
      (p) => p.id === cleanId || (p.usn && p.usn.trim().toUpperCase() === cleanId.toUpperCase())
    );
    const resolvedId = participantMatch ? participantMatch.id : cleanId;

    const actor = await requireAuthorizedActor(resolvedId);
    if (!actor.ok) {
      return { success: false, reason: actor.error, error: actor.error };
    }

    const key = idempotencyKey || generateIdempotencyKey('join');
    const txId = `ctx-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

    return withParticipantLock(resolvedId, async () => {
      const rpcRes = await dbService.joinGameAtomic({
        txId,
        idempotencyKey: key,
        participantId: resolvedId,
        gameId,
        sessionToken: actor.mode === 'participant' ? actor.session.token : null,
      });

      if (!rpcRes?.success) {
        const msg = rpcRes?.error || 'Could not enter game.';
        const expired = /unauthorized|valid participant login session/i.test(msg);
        return { success: false, sessionExpired: expired, reason: msg, error: msg };
      }

      if (rpcRes.offline) {
        let localResult = { success: false, reason: 'Participant or game not found.', error: 'Participant or game not found.' };
        setData((prev) => {
          const participant = (prev.participants || []).find((p) => p.id === resolvedId);
          const game = (prev.games || []).find((g) => g.id === gameId);
          if (!participant || !game) {
            const msg = !participant
              ? 'Participant profile not found. Please log in or re-register.'
              : 'Game not found.';
            localResult = { success: false, reason: msg, error: msg };
            return prev;
          }
          if (!game.isActive) {
            localResult = { success: false, reason: 'Game is currently offline.', error: 'Game is currently offline.' };
            return prev;
          }

          const existing = (prev.coinTransactions || []).find(
            (t) => (t.idempotencyKey && t.idempotencyKey === key) || t.id === txId
          );
          if (existing) {
            localResult = {
              success: true,
              idempotent: true,
              newBalance: existing.newBalance,
              gameName: game.name,
              cost: Number(game.cost || 0),
            };
            return prev;
          }

          const gameSummary = getParticipantGameSummary({
            participantId: participant.id,
            game,
            gameEntries: prev.gameEntries || [],
            participantGameStats: prev.participantGameStats || [],
          });
          const currentCoins = Number(participant.coins || 0);
          const entryCost = gameSummary.currentEntryCost;
          const attemptNumber = gameSummary.totalAttempts + 1;
          if (currentCoins < entryCost) {
            const msg = `Insufficient coins. Required: ${entryCost}, Available: ${currentCoins}.`;
            localResult = { success: false, reason: msg, error: msg };
            return prev;
          }

          const nowIso = new Date().toISOString();
          const newBalance = currentCoins - entryCost;
          const coinTx = {
            id: txId,
            idempotencyKey: key,
            participantId: participant.id,
            participantName: participant.name,
            gameId: game.id,
            gameName: game.name,
            amountDelta: -entryCost,
            newBalance,
            type: 'game_entry',
            reason: `Entered ${game.name} (Attempt #${attemptNumber})`,
            timestamp: nowIso,
            admin: 'Participant Action',
          };

          const gameEntry = createGameEntryRecord({
            idempotencyKey: key,
            participantId: participant.id,
            participantName: participant.name,
            gameId: game.id,
            gameName: game.name,
            coinTxId: txId,
            attemptNumber,
            entryCost,
            registeredAt: nowIso,
          });

          const existingStatIdx = (prev.participantGameStats || []).findIndex(
            (s) => s.participantId === participant.id && s.gameId === game.id
          );
          const nextStat = {
            participantId: participant.id,
            gameId: game.id,
            approvedWins: gameSummary.approvedWins,
            totalAttempts: attemptNumber,
            lastAttemptAt: nowIso,
            updatedAt: nowIso,
          };
          const nextStats =
            existingStatIdx >= 0
              ? (prev.participantGameStats || []).map((s, idx) => (idx === existingStatIdx ? nextStat : s))
              : [...(prev.participantGameStats || []), nextStat];

          localResult = {
            success: true,
            newBalance,
            gameName: game.name,
            cost: entryCost,
            attemptNumber,
            approvedWins: gameSummary.approvedWins,
            entryId: gameEntry.id,
            entry: gameEntry,
            stats: nextStat,
          };

          return {
            ...prev,
            participants: prev.participants.map((p) =>
              p.id === participant.id ? { ...p, coins: newBalance } : p
            ),
            coinTransactions: [coinTx, ...(prev.coinTransactions || [])],
            gameEntries: [gameEntry, ...(prev.gameEntries || [])],
            participantGameStats: nextStats,
          };
        });
        return localResult;
      }

      const committedTx = rpcRes.transaction;
      const committedEntry =
        rpcRes.entry ||
        (committedTx && rpcRes.entryId
          ? createGameEntryRecord({
              entryId: rpcRes.entryId,
              idempotencyKey: key,
              participantId: resolvedId,
              participantName: committedTx.participantName || participantMatch?.name,
              gameId,
              gameName: rpcRes.gameName || committedTx.gameName,
              coinTxId: committedTx.id,
              attemptNumber: rpcRes.attemptNumber || 1,
              entryCost: Number(rpcRes.cost || 0),
              registeredAt: committedTx.timestamp,
            })
          : null);

      setData((prev) => {
        const nextStats = rpcRes.stats
          ? (() => {
              const list = prev.participantGameStats || [];
              const idx = list.findIndex(
                (s) => s.participantId === rpcRes.stats.participantId && s.gameId === rpcRes.stats.gameId
              );
              return idx >= 0
                ? list.map((s, i) => (i === idx ? { ...s, ...rpcRes.stats } : s))
                : [...list, rpcRes.stats];
            })()
          : prev.participantGameStats || [];

        return {
          ...prev,
          participants: (prev.participants || []).map((p) =>
            p.id === resolvedId ? { ...p, coins: Number(rpcRes.newBalance) } : p
          ),
          coinTransactions:
            committedTx && !(prev.coinTransactions || []).some((t) => t.id === committedTx.id)
              ? [committedTx, ...(prev.coinTransactions || [])]
              : prev.coinTransactions,
          gameEntries:
            committedEntry && !(prev.gameEntries || []).some((e) => e.id === committedEntry.id)
              ? [committedEntry, ...(prev.gameEntries || [])]
              : (prev.gameEntries || []),
          participantGameStats: nextStats,
        };
      });

      return {
        success: true,
        idempotent: Boolean(rpcRes.idempotent),
        newBalance: Number(rpcRes.newBalance),
        gameName: rpcRes.gameName,
        cost: Number(rpcRes.cost || 0),
        attemptNumber: Number(rpcRes.attemptNumber || committedEntry?.attemptNumber || 1),
        approvedWins: Number(rpcRes.approvedWins || rpcRes.stats?.approvedWins || 0),
        entryId: committedEntry?.id || rpcRes.entryId || null,
      };
    });
  };

  // Arena Emblems are permanently assigned automatically upon registration
  const handleUpdateParticipantAvatar = async () => {
    return {
      success: false,
      error: 'Arena emblems are permanently assigned at registration and cannot be changed.',
    };
  };

  // Participant Handlers (Never overwrite existing accounts during signup!)
  const handleRegisterParticipant = (newParticipant) => {
    setData((prev) => {
      const cleanUsn = (newParticipant.usn || '').trim().toUpperCase();
      const existingIdx = (prev.participants || []).findIndex(
        (p) => p.id === newParticipant.id || ((p.usn || '').trim().toUpperCase() === cleanUsn && cleanUsn.length > 0)
      );

      if (existingIdx !== -1) {
        return prev;
      }

      const allocatedCoins = Math.max(0, Number(newParticipant.coins || 0));
      const startingAllocationTx = {
        id: `ctx-start-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        participantId: newParticipant.id,
        participantName: newParticipant.name,
        amountDelta: allocatedCoins,
        newBalance: allocatedCoins,
        type: 'starting_allocation',
        reason: 'Welcome Starting Coin Allocation',
        timestamp: new Date().toISOString(),
        admin: 'System Automation',
      };

      dbService.saveCoinTransaction(startingAllocationTx);

      return {
        ...prev,
        participants: [...(prev.participants || []), newParticipant],
        coinTransactions: [startingAllocationTx, ...(prev.coinTransactions || [])],
      };
    });
  };

  // Atomic Registration using Single-Use Admin Registration Code (+20 welcome coins exactly once)
  const handleRegisterWithCode = async ({
    firstName,
    lastName,
    password,
    registrationCode,
    avatar = 'steve',
    idempotencyKey = null,
  }) => {
    const snapshot = dataRef.current || data;
    const storedFresh = loadStoredData();
    const mergedCodesMap = new Map();
    for (const c of storedFresh?.registrationCodes || []) {
      if (c?.id) mergedCodesMap.set(c.id, c);
    }
    for (const c of snapshot.registrationCodes || []) {
      if (c?.id) {
        const existing = mergedCodesMap.get(c.id);
        mergedCodesMap.set(c.id, existing?.codeHash && !c.codeHash ? { ...existing, ...c, codeHash: existing.codeHash } : c);
      }
    }
    const effectiveCodes = Array.from(mergedCodesMap.values());

    const key = idempotencyKey || generateIdempotencyKey('reg');
    const result = await registerParticipantWithCode({
      firstName,
      lastName,
      password,
      registrationCode,
      avatar,
      existingParticipants: snapshot.participants || [],
      registrationCodes: effectiveCodes,
      idempotencyKey: key,
      remoteRegisterFn: (payload) => dbService.registerWithCodeAtomic(payload),
    });

    if (result?.success && result.participant) {
      setData((prev) => {
        const exists = (prev.participants || []).some((p) => p.id === result.participant.id);
        const nextParticipants = exists
          ? prev.participants
          : [...(prev.participants || []), result.participant];

        const nextTxs =
          result.welcomeTx && !(prev.coinTransactions || []).some((tx) => tx.id === result.welcomeTx.id)
            ? [result.welcomeTx, ...(prev.coinTransactions || [])]
            : (prev.coinTransactions || []);

        const nextCodes = (prev.registrationCodes || []).map((c) => {
          if (result.updatedCode && c.id === result.updatedCode.id) return result.updatedCode;
          if (result.codeId && c.id === result.codeId) {
            return {
              ...c,
              status: 'redeemed',
              redeemedByParticipantId: result.participant.id,
              redeemedByName: result.participant.name,
              redeemedAt: result.participant.registeredAt,
            };
          }
          if (result.codeHash && c.codeHash && c.codeHash.toLowerCase() === result.codeHash.toLowerCase()) {
            return {
              ...c,
              status: 'redeemed',
              redeemedByParticipantId: result.participant.id,
              redeemedByName: result.participant.name,
              redeemedAt: result.participant.registeredAt,
            };
          }
          return c;
        });

        return {
          ...prev,
          participants: nextParticipants,
          coinTransactions: nextTxs,
          registrationCodes: nextCodes,
        };
      });
    }

    return result;
  };

  // Coordinator: Generate Single-Use Registration Code (Payment Confirmation Required)
  const handleGenerateRegistrationCode = async ({ paymentConfirmed, paymentReference = '' }) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) return { success: false, error: auth.error };

    if (paymentConfirmed !== true) {
      return { success: false, error: 'Payment confirmation is required before generating a registration code.' };
    }

    const operator =
      auth.session?.operator ||
      auth.session?.email ||
      auth.session?.operatorEmail ||
      'Coordinator';
    const snapshot = dataRef.current || data;
    const existingCodes = snapshot.registrationCodes || [];

    let plaintextCode = '';
    let record = null;
    let rpcRes = null;

    // Retry generation automatically if a rare hash collision occurs against existing DB codes
    for (let attempt = 0; attempt < 5; attempt++) {
      const created = await createRegistrationCodeRecord({
        paymentConfirmed: true,
        paymentReference,
        issuedBy: operator,
        existingCodes,
      });
      plaintextCode = created.plaintextCode;
      record = created.record;

      rpcRes = await dbService.generateRegistrationCodeAtomic({
        codeId: record.id,
        codeHash: record.codeHash,
        codeHint: record.codeHint,
        paymentConfirmed: true,
        paymentReference: record.paymentReference,
        adminToken: auth.session?.token || null,
      });

      const isCollision =
        rpcRes?.handled &&
        !rpcRes.success &&
        /duplicate registration code collision/i.test(rpcRes.error || '');
      if (!isCollision) break;
    }

    if (rpcRes?.handled && !rpcRes.success) {
      const msg = rpcRes.error || 'Could not generate registration code.';
      return {
        success: false,
        sessionExpired: /unauthorized coordinator session/i.test(msg),
        error: msg,
      };
    }

    const savedRecord = rpcRes?.code
      ? {
          ...record,
          id: rpcRes.code.id || record.id,
          codeHint: rpcRes.code.code_hint || record.codeHint,
          issuedBy: rpcRes.code.issued_by || record.issuedBy,
          issuedAt: rpcRes.code.issued_at || record.issuedAt,
          expiresAt: rpcRes.code.expires_at || record.expiresAt,
        }
      : record;

    setData((prev) => ({
      ...prev,
      registrationCodes: [savedRecord, ...(prev.registrationCodes || [])],
    }));

    return { success: true, plaintextCode, code: savedRecord };
  };

  // Coordinator: Revoke Unused Registration Code
  const handleRevokeRegistrationCode = async (codeId) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) return { success: false, error: auth.error };

    const rpcRes = await dbService.revokeRegistrationCodeAtomic({
      codeId,
      adminToken: auth.session?.token || null,
    });

    if (rpcRes?.handled && !rpcRes.success) {
      return { success: false, error: rpcRes.error || 'Failed to revoke registration code.' };
    }

    const snapshot = dataRef.current || data;
    const localRes = await revokeRegistrationCodeLocal({
      codeId,
      registrationCodes: snapshot.registrationCodes || [],
      revokedBy: auth.session?.operatorEmail || 'Coordinator',
    });

    if (!rpcRes?.handled && !localRes.success) {
      return localRes;
    }

    setData((prev) => ({
      ...prev,
      registrationCodes: (prev.registrationCodes || []).map((c) =>
        c.id === codeId
          ? {
              ...c,
              status: 'revoked',
              revokedBy: rpcRes?.code?.revoked_by || localRes.code?.revokedBy || 'Coordinator',
              revokedAt: rpcRes?.code?.revoked_at || localRes.code?.revokedAt || new Date().toISOString(),
            }
          : c
      ),
    }));

    return { success: true };
  };

  // Coordinator: Mark a Game Registration Entry as Played (Zero coin/XP side effects)
  const handleMarkGameEntryPlayed = async (entryId) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) return { success: false, error: auth.error };

    const operator = auth.session?.operatorEmail || 'Coordinator';
    const isLegacyDerived = String(entryId || '').startsWith('legacy-');

    if (!isLegacyDerived) {
      const rpcRes = await dbService.markGameEntryPlayedAtomic({
        entryId,
        adminToken: auth.session?.token || null,
      });

      if (rpcRes?.handled && !rpcRes.success) {
        return { success: false, error: rpcRes.error || 'Could not mark entry as played.' };
      }

      if (rpcRes?.handled && rpcRes.success) {
        setData((prev) => ({
          ...prev,
          gameEntries: (prev.gameEntries || []).map((e) =>
            e.id === entryId
              ? {
                  ...e,
                  status: 'played',
                  playedAt: rpcRes.entry?.played_at || new Date().toISOString(),
                  markedBy: rpcRes.entry?.marked_by || operator,
                }
              : e
          ),
        }));
        return { success: true, idempotent: Boolean(rpcRes.idempotent) };
      }
    }

    const snapshot = dataRef.current || data;
    // Handle both persisted gameEntries and any derived legacy entry safely without mutating coins/XP
    let baseEntries = snapshot.gameEntries || [];
    let targetIsLegacy = !baseEntries.some((e) => e.id === entryId);
    if (targetIsLegacy && isLegacyDerived) {
      const txId = entryId.replace(/^legacy-/, '');
      const tx = (snapshot.coinTransactions || []).find((t) => t.id === txId && t.type === 'game_entry');
      if (!tx) return { success: false, error: 'Game entry not found.' };
      const synthesized = createGameEntryRecord({
        entryId,
        idempotencyKey: tx.idempotencyKey || null,
        participantId: tx.participantId,
        participantName: tx.participantName,
        gameId: tx.gameId,
        gameName: tx.gameName,
        coinTxId: tx.id,
        registeredAt: tx.timestamp,
      });
      baseEntries = [synthesized, ...baseEntries];
    }

    const localRes = await markGameEntryPlayedLocal({
      entryId,
      gameEntries: baseEntries,
      operatorIdentity: operator,
    });

    if (!localRes.success) return localRes;

    setData((prev) => {
      const exists = (prev.gameEntries || []).some((e) => e.id === entryId);
      const updatedList = exists
        ? (prev.gameEntries || []).map((e) => (e.id === entryId ? localRes.entry : e))
        : [localRes.entry, ...(prev.gameEntries || [])];
      return {
        ...prev,
        gameEntries: updatedList,
      };
    });

    return localRes;
  };

  // Coordinator: Atomic Outcome Review ('won' | 'lost' | 'rejected')
  // Approving Win records win, increments approvedWins, doubles next entry cost, and awards XP ONCE.
  // Approving Loss records loss without changing approvedWins or next entry cost.
  const handleReviewGameAttempt = async ({ entryId, outcome, note = '', pointsOverride = null }) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) return { success: false, error: auth.error };

    const operator = auth.session?.operatorEmail || 'Coordinator';
    const isLegacyDerived = String(entryId || '').startsWith('legacy-');

    if (!isLegacyDerived) {
      const rpcRes = await dbService.reviewGameAttemptAtomic({
        entryId,
        outcome,
        note,
        pointsOverride,
        adminToken: auth.session?.token || null,
      });

      if (rpcRes?.handled && !rpcRes.success) {
        return { success: false, error: rpcRes.error || 'Could not finalize attempt outcome.' };
      }

      if (rpcRes?.handled && rpcRes.success) {
        const committedEntry = rpcRes.entry;
        const committedTx = rpcRes.transaction || null;
        const committedCoinTx = rpcRes.coinTransaction || null;
        const committedStats = rpcRes.stats || null;
        const newCoinBalance =
          rpcRes.newCoinBalance !== undefined && rpcRes.newCoinBalance !== null
            ? Number(rpcRes.newCoinBalance)
            : null;

        setData((prev) => {
          const nextEntries = committedEntry
            ? (prev.gameEntries || []).map((e) => (e.id === entryId ? { ...e, ...committedEntry } : e))
            : prev.gameEntries || [];

          const nextTxs =
            committedTx && !(prev.transactions || []).some((t) => t.id === committedTx.id || (t.idempotencyKey && t.idempotencyKey === committedTx.idempotencyKey))
              ? [...(prev.transactions || []), committedTx]
              : prev.transactions || [];

          const nextCoinTxs =
            committedCoinTx &&
            !(prev.coinTransactions || []).some(
              (t) =>
                t.id === committedCoinTx.id ||
                (t.idempotencyKey && t.idempotencyKey === committedCoinTx.idempotencyKey)
            )
              ? [committedCoinTx, ...(prev.coinTransactions || [])]
              : prev.coinTransactions || [];

          const targetParticipantId = committedEntry?.participantId || committedCoinTx?.participantId;
          const nextParticipants =
            !rpcRes.idempotent && committedCoinTx && targetParticipantId
              ? (prev.participants || []).map((p) =>
                  p.id === targetParticipantId
                    ? {
                        ...p,
                        coins:
                          newCoinBalance !== null
                            ? newCoinBalance
                            : Math.max(0, Number(p.coins || 0)) + Number(committedCoinTx.amountDelta || 0),
                      }
                    : p
                )
              : prev.participants || [];

          let nextStats = prev.participantGameStats || [];
          if (committedStats) {
            const idx = nextStats.findIndex(
              (s) => s.participantId === committedStats.participantId && s.gameId === committedStats.gameId
            );
            nextStats =
              idx >= 0
                ? nextStats.map((s, i) => (i === idx ? { ...s, ...committedStats } : s))
                : [...nextStats, committedStats];
          }

          return {
            ...prev,
            participants: nextParticipants,
            gameEntries: nextEntries,
            transactions: nextTxs,
            coinTransactions: nextCoinTxs,
            participantGameStats: nextStats,
          };
        });

        if (committedTx && !rpcRes.idempotent) {
          broadcastConfirmedScoreAward(committedTx);
        }

        return { ...rpcRes, success: true };
      }
    }

    const snapshot = dataRef.current || data;
    let baseEntries = snapshot.gameEntries || [];
    if (!baseEntries.some((e) => e.id === entryId) && isLegacyDerived) {
      const txId = entryId.replace(/^legacy-/, '');
      const tx = (snapshot.coinTransactions || []).find((t) => t.id === txId && t.type === 'game_entry');
      if (!tx) return { success: false, error: 'Game attempt record not found.' };
      baseEntries = [
        createGameEntryRecord({
          entryId,
          idempotencyKey: tx.idempotencyKey || null,
          participantId: tx.participantId,
          participantName: tx.participantName,
          gameId: tx.gameId,
          gameName: tx.gameName,
          coinTxId: tx.id,
          entryCost: Math.abs(Number(tx.amountDelta || 0)),
          registeredAt: tx.timestamp,
        }),
        ...baseEntries,
      ];
    }

    const localRes = await reviewGameAttemptLocal({
      entryId,
      outcome,
      note,
      pointsOverride,
      operatorIdentity: operator,
      gameEntries: baseEntries,
      games: snapshot.games || [],
      participantGameStats: snapshot.participantGameStats || [],
      participants: snapshot.participants || [],
      coinTransactions: snapshot.coinTransactions || [],
    });

    if (!localRes.success) return localRes;

    setData((prev) => {
      const exists = (prev.gameEntries || []).some((e) => e.id === entryId);
      const nextEntries = exists
        ? (prev.gameEntries || []).map((e) => (e.id === entryId ? localRes.entry : e))
        : [localRes.entry, ...(prev.gameEntries || [])];

      const nextTxs =
        localRes.transaction &&
        !(prev.transactions || []).some(
          (t) => t.id === localRes.transaction.id || (t.idempotencyKey && t.idempotencyKey === localRes.transaction.idempotencyKey)
        )
          ? [...(prev.transactions || []), localRes.transaction]
          : prev.transactions || [];

      const nextCoinTxs =
        localRes.coinTransaction &&
        !(prev.coinTransactions || []).some(
          (t) =>
            t.id === localRes.coinTransaction.id ||
            (t.idempotencyKey && t.idempotencyKey === localRes.coinTransaction.idempotencyKey)
        )
          ? [localRes.coinTransaction, ...(prev.coinTransactions || [])]
          : prev.coinTransactions || [];

      const nextParticipants =
        !localRes.idempotent && localRes.coinTransaction && localRes.entry?.participantId
          ? (prev.participants || []).map((p) =>
              p.id === localRes.entry.participantId
                ? {
                    ...p,
                    coins:
                      localRes.newCoinBalance !== null && localRes.newCoinBalance !== undefined
                        ? Number(localRes.newCoinBalance)
                        : Math.max(0, Number(p.coins || 0)) + Number(localRes.coinTransaction.amountDelta || 0),
                  }
                : p
            )
          : prev.participants || [];

      let nextStats = prev.participantGameStats || [];
      if (localRes.stats) {
        const idx = nextStats.findIndex(
          (s) => s.participantId === localRes.stats.participantId && s.gameId === localRes.stats.gameId
        );
        nextStats =
          idx >= 0
            ? nextStats.map((s, i) => (i === idx ? { ...s, ...localRes.stats } : s))
            : [...nextStats, localRes.stats];
      }

      return {
        ...prev,
        participants: nextParticipants,
        gameEntries: nextEntries,
        transactions: nextTxs,
        coinTransactions: nextCoinTxs,
        participantGameStats: nextStats,
      };
    });

    if (localRes.transaction && !localRes.idempotent) {
      broadcastConfirmedScoreAward(localRes.transaction);
    }

    return localRes;
  };

  const handleRemoveParticipant = async (participantId) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) return { success: false, error: auth.error };

    const res = await dbService.deleteParticipant(participantId, auth.session?.token || null);
    if (res && res.success === false) {
      return { success: false, error: res.error || 'Failed to delete participant.' };
    }

    setData((prev) => ({
      ...prev,
      participants: (prev.participants || []).filter((p) => p.id !== participantId),
      participantGameStats: (prev.participantGameStats || []).filter((s) => s.participantId !== participantId),
      gameEntries: (prev.gameEntries || []).filter((e) => e.participantId !== participantId),
      transactions: (prev.transactions || []).filter((tx) => tx.participantId !== participantId),
      coinTransactions: (prev.coinTransactions || []).filter((tx) => tx.participantId !== participantId),
      registrationCodes: (prev.registrationCodes || []).map((c) =>
        c.redeemedByParticipantId === participantId
          ? { ...c, redeemedByParticipantId: null, redeemedByName: '[deleted]' }
          : c
      ),
    }));
    return { success: true, deleted: res?.deleted || null };
  };

  // Coordinator: Permanently delete a redeemed registration code directly from Code Management
  const handleDeleteRedeemedCode = async (codeId) => {
    const auth = await requireAuthorizedCoordinator();
    if (!auth.ok) return { success: false, error: auth.error };

    const snapshot = dataRef.current || data;
    const target = (snapshot.registrationCodes || []).find((c) => c.id === codeId);
    if (!target) return { success: false, error: 'Registration code not found.' };
    if (target.status !== 'redeemed') {
      return { success: false, error: 'Only redeemed codes can be deleted. Revoke unused codes instead.' };
    }

    const rpcRes = await dbService.deleteRedeemedCodeByAdminAtomic({
      codeId,
      adminToken: auth.session?.token || null,
    });
    if (rpcRes?.handled && !rpcRes.success) {
      return { success: false, error: rpcRes.error || 'Failed to delete redeemed code.' };
    }

    setData((prev) => ({
      ...prev,
      registrationCodes: (prev.registrationCodes || []).filter((c) => c.id !== codeId),
    }));
    return { success: true };
  };

  return (
    <ErrorBoundary>
      <BrowserRouter>
        {/* Single persistent 3D Minecraft World across all routes (zero re-mounts!) */}
        <PersistentWorldLayer
          warpActive={worldWarp}
          worldMode={worldMode}
          resetSignal={resetCamSignal}
          moveVectorRef={moveVectorRef}
        />

        <Routes>
          <Route
            path="/"
            element={
              <WelcomeHomepage
                soundEnabled={soundEnabled}
                setSoundEnabled={setSoundEnabled}
                triggerCelebration={triggerCelebration}
                onWarpChange={setWorldWarp}
                worldMode={worldMode}
                onWorldModeChange={handleWorldModeChange}
                onResetCamera={() => setResetCamSignal((n) => n + 1)}
                moveVectorRef={moveVectorRef}
              />
            }
          />

          <Route path="/select-portal" element={<PortalSelectPage />} />
          <Route path="/auth/callback" element={<Navigate to="/participant" replace />} />

          <Route
            path="/participant/*"
            element={
              <ParticipantPortal
                data={data}
                leaderboard={leaderboard}
                onRegisterParticipant={handleRegisterParticipant}
                onRegisterWithCode={handleRegisterWithCode}
                onJoinGame={handleJoinGame}
                onUpdateAvatar={handleUpdateParticipantAvatar}
                triggerCelebration={triggerCelebration}
                soundEnabled={soundEnabled}
                setSoundEnabled={setSoundEnabled}
              />
            }
          />

          <Route
            path="/admin/*"
            element={
              <AdminPortal
                data={data}
                leaderboard={leaderboard}
                onSaveGame={handleSaveGame}
                onDeleteGame={handleDeleteGame}
                onToggleGameActive={handleToggleGameActive}
                onAwardScore={handleAwardScore}
                onRollbackTransaction={handleRollbackTransaction}
                onAddParticipant={handleRegisterParticipant}
                onRemoveParticipant={handleRemoveParticipant}
                onUpdateStartingCoins={handleUpdateStartingCoins}
                onAdjustParticipantCoins={handleAdjustParticipantCoins}
                onGenerateRegistrationCode={handleGenerateRegistrationCode}
                onRevokeRegistrationCode={handleRevokeRegistrationCode}
                onDeleteRedeemedCode={handleDeleteRedeemedCode}
                onMarkGameEntryPlayed={handleMarkGameEntryPlayed}
                onReviewGameAttempt={handleReviewGameAttempt}
                onJoinGame={handleJoinGame}
                triggerCelebration={triggerCelebration}
              />
            }
          />

          <Route path="/leaderboard" element={<LeaderboardPage />} />
          <Route path="/schedule" element={<SchedulePage />} />
          <Route path="/rules" element={<RulesPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
