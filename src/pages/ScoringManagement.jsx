import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Coins,
  RotateCcw,
  Search,
  Check,
  ChevronDown,
  Gamepad2,
  CheckCircle2,
} from 'lucide-react';
import { soundFx } from '../utilities/soundFx';
import MinecraftBlockIcon from '../components/minecraft/MinecraftBlockIcon';
import MinecraftEmblem from '../components/minecraft/MinecraftEmblem';
import { generateIdempotencyKey } from '../services/api/concurrencyEngine';
import {
  buildParticipantDisplayMap,
  matchesParticipantSearch,
} from '../utilities/participantDisplay';

export default function ScoringManagement({
  data,
  onAwardScore,
  onRollbackTransaction,
  quickParticipantId = null,
  operatorIdentity = 'Coordinator',
}) {
  const [selectedParticipantId, setSelectedParticipantId] = useState(
    quickParticipantId || (data.participants[0]?.id || '')
  );
  const [selectedGameId, setSelectedGameId] = useState(data.games[0]?.id || '');

  const [participantSearch, setParticipantSearch] = useState('');
  const [isParticipantDropdownOpen, setIsParticipantDropdownOpen] = useState(false);

  const [gameSearch, setGameSearch] = useState('');
  const [isGameDropdownOpen, setIsGameDropdownOpen] = useState(false);

  const [pointsDelta, setPointsDelta] = useState(() => {
    const initialGame = data.games[0];
    if (initialGame && initialGame.defaultPoints !== undefined && initialGame.defaultPoints !== null && initialGame.defaultPoints !== '') {
      return Number(initialGame.defaultPoints);
    }
    return '';
  });
  const [note, setNote] = useState('');
  const [isDeduction, setIsDeduction] = useState(false);
  const [recentSuccessBanner, setRecentSuccessBanner] = useState(null);
  const [errorBanner, setErrorBanner] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterParticipant, setFilterParticipant] = useState('all');

  const participantRef = useRef(null);
  const gameRef = useRef(null);

  useEffect(() => {
    if (!selectedGameId) {
      setPointsDelta('');
      return;
    }
    const game = data.games.find((g) => g.id === selectedGameId);
    if (game && game.defaultPoints !== undefined && game.defaultPoints !== null && game.defaultPoints !== '') {
      setPointsDelta(Number(game.defaultPoints));
    } else {
      setPointsDelta('');
    }
  }, [selectedGameId, data.games]);

  useEffect(() => {
    function handleClickOutside(event) {
      if (participantRef.current && !participantRef.current.contains(event.target)) {
        setIsParticipantDropdownOpen(false);
      }
      if (gameRef.current && !gameRef.current.contains(event.target)) {
        setIsGameDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (quickParticipantId) {
      setSelectedParticipantId(quickParticipantId);
    }
  }, [quickParticipantId]);

  useEffect(() => {
    if (data.participants.length > 0 && !data.participants.some((p) => p.id === selectedParticipantId)) {
      setSelectedParticipantId(data.participants[0].id);
    }
    if (data.games.length > 0 && !data.games.some((g) => g.id === selectedGameId)) {
      setSelectedGameId(data.games[0].id);
    }
  }, [data.participants, data.games, selectedParticipantId, selectedGameId]);

  const participantDisplayMap = useMemo(
    () => buildParticipantDisplayMap(data.participants || []),
    [data.participants]
  );

  const filteredParticipants = useMemo(() => {
    const q = participantSearch.trim();
    if (!q) return data.participants;
    return data.participants.filter((p) =>
      matchesParticipantSearch(p, q, participantDisplayMap)
    );
  }, [data.participants, participantSearch, participantDisplayMap]);

  const filteredGames = useMemo(() => {
    const q = gameSearch.toLowerCase().trim();
    if (!q) return data.games;
    return data.games.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        (g.description && g.description.toLowerCase().includes(q))
    );
  }, [data.games, gameSearch]);

  const selectedParticipant = data.participants.find((p) => p.id === selectedParticipantId) || data.participants[0];
  const selectedGame = data.games.find((g) => g.id === selectedGameId) || data.games[0];

  const currentScoreForGame = useMemo(() => {
    if (!selectedParticipant || !selectedGame) return 0;
    return (data.transactions || [])
      .filter((tx) => tx.participantId === selectedParticipant.id && tx.gameId === selectedGame.id)
      .reduce((sum, tx) => sum + Number(tx.pointsDelta || 0), 0);
  }, [data.transactions, selectedParticipant, selectedGame]);

  const totalScoreForParticipant = useMemo(() => {
    if (!selectedParticipant) return 0;
    return (data.transactions || [])
      .filter((tx) => tx.participantId === selectedParticipant.id)
      .reduce((sum, tx) => sum + Number(tx.pointsDelta || 0), 0);
  }, [data.transactions, selectedParticipant]);

  const quickPills = [10, 25, 50, 100, 250, 500];

  const handleScoreSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorBanner(null);

    if (!selectedParticipant || !selectedGame) {
      setErrorBanner('Please select both a participant and a game.');
      return;
    }

    const numericDelta = Number(pointsDelta);
    if (!Number.isInteger(numericDelta) || numericDelta < 1 || numericDelta > 10000) {
      setErrorBanner('Please enter a valid positive whole XP amount between 1 and 10000.');
      return;
    }

    const finalDelta = Math.abs(numericDelta);
    const idempotencyKey = generateIdempotencyKey('score');
    const tx = {
      id: `tx-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      idempotencyKey,
      competitionId: data.activeCompetition?.id || 'arena-x-championship',
      participantId: selectedParticipant.id,
      gameId: selectedGame.id,
      pointsDelta: finalDelta,
      note: note.trim() || `XP award for ${selectedGame.name}`,
      timestamp: new Date().toISOString(),
      admin: operatorIdentity || 'Coordinator',
    };

    setIsSubmitting(true);
    try {
      const res = await onAwardScore(tx);
      if (res && res.success === false) {
        soundFx.play('scoreDown');
        setErrorBanner(res.error || 'Score transaction rejected.');
        return;
      }

      if (finalDelta > 0) soundFx.play('scoreUp');
      else soundFx.play('scoreDown');

      const updatedGameScore = currentScoreForGame + (res?.idempotent ? 0 : finalDelta);
      setRecentSuccessBanner({
        participantName: selectedParticipant.name,
        gameName: selectedGame.name,
        delta: finalDelta,
        newGameScore: updatedGameScore,
        operator: tx.admin,
        idempotent: Boolean(res?.idempotent),
        timestamp: Date.now(),
      });

      setNote('');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRollback = async (txId) => {
    soundFx.play('coin');
    if (window.confirm('Revert and undo this score transaction?')) {
      await onRollbackTransaction(txId, operatorIdentity);
    }
  };

  const filteredTransactions = (data.transactions || [])
    .filter((tx) => {
      const participant = data.participants.find((p) => p.id === tx.participantId);
      const game = data.games.find((g) => g.id === tx.gameId);
      const noteStr = tx.note || tx.reason || '';

      const matchesSearch =
        noteStr.toLowerCase().includes(searchQuery.toLowerCase()) ||
        participant?.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        game?.name.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesParticipant = filterParticipant === 'all' || tx.participantId === filterParticipant;

      return matchesSearch && matchesParticipant;
    })
    .slice()
    .reverse();

  return (
    <div className="py-4 space-y-8 max-w-7xl mx-auto font-sans">
      {/* Header */}
      <div className="mc-panel-obsidian p-6">
        <div className="flex items-center gap-2 mb-1">
          <MinecraftBlockIcon type="emerald" className="w-6 h-6" />
          <h1 className="font-mc font-bold text-2xl sm:text-4xl text-[#FFD038] mc-title-gold">
            AWARD XP &amp; VERIFIED LEDGER
          </h1>
        </div>
        <p className="text-[#E6DFCE] font-mono text-xs sm:text-sm font-medium">
          Searchable coordinator workflow: select a registered player, choose an event, inspect current XP, and commit verified awards.
        </p>
      </div>

      {/* Error Notification Banner */}
      {errorBanner && (
        <div className="bg-[#DF302B] border-4 border-[#141210] text-white p-4 shadow-pixel flex items-center justify-between gap-3">
          <div className="font-mono text-xs font-bold">{errorBanner}</div>
          <button
            onClick={() => setErrorBanner(null)}
            className="mc-btn-stone py-1 px-2.5 text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Success Notification Banner */}
      {recentSuccessBanner && (
        <div className="bg-[#3C8527] border-4 border-[#141210] text-white p-4 shadow-pixel flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-[#FFD038] shrink-0" />
            <div className="font-mono text-xs">
              <span className="font-bold text-sm block text-[#FFD038]">
                ✓ {recentSuccessBanner.idempotent ? 'DUPLICATE RETRY PREVENTED' : 'XP COMMITTED BY ' + (recentSuccessBanner.operator || 'COORDINATOR')}
              </span>
              <span>
                +{recentSuccessBanner.delta} XP recorded for{' '}
                <strong className="underline">{recentSuccessBanner.participantName}</strong> in {recentSuccessBanner.gameName}. New Game XP:{' '}
                <strong>{recentSuccessBanner.newGameScore} XP</strong>.
              </span>
            </div>
          </div>
          <button
            onClick={() => setRecentSuccessBanner(null)}
            className="mc-btn-stone py-1 px-2.5 text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* LEFT PANEL: SCORING DISPATCH */}
        <div className="lg:col-span-5 mc-panel-inventory p-6 flex flex-col justify-between">
          <div className="space-y-6">
            <div className="border-b-3 border-[#373737] pb-3 flex items-center justify-between">
              <div>
                <span className="font-pixel text-xs text-[#141210] font-bold uppercase tracking-wider">
                  XP DISPATCH WORKFLOW
                </span>
                <p className="text-[11px] font-mono text-[#4A4A4A] font-bold">
                  Select Player → Game → XP → Commit (Undo available in ledger)
                </p>
              </div>

              <span className="px-3 py-1 font-pixel text-[10px] font-bold bg-[#3C8527] text-white border-2 border-[#141210]">
                AWARD XP (+)
              </span>
            </div>

            <form onSubmit={handleScoreSubmit} className="space-y-5 text-xs font-mono">
              {/* STEP 1: PARTICIPANT */}
              <div ref={participantRef} className="relative">
                <label className="block text-[#141210] mb-1 font-bold uppercase tracking-wider text-[11px]">
                  STEP 1: SELECT PARTICIPANT ({data.participants.length} REGISTERED)
                </label>

                <div
                  onClick={() => {
                    soundFx.play('click');
                    setIsParticipantDropdownOpen((prev) => !prev);
                  }}
                  className="w-full px-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] flex items-center justify-between cursor-pointer hover:bg-white transition-colors"
                >
                  {selectedParticipant ? (
                    <div className="flex items-center gap-2.5 truncate">
                      <div className="w-8 h-8 mc-slot p-1 flex items-center justify-center shrink-0">
                        <MinecraftEmblem value={selectedParticipant.avatar} className="w-full h-full text-base" />
                      </div>
                      <div className="truncate text-left">
                        <span className="font-mc font-bold text-sm text-[#141210] block leading-tight truncate">
                          {participantDisplayMap.get(selectedParticipant.id)?.displayName || selectedParticipant.name}
                        </span>
                        <span className="text-[10px] text-[#4A4A4A] truncate block font-bold">
                          ID: {selectedParticipant.usn || selectedParticipant.email || selectedParticipant.id}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <span className="text-[#4A4A4A] font-bold">Select a registered participant...</span>
                  )}
                  <ChevronDown className={`w-4 h-4 text-[#141210] transition-transform ${isParticipantDropdownOpen ? 'rotate-180' : ''}`} />
                </div>

                {isParticipantDropdownOpen && (
                  <div className="absolute z-50 left-0 right-0 mt-1 bg-[#E8E8E8] border-3 border-[#141210] shadow-pixel-xl p-2 max-h-64 overflow-y-auto">
                    <div className="sticky top-0 bg-[#E8E8E8] pb-2 border-b-2 border-[#373737]">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[#555555] absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          autoFocus
                          value={participantSearch}
                          onChange={(e) => setParticipantSearch(e.target.value)}
                          placeholder="Search participant name or USN..."
                          className="w-full pl-8 pr-3 py-1.5 bg-white border-2 border-[#373737] text-xs font-mono font-bold text-[#141210] focus:outline-none focus:border-[#3C8527]"
                        />
                      </div>
                    </div>

                    <div className="mt-1 space-y-1">
                      {filteredParticipants.map((p) => {
                        const isSelected = p.id === selectedParticipantId;
                        return (
                          <div
                            key={p.id}
                            onClick={() => {
                              soundFx.play('click');
                              setSelectedParticipantId(p.id);
                              setIsParticipantDropdownOpen(false);
                              setParticipantSearch('');
                            }}
                            className={`p-2 flex items-center justify-between cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-[#FFD038] text-[#141210] border-2 border-[#141210] font-bold'
                                : 'hover:bg-white text-[#141210]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 truncate">
                              <div className="w-7 h-7 mc-slot p-0.5 flex items-center justify-center shrink-0">
                                <MinecraftEmblem value={p.avatar} className="w-full h-full text-base" />
                              </div>
                              <div className="truncate">
                                <div className="font-mc font-bold text-xs truncate">
                                  {participantDisplayMap.get(p.id)?.displayName || p.name}
                                </div>
                                <div className="text-[10px] text-[#4A4A4A] truncate font-semibold">
                                  ID: {p.usn || p.email || p.id}
                                </div>
                              </div>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-[#141210] shrink-0" />}
                          </div>
                        );
                      })}

                      {filteredParticipants.length === 0 && (
                        <div className="p-3 text-center text-[#4A4A4A] font-mono text-xs">
                          No matching participants found.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* STEP 2: GAME */}
              <div ref={gameRef} className="relative">
                <label className="block text-[#141210] mb-1 font-bold uppercase tracking-wider text-[11px]">
                  STEP 2: SELECT GAME ({data.games.length} CONFIGURED)
                </label>

                <div
                  onClick={() => {
                    soundFx.play('click');
                    setIsGameDropdownOpen((prev) => !prev);
                  }}
                  className="w-full px-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] flex items-center justify-between cursor-pointer hover:bg-white transition-colors"
                >
                  {selectedGame ? (
                    <div className="flex items-center gap-2.5 truncate">
                      <Gamepad2 className="w-5 h-5 text-[#2D681B] shrink-0" />
                      <div className="truncate text-left">
                        <span className="font-mc font-bold text-sm text-[#141210] block leading-tight truncate">
                          {selectedGame.name}
                        </span>
                        <span className="text-[10px] text-[#4A4A4A] truncate block font-bold">
                          Entry Cost: {selectedGame.cost || 0} Coins
                        </span>
                      </div>
                    </div>
                  ) : (
                    <span className="text-[#4A4A4A] font-bold">Select a game...</span>
                  )}
                  <ChevronDown className={`w-4 h-4 text-[#141210] transition-transform ${isGameDropdownOpen ? 'rotate-180' : ''}`} />
                </div>

                {isGameDropdownOpen && (
                  <div className="absolute z-50 left-0 right-0 mt-1 bg-[#E8E8E8] border-3 border-[#141210] shadow-pixel-xl p-2 max-h-64 overflow-y-auto">
                    <div className="sticky top-0 bg-[#E8E8E8] pb-2 border-b-2 border-[#373737]">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[#555555] absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          autoFocus
                          value={gameSearch}
                          onChange={(e) => setGameSearch(e.target.value)}
                          placeholder="Search game name..."
                          className="w-full pl-8 pr-3 py-1.5 bg-white border-2 border-[#373737] text-xs font-mono font-bold text-[#141210] focus:outline-none focus:border-[#3C8527]"
                        />
                      </div>
                    </div>

                    <div className="mt-1 space-y-1">
                      {filteredGames.map((g) => {
                        const isSelected = g.id === selectedGameId;
                        return (
                          <div
                            key={g.id}
                            onClick={() => {
                              soundFx.play('click');
                              setSelectedGameId(g.id);
                              if (g.defaultPoints !== undefined && g.defaultPoints !== null && g.defaultPoints !== '') {
                                setPointsDelta(Number(g.defaultPoints));
                              } else {
                                setPointsDelta('');
                              }
                              setIsGameDropdownOpen(false);
                              setGameSearch('');
                            }}
                            className={`p-2 flex items-center justify-between cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-[#FFD038] text-[#141210] border-2 border-[#141210] font-bold'
                                : 'hover:bg-white text-[#141210]'
                            }`}
                          >
                            <div className="flex items-center gap-2 truncate">
                              <Gamepad2 className="w-4 h-4 text-[#2D681B] shrink-0" />
                              <div className="truncate">
                                <div className="font-mc font-bold text-xs truncate">{g.name}</div>
                                <div className="text-[10px] text-[#4A4A4A] truncate font-semibold">
                                  Entry Cost: {g.cost || 0} Coins
                                </div>
                              </div>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-[#141210] shrink-0" />}
                          </div>
                        );
                      })}

                      {filteredGames.length === 0 && (
                        <div className="p-3 text-center text-[#4A4A4A] font-mono text-xs">
                          No matching games found.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* STEP 3: INSPECTION & AWARD */}
              <div className="bg-[#B4B4B4] border-2 border-[#373737] p-4 space-y-3">
                <span className="font-pixel text-[10px] text-[#141210] font-bold block uppercase tracking-wider">
                  STEP 3: CURRENT SCORE INSPECTION &amp; AWARD
                </span>

                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="p-2.5 bg-[#E8E8E8] border-2 border-[#373737]">
                    <span className="text-[10px] font-mono text-[#4A4A4A] block font-bold">
                      IN THIS GAME ({selectedGame?.name || 'Game'})
                    </span>
                    <span className="font-pixel text-base font-bold text-[#9E6806]">
                      {currentScoreForGame} XP
                    </span>
                  </div>

                  <div className="p-2.5 bg-[#E8E8E8] border-2 border-[#373737]">
                    <span className="text-[10px] font-mono text-[#4A4A4A] block font-bold">
                      TOTAL ALL GAMES
                    </span>
                    <span className="font-pixel text-base font-bold text-[#2D681B]">
                      {totalScoreForParticipant} XP
                    </span>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[#141210] font-bold text-[11px]">
                      XP TO AWARD (+) *
                    </label>
                    <span className="text-[10px] font-bold text-[#212121]">
                      Projected: {currentScoreForGame + Number(pointsDelta || 0)} XP
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <MinecraftBlockIcon type="emerald" className="w-7 h-7 shrink-0" />
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      step={1}
                      required
                      value={pointsDelta}
                      onChange={(e) => setPointsDelta(e.target.value === '' ? '' : Number(e.target.value))}
                      placeholder={selectedGame?.defaultPoints !== undefined && selectedGame?.defaultPoints !== null ? `Default: ${selectedGame.defaultPoints}` : 'Enter XP'}
                      className="w-full px-3.5 py-2 bg-white border-3 border-[#373737] text-[#141210] text-xl font-mono font-bold focus:outline-none focus:border-[#3C8527]"
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {quickPills.map((val) => (
                      <button
                        type="button"
                        key={val}
                        onClick={() => {
                          soundFx.play('click');
                          setPointsDelta(val);
                        }}
                        className={`text-[10px] py-1 px-2.5 border-2 border-[#141210] font-mono font-bold transition-all ${
                          pointsDelta === val
                            ? 'bg-[#FFD038] text-[#141210]'
                            : 'bg-[#E8E8E8] text-[#141210] hover:bg-white'
                        }`}
                      >
                        +{val} XP
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[#141210] mb-1 font-bold text-[11px]">
                    NOTE / REASON (OPTIONAL)
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. Round 1 clear bonus"
                    className="w-full px-3 py-2 bg-white border-2 border-[#373737] text-[#141210] font-medium focus:outline-none focus:border-[#3C8527]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full py-3.5 font-pixel font-bold text-xs sm:text-sm tracking-wider uppercase flex items-center justify-center gap-2 mc-btn-gold ${
                  isSubmitting ? 'opacity-60 cursor-wait' : ''
                }`}
              >
                <Coins className="w-4 h-4" />
                <span>
                  {isSubmitting
                    ? 'COMMITTING TRANSACTION...'
                    : `AWARD +${pointsDelta} XP (SAVE TRANSACTION)`}
                </span>
              </button>
            </form>
          </div>
        </div>

        {/* RIGHT PANEL: TRANSACTION LEDGER */}
        <div className="lg:col-span-7 mc-panel-inventory p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-5 border-b-3 border-[#373737] pb-3">
              <div>
                <span className="font-pixel text-xs text-[#141210] font-bold uppercase tracking-wider">
                  VERIFIED TRANSACTION LEDGER
                </span>
                <p className="text-xs font-mono text-[#4A4A4A] mt-0.5 font-bold">
                  Showing {filteredTransactions.length} of {data.transactions.length} immutable records
                </p>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-44">
                  <Search className="w-3.5 h-3.5 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search logs..."
                    className="w-full pl-8 pr-3 py-1.5 bg-[#E8E8E8] border-2 border-[#373737] text-xs font-mono text-[#141210] font-bold focus:outline-none focus:bg-white"
                  />
                </div>

                <select
                  value={filterParticipant}
                  onChange={(e) => setFilterParticipant(e.target.value)}
                  className="px-3 py-1.5 bg-[#E8E8E8] border-2 border-[#373737] text-xs font-mono text-[#141210] font-bold focus:outline-none"
                >
                  <option value="all">All Players</option>
                  {data.participants.map((p) => (
                    <option key={p.id} value={p.id}>
                      {participantDisplayMap.get(p.id)?.displayName || p.name} ({p.usn || p.id})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
              {filteredTransactions.map((tx) => {
                const participant = data.participants.find((p) => p.id === tx.participantId);
                const game = data.games.find((g) => g.id === tx.gameId);
                const isPositive = Number(tx.pointsDelta) >= 0;
                const noteText = tx.note || tx.reason || 'Score update';

                return (
                  <div
                    key={tx.id}
                    className="p-3.5 bg-[#E8E8E8] border-2 border-[#373737] flex items-center justify-between gap-3 text-xs font-mono"
                  >
                    <div className="flex items-center gap-3 truncate">
                      <div className="w-10 h-10 mc-slot p-1.5 flex items-center justify-center text-xl shrink-0">
                        <MinecraftEmblem value={participant?.avatar} className="w-full h-full" />
                      </div>

                      <div className="truncate">
                        <div className="flex items-center gap-2 truncate">
                          <span className="font-bold text-[#141210] font-mc text-sm truncate">
                            {participantDisplayMap.get(participant?.id)?.displayName || participant?.name || 'Unknown'}
                          </span>
                          <span className="text-[11px] text-[#4A4A4A] font-bold truncate">
                            in {game?.name || 'Game'}
                          </span>
                        </div>
                        <p className="text-[#141210] text-xs italic mt-0.5 font-medium truncate">
                          "{noteText}"
                        </p>
                        <div className="text-[10px] text-[#4A4A4A] flex items-center gap-2 mt-0.5 font-bold">
                          <span>{new Date(tx.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                          <span>•</span>
                          <span>By {tx.admin || 'Operator'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`text-sm font-bold font-mono px-2.5 py-1 border-2 border-[#141210] ${
                          isPositive
                            ? 'bg-[#3C8527] text-white'
                            : 'bg-[#DF302B] text-white'
                        }`}
                      >
                        {isPositive ? `+${tx.pointsDelta}` : tx.pointsDelta} XP
                      </span>

                      <button
                        onClick={() => handleRollback(tx.id)}
                        title="Revert Score Transaction"
                        className="mc-btn-stone text-xs py-1 px-2.5 flex items-center gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Undo</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              {filteredTransactions.length === 0 && (
                <div className="text-center py-16 text-[#4A4A4A] font-mono text-xs font-bold bg-[#E8E8E8] border-2 border-dashed border-[#555555]">
                  <Coins className="w-8 h-8 mx-auto text-[#555555] mb-2 opacity-50" />
                  No matching score transactions recorded in ledger.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
