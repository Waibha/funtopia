import React, { useState, useMemo } from 'react';
import {
  History,
  Search,
  CheckCircle2,
  Clock,
  Gamepad2,
  AlertTriangle,
  ShieldCheck,
  Filter,
  Trophy,
  XCircle,
  Flag,
  Lock,
} from 'lucide-react';
import { soundFx } from '../../utilities/soundFx';
import MinecraftEmblem from '../minecraft/MinecraftEmblem';
import {
  buildMergedGameHistory,
  GAME_ENTRY_STATUS,
  GAME_ENTRY_OUTCOME,
  getParticipantGameSummary,
} from '../../services/api/gameHistoryService';
import {
  buildParticipantDisplayMap,
  matchesParticipantSearch,
} from '../../utilities/participantDisplay';

export default function GameHistoryManager({
  data,
  onReviewGameAttempt,
  onMarkGameEntryPlayed,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [gameFilter, setGameFilter] = useState('all');
  const [outcomeFilter, setOutcomeFilter] = useState('all'); // 'all' | 'pending' | 'won' | 'lost' | 'rejected'
  const [processingKey, setProcessingKey] = useState(null);
  const [errorBanner, setErrorBanner] = useState('');
  const [successBanner, setSuccessBanner] = useState('');

  const participants = data.participants || [];
  const games = data.games || [];

  const participantById = useMemo(() => {
    const m = new Map();
    for (const p of participants) {
      if (p?.id) m.set(p.id, p);
    }
    return m;
  }, [participants]);

  const gameById = useMemo(() => {
    const m = new Map();
    for (const g of games) {
      if (g?.id) m.set(g.id, g);
    }
    return m;
  }, [games]);

  const participantDisplayMap = useMemo(
    () => buildParticipantDisplayMap(participants),
    [participants]
  );

  const allEntries = useMemo(
    () => buildMergedGameHistory(data.gameEntries || [], data.coinTransactions || []),
    [data.gameEntries, data.coinTransactions]
  );

  const gameOptions = useMemo(() => {
    const map = new Map();
    for (const g of games) {
      if (g?.id) map.set(g.id, g.name);
    }
    for (const e of allEntries) {
      if (e?.gameId && !map.has(e.gameId)) {
        map.set(e.gameId, e.gameName || e.gameId);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [games, allEntries]);

  const counts = useMemo(() => {
    let pending = 0;
    let won = 0;
    let lost = 0;
    let rejected = 0;
    for (const e of allEntries) {
      const outcome = e.outcome || GAME_ENTRY_OUTCOME.PENDING;
      if (outcome === GAME_ENTRY_OUTCOME.WON || e.status === GAME_ENTRY_STATUS.APPROVED_WON) won += 1;
      else if (outcome === GAME_ENTRY_OUTCOME.LOST || e.status === GAME_ENTRY_STATUS.APPROVED_LOST) lost += 1;
      else if (outcome === GAME_ENTRY_OUTCOME.REJECTED || e.status === GAME_ENTRY_STATUS.NEEDS_REVIEW) rejected += 1;
      else pending += 1;
    }
    return { total: allEntries.length, pending, won, lost, rejected };
  }, [allEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (gameFilter !== 'all' && entry.gameId !== gameFilter) return false;
      const effectiveOutcome = entry.outcome || GAME_ENTRY_OUTCOME.PENDING;
      if (outcomeFilter !== 'all' && effectiveOutcome !== outcomeFilter) return false;
      if (!q) return true;

      const participant = participantById.get(entry.participantId);
      if (participant && matchesParticipantSearch(participant, q, participantDisplayMap)) {
        return true;
      }

      const hay = [
        entry.id,
        entry.participantId,
        entry.participantName,
        entry.gameName,
        entry.reviewedBy,
        entry.markedBy,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allEntries, gameFilter, outcomeFilter, searchQuery, participantById, participantDisplayMap]);

  const handleReviewAction = async (entry, outcome) => {
    const lockKey = `${entry.id}:${outcome}`;
    if (processingKey) return;

    setErrorBanner('');
    setSuccessBanner('');
    setProcessingKey(lockKey);
    soundFx.play('click');

    try {
      let res;
      if (typeof onReviewGameAttempt === 'function') {
        res = await onReviewGameAttempt({ entryId: entry.id, outcome });
      } else if (typeof onMarkGameEntryPlayed === 'function') {
        res = await onMarkGameEntryPlayed(entry.id);
      } else {
        setErrorBanner('Review handler unavailable.');
        return;
      }

      if (!res?.success) {
        soundFx.play('scoreDown');
        setErrorBanner(res?.error || 'Could not finalize attempt outcome.');
        return;
      }

      if (outcome === GAME_ENTRY_OUTCOME.WON) {
        soundFx.play('scoreUp');
        const refunded = Math.max(0, Number(res?.entry?.coinRefundAmount ?? 0));
        setSuccessBanner(
          `Approved WIN for ${entry.participantName} in ${entry.gameName} (Attempt #${entry.attemptNumber || 1}). Game points awarded, next entry cost doubled${refunded > 0 ? `, and +${refunded} Coins refunded automatically.` : '.'}`
        );
      } else if (outcome === GAME_ENTRY_OUTCOME.LOST) {
        soundFx.play('coin');
        setSuccessBanner(
          `Recorded LOSS for ${entry.participantName} in ${entry.gameName} (Attempt #${entry.attemptNumber || 1}). Next entry cost stays unchanged.`
        );
      } else {
        soundFx.play('scoreDown');
        setSuccessBanner(`Marked ${entry.gameName} Attempt #${entry.attemptNumber || 1} as Needs Review.`);
      }
    } finally {
      setProcessingKey(null);
    }
  };

  return (
    <div className="py-4 space-y-6 max-w-7xl mx-auto select-none">
      {/* Header Banner */}
      <div className="mc-panel-obsidian p-6 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <History className="w-5 h-5 text-[#6CC349]" />
            <h1 className="font-mc font-bold text-2xl sm:text-4xl text-[#FFD038] mc-title-gold">
              GAME HISTORY &amp; APPROVALS
            </h1>
          </div>
          <p className="text-[#E6DFCE] font-mono text-xs sm:text-sm font-medium">
            Review every participant game attempt, approve Wins (doubles next cost + awards XP once) or Losses (preserves cost &amp; history), and audit outcomes.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center font-mono text-xs shrink-0">
          <div className="bg-[#1B1815] border-2 border-[#FFD038] px-3 py-2">
            <span className="text-[10px] text-[#FFD038] font-bold block">PENDING</span>
            <span className="font-pixel text-base text-white font-bold">{counts.pending}</span>
          </div>
          <div className="bg-[#1B1815] border-2 border-[#3C8527] px-3 py-2">
            <span className="text-[10px] text-[#8DF065] font-bold block">WON</span>
            <span className="font-pixel text-base text-white font-bold">{counts.won}</span>
          </div>
          <div className="bg-[#1B1815] border-2 border-[#DF302B] px-3 py-2">
            <span className="text-[10px] text-[#FF8C87] font-bold block">LOST</span>
            <span className="font-pixel text-base text-white font-bold">{counts.lost}</span>
          </div>
          <div className="bg-[#1B1815] border-2 border-[#555555] px-3 py-2">
            <span className="text-[10px] text-[#D6CFC2] font-bold block">TOTAL</span>
            <span className="font-pixel text-base text-white font-bold">{counts.total}</span>
          </div>
        </div>
      </div>

      {errorBanner && (
        <div className="p-4 bg-[#FADBD8] border-3 border-[#8F1916] text-[#8F1916] font-mono text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{errorBanner}</span>
        </div>
      )}

      {successBanner && (
        <div className="p-4 bg-[#E2F3D9] border-3 border-[#2D681B] text-[#1E4D12] font-mono text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{successBanner}</span>
        </div>
      )}

      {/* Search & Filters */}
      <div className="mc-panel-inventory p-5 space-y-4 font-mono text-xs">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search first/last/full name (#001), or Participant ID..."
              className="w-full pl-9 pr-3 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold focus:outline-none focus:bg-white focus:border-[#3C8527]"
            />
          </div>

          <div className="md:col-span-4 relative">
            <Filter className="w-4 h-4 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={gameFilter}
              onChange={(e) => setGameFilter(e.target.value)}
              className="w-full pl-9 pr-3 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold focus:outline-none focus:bg-white focus:border-[#3C8527]"
            >
              <option value="all">All Games ({gameOptions.length})</option>
              {gameOptions.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2 text-right font-bold text-[#373737]">
            Showing {filteredEntries.length} of {allEntries.length}
          </div>
        </div>

        {/* Outcome Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap gap-2 font-pixel text-[10px]">
            {[
              { id: 'all', label: `ALL (${counts.total})` },
              { id: GAME_ENTRY_OUTCOME.PENDING, label: `PENDING (${counts.pending})` },
              { id: GAME_ENTRY_OUTCOME.WON, label: `WON (${counts.won})` },
              { id: GAME_ENTRY_OUTCOME.LOST, label: `LOST (${counts.lost})` },
              { id: GAME_ENTRY_OUTCOME.REJECTED, label: `NEEDS REVIEW (${counts.rejected})` },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => {
                  soundFx.play('click');
                  setOutcomeFilter(pill.id);
                }}
                className={`px-3 py-1.5 border-2 font-bold transition-colors ${
                  outcomeFilter === pill.id
                    ? 'bg-[#141210] text-[#FFD038] border-[#FFD038]'
                    : 'bg-[#E8E8E8] text-[#141210] border-[#373737] hover:bg-white'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="text-[11px] font-mono font-bold text-[#1E4D12] bg-[#E2F3D9] border border-[#2D681B] px-3 py-1 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Finalized Won/Lost outcomes lock against duplicate rewards</span>
          </div>
        </div>
      </div>

      {/* Attempts List */}
      <div className="mc-panel-inventory p-5 sm:p-6">
        <div className="space-y-3">
          {filteredEntries.map((entry) => {
            const participant = participantById.get(entry.participantId);
            const game = gameById.get(entry.gameId) || { id: entry.gameId, name: entry.gameName, cost: entry.entryCost };
            const summary = getParticipantGameSummary({
              participantId: entry.participantId,
              game,
              gameEntries: allEntries,
              participantGameStats: data.participantGameStats || [],
            });

            const displayMeta = participantDisplayMap.get(entry.participantId);
            const displayName = displayMeta?.displayName || entry.participantName || 'Unknown Player';
            const uniqueCode = displayMeta?.uniqueCode || participant?.usn || entry.participantId;

            const outcome = entry.outcome || GAME_ENTRY_OUTCOME.PENDING;
            const isWon = outcome === GAME_ENTRY_OUTCOME.WON;
            const isLost = outcome === GAME_ENTRY_OUTCOME.LOST;
            const isRejected = outcome === GAME_ENTRY_OUTCOME.REJECTED;
            const isFinalized = isWon || isLost;
            const priorAttemptsCount = Math.max(0, (entry.attemptNumber || 1) - 1);

            return (
              <div
                key={entry.id}
                className={`p-4 border-2 flex flex-col xl:flex-row xl:items-center justify-between gap-4 transition-colors ${
                  isWon
                    ? 'bg-[#E9F6E3] border-[#2D681B]'
                    : isLost
                    ? 'bg-[#FBEAEA] border-[#A93226]'
                    : isRejected
                    ? 'bg-[#FFF3E0] border-[#D35400]'
                    : 'bg-[#FFFDF3] border-[#C98A10]'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-12 h-12 mc-slot p-1.5 flex items-center justify-center shrink-0">
                    <MinecraftEmblem value={participant?.avatar} className="w-full h-full" />
                  </div>

                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-mc font-bold text-base text-[#141210]">
                        {displayName}
                      </h3>
                      {displayMeta?.isDuplicateName && (
                        <span className="px-2 py-0.5 bg-[#FFD038] border border-[#141210] text-[#141210] font-pixel text-[9px] font-bold">
                          DUPLICATE {displayMeta.disambiguator}
                        </span>
                      )}
                      <span className="px-2 py-0.5 bg-[#141210] text-[#FFD038] font-mono text-[10px] font-bold">
                        ID: {uniqueCode}
                      </span>
                      <span className="px-2 py-0.5 bg-[#373737] text-white font-pixel text-[9px] font-bold">
                        ATTEMPT #{entry.attemptNumber || 1}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono font-bold text-[#373737]">
                      <span className="flex items-center gap-1 text-[#141210]">
                        <Gamepad2 className="w-3.5 h-3.5 text-[#3C8527]" />
                        {entry.gameName || game.name}
                      </span>
                      <span>Paid: {entry.entryCost ?? game.cost ?? 0} Coins</span>
                      <span>
                        Win Refund:{' '}
                        {isWon
                          ? `+${Math.max(0, Number(entry.coinRefundAmount || 0))} Coins Credited`
                          : isLost || isRejected
                          ? '0 Coins'
                          : `+${Math.max(0, Number(game.defaultCoinRefund || 0))} Coins on Win`}
                      </span>
                      <span>Prev Attempts: {priorAttemptsCount}</span>
                      <span>
                        Wins: {summary.approvedWins} • Next Entry: {summary.currentEntryCost} Coins
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-[#4A4A4A] font-bold">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Started: {entry.registeredAt ? new Date(entry.registeredAt).toLocaleString() : 'N/A'}
                      </span>
                      {(entry.reviewedAt || entry.playedAt) && (
                        <span className="text-[#141210]">
                          Reviewed: {new Date(entry.reviewedAt || entry.playedAt).toLocaleString()} by{' '}
                          {entry.reviewedBy || entry.markedBy || 'Coordinator'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right Controls: Outcome Status + Coordinator Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0 self-end xl:self-center">
                  <span
                    className={`px-3 py-1.5 border-2 font-pixel text-[10px] font-bold uppercase flex items-center gap-1.5 ${
                      isWon
                        ? 'bg-[#3C8527] text-white border-[#141210]'
                        : isLost
                        ? 'bg-[#DF302B] text-white border-[#141210]'
                        : isRejected
                        ? 'bg-[#E57A25] text-[#141210] border-[#141210]'
                        : 'bg-[#FFF3A8] text-[#7D4E00] border-[#C98A10]'
                    }`}
                  >
                    {!isFinalized && !isRejected && <span className="w-2 h-2 bg-[#C98A10] animate-ping" />}
                    {isWon
                      ? 'APPROVED — WON'
                      : isLost
                      ? 'APPROVED — LOST'
                      : isRejected
                      ? 'NEEDS REVIEW'
                      : 'AWAITING APPROVAL'}
                  </span>

                  {isFinalized ? (
                    <span className="px-2.5 py-1.5 bg-[#E8E8E8] border-2 border-[#373737] text-[#373737] font-mono text-[10px] font-bold flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      LOCKED
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(processingKey)}
                        onClick={() => handleReviewAction(entry, GAME_ENTRY_OUTCOME.WON)}
                        className="mc-btn-green py-2 px-3 text-[10px] font-pixel font-bold flex items-center gap-1"
                        title="Approve Win: records win, doubles next cost & awards game points"
                      >
                        <Trophy className="w-3.5 h-3.5 text-[#FFD038]" />
                        <span>{processingKey === `${entry.id}:won` ? 'SAVING...' : 'APPROVE WON'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(processingKey)}
                        onClick={() => handleReviewAction(entry, GAME_ENTRY_OUTCOME.LOST)}
                        className="mc-btn-red py-2 px-3 text-[10px] font-pixel font-bold flex items-center gap-1"
                        title="Approve Loss: preserves history without increasing next cost"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{processingKey === `${entry.id}:lost` ? 'SAVING...' : 'APPROVE LOST'}</span>
                      </button>

                      {!isRejected && (
                        <button
                          type="button"
                          disabled={Boolean(processingKey)}
                          onClick={() => handleReviewAction(entry, GAME_ENTRY_OUTCOME.REJECTED)}
                          className="mc-btn-stone py-2 px-2.5 text-[10px] font-pixel font-bold flex items-center gap-1"
                          title="Flag attempt as Needs Review"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          <span>REVIEW</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}

          {filteredEntries.length === 0 && (
            <div className="text-center py-16 bg-[#E8E8E8] border-2 border-dashed border-[#555555] text-[#4A4A4A] font-mono text-xs font-bold">
              <History className="w-8 h-8 mx-auto text-[#555555] mb-2 opacity-60" />
              {allEntries.length === 0
                ? 'No game attempts recorded yet. Attempts appear automatically whenever participants enter a challenge.'
                : 'No game attempts match your current search or filters.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
