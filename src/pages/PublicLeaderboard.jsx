import React, { useState } from 'react';
import {
  Trophy,
  Sparkles,
  Maximize2,
  Minimize2,
  Activity,
  Gamepad2,
} from 'lucide-react';
import Podium from '../components/Podium';
import LeaderboardTableView from '../components/leaderboard/LeaderboardTableView';
import MinecraftBlockIcon from '../components/minecraft/MinecraftBlockIcon';
import MinecraftEmblem from '../components/minecraft/MinecraftEmblem';
import MinecraftXpBar from '../components/minecraft/MinecraftXpBar';
import { soundFx } from '../utilities/soundFx';

export default function PublicLeaderboard({
  leaderboard = [],
  activeEvent,
  games = [],
  transactions = [],
  triggerCelebration,
}) {
  const [broadcastMode, setBroadcastMode] = useState(false);
  const [selectedParticipant, setSelectedParticipant] = useState(null);
  const [filterGameId, setFilterGameId] = useState('all');

  const topThree = leaderboard.slice(0, 3);

  const toggleBroadcast = () => {
    soundFx.play('click');
    setBroadcastMode(!broadcastMode);
  };

  const handleParticipantClick = (participant) => {
    soundFx.play('switch');
    setSelectedParticipant(participant);
  };

  const handleFilterClick = (gId) => {
    soundFx.play('click');
    setFilterGameId(gId);
  };

  return (
    <div
      className={`transition-all duration-300 font-sans ${
        broadcastMode
          ? 'fixed inset-0 z-50 bg-[#141210]/95 overflow-y-auto p-4 sm:p-8 text-white'
          : 'py-4 text-white'
      }`}
    >
      <div className="max-w-7xl mx-auto space-y-8">
        {/* HERO CHAMPIONSHIP BANNER */}
        <div className="mc-panel-obsidian p-6 sm:p-8 text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-6 relative overflow-hidden">
          <div className="relative z-10">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <span className="px-3 py-1 bg-[#3C8527] text-white font-pixel text-[10px] font-bold uppercase border-2 border-[#141210] shadow-pixel-sm flex items-center gap-1.5">
                <span className="w-2 h-2 bg-[#55FF55] animate-ping" />
                LIVE STANDINGS
              </span>
              <span className="px-2.5 py-0.5 bg-[#141210] text-[#FFD038] font-mono text-xs font-bold border border-[#FFD038]/50">
                VERIFIED LEDGER
              </span>
            </div>

            <h1 className="text-3xl sm:text-5xl md:text-6xl font-mc font-bold tracking-wide text-[#FFD038] mc-title-gold">
              CHAMPIONSHIP LEADERBOARD
            </h1>
            <p className="text-[#E6DFCE] font-mono text-xs sm:text-base mt-2 max-w-2xl font-medium">
              {activeEvent?.name ? `${activeEvent.name} • ` : ''}Individual realm scores, live podium rankings, and game-by-game breakdown.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 self-stretch md:self-auto justify-end relative z-10">
            <button
              onClick={() => {
                soundFx.play('fanfare');
                triggerCelebration();
              }}
              className="mc-btn-gold flex items-center gap-2 text-xs"
            >
              <Sparkles className="w-4 h-4 text-[#141210]" />
              <span>CELEBRATE</span>
            </button>

            <button
              onClick={toggleBroadcast}
              className="mc-btn-stone flex items-center gap-1.5 font-mono text-xs"
            >
              {broadcastMode ? (
                <>
                  <Minimize2 className="w-4 h-4" />
                  <span>WINDOWED</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-4 h-4" />
                  <span>FULLSCREEN</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* MINECRAFT BLOCK PODIUM */}
        <section aria-label="Individual Podium">
          <div className="flex items-center justify-between px-2 mb-2">
            <div className="flex items-center gap-2 font-pixel text-xs text-[#FFD038] font-bold">
              <Trophy className="w-4 h-4 text-[#FFD038]" />
              <span>TOP PARTICIPANTS PODIUM</span>
            </div>
            <span className="text-xs font-mono text-[#EFE9D8] hidden sm:inline font-bold">
              Click any podium pedestal to inspect game breakdown
            </span>
          </div>

          <Podium topParticipants={topThree} onSelectParticipant={handleParticipantClick} />
        </section>

        {/* GAME FILTER HOTBAR */}
        <div className="flex items-center justify-between gap-3 flex-wrap mc-panel-obsidian p-4">
          <div className="flex items-center gap-2 font-pixel text-xs font-bold text-[#FFD038] tracking-wider">
            <Gamepad2 className="w-4 h-4 text-[#6CC349]" />
            <span>FILTER BY GAME:</span>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto py-1">
            <button
              onClick={() => handleFilterClick('all')}
              className={`px-3.5 py-1.5 text-xs font-mono font-bold transition-all border-2 ${
                filterGameId === 'all'
                  ? 'bg-[#FFD038] text-[#141210] border-[#FFF3A8] shadow-pixel-sm'
                  : 'bg-[#141210] text-[#D6CFC2] hover:text-white border-[#3A3530]'
              }`}
            >
              All Scores
            </button>
            {games.map((g) => (
              <button
                key={g.id}
                onClick={() => handleFilterClick(g.id)}
                className={`px-3.5 py-1.5 text-xs font-mono font-bold whitespace-nowrap transition-all flex items-center gap-1.5 border-2 ${
                  filterGameId === g.id
                    ? 'bg-[#3C8527] text-white border-[#8DF065] shadow-pixel-sm'
                    : 'bg-[#141210] text-[#D6CFC2] hover:text-white border-[#3A3530]'
                }`}
              >
                <span>{g.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* FULL-WIDTH LEADERBOARD TABLE */}
        <section aria-label="Championship Leaderboard Table">
          <LeaderboardTableView
            leaderboard={leaderboard}
            games={games}
            filterGameId={filterGameId}
            onSelectParticipant={handleParticipantClick}
            isAdmin={false}
          />
        </section>

        {/* ACTIVITY LOG & ROTATING GAMES */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
          {/* Live Feed Card */}
          <div className="mc-panel-inventory p-5">
            <div className="flex items-center justify-between mb-4 border-b-3 border-[#555555] pb-3">
              <div className="flex items-center gap-2 font-pixel text-xs text-[#141210] font-bold">
                <Activity className="w-4 h-4 text-[#2D681B]" />
                <span>RECENT DISPATCHED SCORES</span>
              </div>
              <span className="w-2.5 h-2.5 bg-[#3C8527] border border-[#141210] animate-ping" />
            </div>

            <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
              {transactions
                .slice()
                .reverse()
                .map((tx) => {
                  const participant = leaderboard.find((p) => p.id === tx.participantId);
                  const game = games.find((g) => g.id === tx.gameId);
                  const isPositive = Number(tx.pointsDelta) >= 0;

                  return (
                    <div
                      key={tx.id}
                      className="p-3 bg-[#E8E8E8] border-2 border-[#373737] text-xs font-mono"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#141210] flex items-center gap-1.5">
                          <MinecraftEmblem value={participant?.avatar} className="w-5 h-5 text-base" />
                          <span className="truncate max-w-[140px]">{participant?.name || 'Participant'}</span>
                        </span>
                        <span
                          className={`font-bold font-mono px-2 py-0.5 border border-[#141210] ${
                            isPositive
                              ? 'bg-[#3C8527] text-white'
                              : 'bg-[#DF302B] text-white'
                          }`}
                        >
                          {isPositive ? `+${tx.pointsDelta}` : tx.pointsDelta} XP
                        </span>
                      </div>
                      <div className="text-[#4A4A4A] text-[11px] flex justify-between mt-1 font-bold">
                        <span>{game?.name || 'General Score'}</span>
                        <span>
                          {new Date(tx.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      {tx.note && (
                        <p className="text-[11px] text-[#212121] mt-1 italic font-medium truncate">
                          "{tx.note}"
                        </p>
                      )}
                    </div>
                  );
                })}

              {transactions.length === 0 && (
                <div className="text-center py-8 text-[#4A4A4A] font-mono text-xs font-bold">
                  No scores recorded yet.
                </div>
              )}
            </div>
          </div>

          {/* Active Tournament Games & Costs Card */}
          <div className="mc-panel-obsidian p-5 text-white">
            <span className="font-pixel text-xs text-[#FFD038] font-bold block mb-3 uppercase tracking-wider">
              TOURNAMENT GAMES ({games.length})
            </span>
            <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
              {games.map((g, idx) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between p-2.5 mc-panel-inventory text-xs font-mono font-bold"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-pixel text-[#4A4A4A] font-bold">#{idx + 1}</span>
                    <div>
                      <span className="font-bold text-[#141210] block">{g.name}</span>
                      <span className="text-[10px] text-[#4A4A4A] font-normal">Entry: {Number(g.cost || 0)} virtual coins</span>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 border border-[#141210] font-bold font-pixel text-[9px] ${
                    g.isActive ? 'bg-[#3C8527] text-white' : 'bg-[#8B8B8B] text-[#212121]'
                  }`}>
                    {g.isActive ? 'ACTIVE' : 'OFFLINE'}
                  </span>
                </div>
              ))}
              {games.length === 0 && (
                <div className="text-center py-8 text-[#B8B0A0] font-mono text-xs">
                  No games configured yet.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Participant Inspection Modal */}
        {selectedParticipant && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141210]/80 backdrop-blur-xs">
            <div className="relative w-full max-w-md mc-panel-inventory p-6 sm:p-8">
              <button
                onClick={() => setSelectedParticipant(null)}
                className="absolute top-4 right-4 text-[#4A4A4A] hover:text-[#141210] font-mono text-lg font-bold"
              >
                ✕
              </button>

              <div className="flex items-center gap-4 mb-4">
                <div className="w-16 h-16 mc-slot p-2 flex items-center justify-center text-4xl">
                  <MinecraftEmblem value={selectedParticipant.avatar} className="w-full h-full" />
                </div>
                <div>
                  <span className="font-pixel text-xs text-[#2D681B] font-bold">
                    Rank #{selectedParticipant.rank}
                  </span>
                  <h3 className="font-mc font-bold text-2xl text-[#141210] mt-0.5">
                    {selectedParticipant.name}
                  </h3>
                  <p className="text-xs text-[#4A4A4A] font-mono font-bold">
                    USN: {selectedParticipant.usn || selectedParticipant.email || 'N/A'}
                  </p>
                </div>
              </div>

              <div className="bg-[#181512] border-2 border-[#3A3530] p-3 mb-5">
                <MinecraftXpBar totalPoints={selectedParticipant.totalPoints} compact />
              </div>

              <div className="space-y-2 mb-6">
                <span className="text-xs font-pixel text-[#141210] font-bold block">
                  XP EARNED BY GAME:
                </span>
                <div className="grid grid-cols-2 gap-2 max-h-[48vh] overflow-y-auto pr-1">
                  {games.map((g) => (
                    <div
                      key={g.id}
                      className="p-2.5 bg-[#E8E8E8] border-2 border-[#373737] flex items-center justify-between text-xs font-mono font-bold"
                    >
                      <span className="truncate">{g.name}</span>
                      <span className="font-bold text-[#2D681B]">
                        {selectedParticipant.gameBreakdown[g.id] || 0} XP
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t-2 border-[#555555]">
                <span className="font-mono text-xs text-[#4A4A4A] font-bold">Total XP:</span>
                <span className="font-mono text-2xl font-bold text-[#141210] flex items-center gap-1.5">
                  <MinecraftBlockIcon type="emerald" className="w-5 h-5" />
                  {selectedParticipant.totalPoints.toLocaleString()} XP
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
