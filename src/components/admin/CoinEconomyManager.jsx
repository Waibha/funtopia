import React, { useState, useMemo } from 'react';
import { Coins, Plus, Minus, History, Sliders, CheckCircle2, ArrowRight } from 'lucide-react';
import { soundFx } from '../../utilities/soundFx';
import MinecraftBlockIcon from '../minecraft/MinecraftBlockIcon';
import MinecraftEmblem from '../minecraft/MinecraftEmblem';
import { generateIdempotencyKey } from '../../services/api/concurrencyEngine';
import { buildParticipantDisplayMap } from '../../utilities/participantDisplay';

export default function CoinEconomyManager({
  data,
  onUpdateStartingCoins,
  onAdjustParticipantCoins,
  operatorIdentity = 'Coordinator',
}) {
  const currentStartingCoins = data.settings?.startingCoins ?? 0;
  const [newStartingCoinsInput, setNewStartingCoinsInput] = useState(currentStartingCoins);
  const [settingsSavedSuccess, setSettingsSavedSuccess] = useState(false);

  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [selectedParticipantId, setSelectedParticipantId] = useState(data.participants[0]?.id || '');
  const [adjustAmount, setAdjustAmount] = useState(5);
  const [isDeduction, setIsDeduction] = useState(false);
  const [adjustReason, setAdjustReason] = useState('');
  const [isSubmittingAdjust, setIsSubmittingAdjust] = useState(false);
  const [adjustFeedback, setAdjustFeedback] = useState(null);

  const [ledgerSearch, setLedgerSearch] = useState('');
  const [filterParticipant, setFilterParticipant] = useState('all');
  const participantDisplayMap = useMemo(
    () => buildParticipantDisplayMap(data.participants || []),
    [data.participants]
  );

  const handleSaveStartingCoins = (e) => {
    e.preventDefault();
    soundFx.play('coin');
    const val = Math.max(0, Number(newStartingCoinsInput || 0));
    onUpdateStartingCoins(val);
    setSettingsSavedSuccess(true);
    setTimeout(() => setSettingsSavedSuccess(false), 3000);
  };

  const handleOpenAdjust = (pId = null) => {
    soundFx.play('click');
    if (pId) setSelectedParticipantId(pId);
    else if (data.participants.length > 0) setSelectedParticipantId(data.participants[0].id);
    setAdjustAmount(5);
    setIsDeduction(false);
    setAdjustReason('');
    setAdjustModalOpen(true);
  };

  const handleAdjustSubmit = async (e) => {
    e.preventDefault();
    if (isSubmittingAdjust) return;
    setAdjustFeedback(null);

    const amount = Number(adjustAmount);
    if (isNaN(amount) || amount <= 0) {
      setAdjustFeedback({ type: 'error', message: 'Please enter a positive coin amount.' });
      return;
    }

    const finalDelta = isDeduction ? -amount : amount;
    setIsSubmittingAdjust(true);
    try {
      const res = await onAdjustParticipantCoins({
        participantId: selectedParticipantId,
        amountDelta: finalDelta,
        reason: adjustReason.trim() || (isDeduction ? 'Manual Coin Deduction' : 'Manual Coin Credit'),
        admin: operatorIdentity || 'Coordinator',
        idempotencyKey: generateIdempotencyKey('coin'),
      });

      if (res && res.success === false) {
        soundFx.play('scoreDown');
        setAdjustFeedback({ type: 'error', message: res.error || 'Coin adjustment rejected.' });
        return;
      }

      if (finalDelta > 0) soundFx.play('scoreUp');
      else soundFx.play('scoreDown');

      setAdjustModalOpen(false);
    } finally {
      setIsSubmittingAdjust(false);
    }
  };

  const selectedParticipant = (data.participants || []).find((p) => p.id === selectedParticipantId);

  const filteredCoinTxs = (data.coinTransactions || []).filter((tx) => {
    const matchesParticipant = filterParticipant === 'all' || tx.participantId === filterParticipant;
    const q = ledgerSearch.toLowerCase().trim();
    const matchesSearch =
      !q ||
      (tx.participantName && tx.participantName.toLowerCase().includes(q)) ||
      (tx.reason && tx.reason.toLowerCase().includes(q)) ||
      (tx.gameName && tx.gameName.toLowerCase().includes(q));
    return matchesParticipant && matchesSearch;
  });

  return (
    <div className="py-4 space-y-8 max-w-7xl mx-auto font-sans select-none">
      {/* Header */}
      <div className="mc-panel-obsidian p-6">
        <div className="flex items-center gap-2 mb-1">
          <Coins className="w-6 h-6 text-[#FFD038]" />
          <h1 className="font-mc font-bold text-2xl sm:text-4xl text-[#FFD038] mc-title-gold">
            COIN ECONOMY &amp; STARTING BALANCES
          </h1>
        </div>
        <p className="text-[#E6DFCE] font-mono text-xs sm:text-sm font-medium">
          Configure spawn coin allocation for new players, inspect player pouches, adjust balances, and audit treasury logs.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5 space-y-6">
          {/* 1. STARTING COINS SETTING CARD */}
          <div className="mc-panel-inventory p-6">
            <div className="flex items-center justify-between border-b-3 border-[#373737] pb-3 mb-4">
              <span className="font-pixel text-xs text-[#141210] font-bold uppercase tracking-wider">
                REGISTRATION SETTING
              </span>
              <span className="text-[10px] font-mono text-[#4A4A4A] font-bold">
                SYSTEM CONFIG
              </span>
            </div>

            <div className="mb-4 bg-[#E8E8E8] border-2 border-[#373737] p-4 text-center">
              <span className="text-[10px] font-mono text-[#4A4A4A] uppercase font-bold block mb-1">
                CURRENT STARTING COIN ALLOCATION
              </span>
              <div className="font-mc font-bold text-3xl text-[#9E6806] flex items-center justify-center gap-2">
                <MinecraftBlockIcon type="gold" className="w-7 h-7" />
                <span>{currentStartingCoins} COINS</span>
              </div>
              <p className="text-[11px] font-mono text-[#373737] font-medium mt-1">
                Granted automatically when a participant registers.
              </p>
            </div>

            {settingsSavedSuccess && (
              <div className="mb-4 p-3 bg-[#E2F3D9] border-2 border-[#2D681B] text-[#1E4D12] text-xs font-mono font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                <span>Starting coin setting saved! Applies to future registrations.</span>
              </div>
            )}

            <form onSubmit={handleSaveStartingCoins} className="space-y-4 text-xs font-mono">
              <div>
                <label className="block text-[#141210] mb-1 font-bold">
                  SET STARTING COINS FOR NEW PLAYERS *
                </label>
                <div className="relative">
                  <Coins className="w-5 h-5 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="number"
                    min={0}
                    step={1}
                    required
                    value={newStartingCoinsInput}
                    onChange={(e) => setNewStartingCoinsInput(e.target.value)}
                    placeholder="e.g. 10"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-mono font-bold text-lg focus:outline-none focus:bg-white focus:border-[#3C8527]"
                  />
                </div>
              </div>

              <div className="p-3 bg-[#E2F3D9] border-2 border-[#3C8527] text-xs text-[#1E4D12] font-medium">
                <strong>Note:</strong> Existing participants retain their current coin balances.
              </div>

              <button
                type="submit"
                className="mc-btn-gold w-full py-3 text-xs font-bold flex items-center justify-center gap-2"
              >
                <span>SAVE STARTING COINS SETTING</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          {/* 2. PLAYER WALLET BALANCES SUMMARY */}
          <div className="mc-panel-inventory p-6">
            <div className="flex items-center justify-between border-b-3 border-[#373737] pb-3 mb-4">
              <div>
                <span className="font-pixel text-xs text-[#141210] font-bold uppercase tracking-wider">
                  PARTICIPANT POUCHES
                </span>
                <span className="text-[10px] font-mono text-[#4A4A4A] font-bold block">
                  {data.participants.length} Active Players
                </span>
              </div>

              <button
                type="button"
                onClick={() => handleOpenAdjust()}
                disabled={data.participants.length === 0}
                className={`mc-btn-green text-xs py-1.5 px-3 flex items-center gap-1.5 ${
                  data.participants.length === 0 ? 'opacity-50 cursor-not-allowed' : ''
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>ADJUST COINS</span>
              </button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1 text-xs font-mono">
              {data.participants.map((p) => (
                <div
                  key={p.id}
                  className="p-3 bg-[#E8E8E8] border-2 border-[#373737] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <div className="w-8 h-8 mc-slot p-1 flex items-center justify-center shrink-0">
                      <MinecraftEmblem value={p.avatar} className="w-full h-full text-base" />
                    </div>
                    <div className="truncate">
                      <span className="font-mc font-bold text-[#141210] text-xs block truncate">
                        {participantDisplayMap.get(p.id)?.displayName || p.name}
                      </span>
                      <span className="text-[10px] text-[#4A4A4A] truncate block">
                        {p.usn || p.email || p.id}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-bold text-sm text-[#141210] bg-white px-2.5 py-1 border border-[#141210]">
                      🪙 {p.coins ?? 0}
                    </span>
                    <button
                      onClick={() => handleOpenAdjust(p.id)}
                      className="mc-btn-gold py-1 px-2 text-xs"
                      title="Adjust coins for this player"
                    >
                      ±
                    </button>
                  </div>
                </div>
              ))}

              {data.participants.length === 0 && (
                <div className="text-center py-8 text-[#4A4A4A] font-mono text-xs">
                  No participants registered yet.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: COIN TRANSACTION AUDIT LEDGER */}
        <div className="lg:col-span-7 mc-panel-inventory p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b-3 border-[#373737] pb-3 mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-[#9E6806]" />
                  <span className="font-pixel text-xs text-[#141210] font-bold uppercase tracking-wider">
                    COIN AUDIT TRAIL
                  </span>
                </div>
                <p className="text-xs font-mono text-[#4A4A4A] mt-0.5 font-bold">
                  Immutable log of spawn grants, entry fees, and adjustments
                </p>
              </div>

              <select
                value={filterParticipant}
                onChange={(e) => setFilterParticipant(e.target.value)}
                className="px-3 py-1.5 bg-[#E8E8E8] border-2 border-[#373737] text-xs font-mono font-bold text-[#141210] focus:outline-none"
              >
                <option value="all">All Players</option>
                {data.participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2.5 max-h-[580px] overflow-y-auto pr-1">
              {filteredCoinTxs.map((tx) => {
                const isPositive = Number(tx.amountDelta) >= 0;
                return (
                  <div
                    key={tx.id}
                    className="p-3.5 bg-[#E8E8E8] border-2 border-[#373737] flex items-center justify-between gap-3 text-xs font-mono"
                  >
                    <div className="truncate">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[#141210] font-mc text-sm">
                          {tx.participantName || 'Player'}
                        </span>
                        <span
                          className={`text-[9px] font-pixel font-bold px-2 py-0.5 border border-[#141210] ${
                            tx.type === 'game_entry'
                              ? 'bg-[#FADBD8] text-[#8F1916]'
                              : tx.type === 'win_refund'
                              ? 'bg-[#FFF3A8] text-[#7D4E00]'
                              : tx.type === 'starting_allocation'
                              ? 'bg-[#E2F3D9] text-[#1E4D12]'
                              : 'bg-[#FEF7D1] text-[#9E6806]'
                          }`}
                        >
                          {tx.type === 'game_entry'
                            ? 'GAME ENTRY FEE'
                            : tx.type === 'win_refund'
                            ? 'WIN COIN REFUND'
                            : tx.type === 'starting_allocation'
                            ? 'STARTING ALLOCATION'
                            : 'ADMIN ADJUSTMENT'}
                        </span>
                      </div>

                      <p className="text-[#141210] text-xs font-medium mt-0.5">
                        {tx.reason || (tx.gameName ? `Entered ${tx.gameName}` : 'Coin adjustment')}
                      </p>

                      <div className="text-[10px] text-[#4A4A4A] font-bold mt-0.5 flex items-center gap-2 flex-wrap">
                        <span>{new Date(tx.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                        <span>•</span>
                        <span>Balance after: {tx.newBalance ?? '—'} coins</span>
                        {tx.admin && (
                          <>
                            <span>•</span>
                            <span>By {tx.admin}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <span
                        className={`text-sm font-bold font-mono px-2.5 py-1 border-2 border-[#141210] ${
                          isPositive
                            ? 'bg-[#3C8527] text-white'
                            : 'bg-[#DF302B] text-white'
                        }`}
                      >
                        {isPositive ? `+${tx.amountDelta}` : tx.amountDelta} COINS
                      </span>
                    </div>
                  </div>
                );
              })}

              {filteredCoinTxs.length === 0 && (
                <div className="text-center py-20 text-[#4A4A4A] font-mono text-xs bg-[#E8E8E8] border-2 border-dashed border-[#555555]">
                  <Coins className="w-8 h-8 mx-auto text-[#555555] mb-2 opacity-60" />
                  No virtual coin transactions recorded yet.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* MANUAL COIN ADJUSTMENT MODAL */}
      {adjustModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141210]/80 backdrop-blur-xs">
          <div className="relative w-full max-w-md mc-panel-inventory p-6 sm:p-8">
            <button
              onClick={() => setAdjustModalOpen(false)}
              className="absolute top-4 right-4 text-[#4A4A4A] hover:text-[#141210] font-mono text-lg font-bold"
            >
              ✕
            </button>

            <h2 className="font-mc font-bold text-2xl text-[#141210] mb-1">
              ADJUST PLAYER COINS
            </h2>
            <p className="text-xs text-[#373737] font-mono mb-5 font-bold">
              Manually add or deduct virtual coins for a player.
            </p>

            <form onSubmit={handleAdjustSubmit} className="space-y-4 text-xs font-mono">
              {adjustFeedback?.type === 'error' && (
                <div className="p-2.5 bg-[#FADBD8] border-2 border-[#8F1916] text-[#8F1916] font-bold text-xs">
                  {adjustFeedback.message}
                </div>
              )}
              <div>
                <label className="block text-[#141210] mb-1 font-bold">
                  SELECT PARTICIPANT *
                </label>
                <select
                  value={selectedParticipantId}
                  onChange={(e) => setSelectedParticipantId(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold focus:outline-none focus:border-[#3C8527]"
                >
                  {data.participants.map((p) => (
                    <option key={p.id} value={p.id}>
                      {participantDisplayMap.get(p.id)?.displayName || p.name} ({p.usn || p.email || p.id}) — Balance: {p.coins ?? 0} Coins
                    </option>
                  ))}
                </select>
              </div>

              {selectedParticipant && (
                <div className="bg-[#E8E8E8] p-3 border-2 border-[#373737] text-xs">
                  <span className="text-[#4A4A4A] font-bold">Current Balance:</span>{' '}
                  <strong className="text-[#9E6806] font-bold">{selectedParticipant.coins ?? 0} Coins</strong>
                </div>
              )}

              <div>
                <label className="block text-[#141210] mb-1 font-bold">ACTION TYPE *</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      soundFx.play('click');
                      setIsDeduction(false);
                    }}
                    className={`py-2 border-2 border-[#141210] font-bold flex items-center justify-center gap-1.5 transition-all ${
                      !isDeduction ? 'bg-[#3C8527] text-white' : 'bg-[#E8E8E8] text-[#373737]'
                    }`}
                  >
                    <Plus className="w-4 h-4" />
                    <span>ADD COINS (+)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundFx.play('click');
                      setIsDeduction(true);
                    }}
                    className={`py-2 border-2 border-[#141210] font-bold flex items-center justify-center gap-1.5 transition-all ${
                      isDeduction ? 'bg-[#DF302B] text-white' : 'bg-[#E8E8E8] text-[#373737]'
                    }`}
                  >
                    <Minus className="w-4 h-4" />
                    <span>DEDUCT COINS (-)</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[#141210] mb-1 font-bold">
                  COIN AMOUNT ({isDeduction ? 'DEDUCT' : 'ADD'}) *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-mono font-bold text-lg focus:outline-none focus:bg-white focus:border-[#3C8527]"
                />
              </div>

              <div>
                <label className="block text-[#141210] mb-1 font-bold">
                  REASON / AUDIT NOTE (OPTIONAL)
                </label>
                <input
                  type="text"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="e.g. Check-in bonus"
                  className="w-full px-3 py-2 bg-[#E8E8E8] border-2 border-[#373737] text-[#141210] font-medium focus:outline-none focus:bg-white"
                />
              </div>

              <div className="pt-2 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setAdjustModalOpen(false)}
                  className="mc-btn-stone text-center justify-center text-xs py-3"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingAdjust}
                  className={`mc-btn-gold text-center justify-center text-xs py-3 font-bold ${isSubmittingAdjust ? 'opacity-60 cursor-wait' : ''}`}
                >
                  {isSubmittingAdjust
                    ? 'SAVING...'
                    : isDeduction
                    ? `DEDUCT -${adjustAmount} COINS`
                    : `ADD +${adjustAmount} COINS`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
