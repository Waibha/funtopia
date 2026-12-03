import React from 'react';
import {
  Users,
  Gamepad2,
  Coins,
  Trophy,
  ArrowUpRight,
  Sparkles,
  Activity,
} from 'lucide-react';
import LeaderboardTableView from '../components/leaderboard/LeaderboardTableView';
import MinecraftBlockIcon from '../components/minecraft/MinecraftBlockIcon';
import MinecraftEmblem from '../components/minecraft/MinecraftEmblem';
import { soundFx } from '../utilities/soundFx';

export default function AdminDashboard({
  data,
  leaderboard = [],
  setCurrentView,
  onOpenQuickScore,
  triggerCelebration,
}) {
  const totalPoints = (data.transactions || []).reduce((sum, tx) => sum + Number(tx.pointsDelta || 0), 0);
  const activeGamesCount = (data.games || []).filter((g) => g.isActive).length;

  const stats = [
    {
      label: 'STARTING COINS',
      value: `${data.settings?.startingCoins ?? 0} COINS`,
      subtext: 'Auto-granted on registration',
      icon: Coins,
      colorBar: 'bg-[#FFD038]',
      action: () => setCurrentView('coins'),
    },
    {
      label: 'GAMES',
      value: `${(data.games || []).length} GAMES`,
      subtext: `${activeGamesCount} Active In Rotation`,
      icon: Gamepad2,
      colorBar: 'bg-[#A9834D]',
      action: () => setCurrentView('games'),
    },
    {
      label: 'PARTICIPANTS',
      value: `${(data.participants || []).length} PLAYERS`,
      subtext: 'Verified Registered Users',
      icon: Users,
      colorBar: 'bg-[#4EE2EC]',
      action: () => setCurrentView('participants'),
    },
    {
      label: 'DISPATCHED XP',
      value: `${totalPoints.toLocaleString()} XP`,
      subtext: `${(data.transactions || []).length} Verified Entries`,
      icon: Trophy,
      colorBar: 'bg-[#3C8527]',
      action: () => setCurrentView('scoring'),
    },
  ];

  return (
    <div className="py-4 space-y-8 max-w-7xl mx-auto">
      {/* Master Control Hero */}
      <div className="mc-panel-obsidian p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="w-2.5 h-2.5 bg-[#55FF55] animate-ping" />
            <span className="font-pixel text-[10px] text-[#FFD038] tracking-wider font-bold">
              COMMAND OPERATOR STATION • LIVE STANDINGS
            </span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-mc font-bold tracking-wide text-[#FFD038] mc-title-gold">
            LEADERBOARD
          </h1>
          <p className="text-[#E6DFCE] font-mono text-xs sm:text-sm mt-1 max-w-xl font-medium">
            Live participant rankings, game-by-game score breakdown, and quick operator scoring controls.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 max-w-full">
          <button
            onClick={() => {
              soundFx.play('coin');
              if (onOpenQuickScore) onOpenQuickScore();
            }}
            className="mc-btn-gold py-2.5 px-3.5 text-xs flex items-center gap-1.5"
          >
            <Trophy className="w-4 h-4" />
            <span>UPDATE SCORES</span>
          </button>

          <button
            onClick={() => {
              soundFx.play('click');
              setCurrentView('coins');
            }}
            className="mc-btn-green py-2.5 px-3.5 text-xs flex items-center gap-1.5"
          >
            <Coins className="w-4 h-4" />
            <span>COIN SETTINGS</span>
          </button>

          <button
            onClick={() => {
              soundFx.play('click');
              setCurrentView('games');
            }}
            className="mc-btn-stone py-2.5 px-3.5 text-xs flex items-center gap-1.5"
          >
            <Gamepad2 className="w-4 h-4" />
            <span>GAMES</span>
          </button>

          <button
            onClick={() => {
              soundFx.play('fanfare');
              triggerCelebration();
            }}
            className="mc-btn-wood py-2.5 px-3.5 text-xs flex items-center gap-1.5"
          >
            <Sparkles className="w-4 h-4" />
            <span>FANFARE</span>
          </button>
        </div>
      </div>

      {/* Stat Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((st, i) => {
          const Icon = st.icon;
          return (
            <div
              key={i}
              onClick={() => {
                soundFx.play('click');
                st.action();
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && st.action()}
              className="group mc-panel-inventory p-4 hover:-translate-y-1 transition-all duration-200 cursor-pointer relative overflow-hidden"
            >
              <div className={`absolute top-0 left-0 right-0 h-2 ${st.colorBar} border-b border-[#141210]`} />
              <div className="flex items-center justify-between mb-2 mt-1">
                <span className="font-pixel text-[9px] text-[#4A4A4A] font-bold">
                  {st.label}
                </span>
                <Icon className="w-4 h-4 text-[#141210] group-hover:scale-110 transition-transform" />
              </div>
              <h3 className="font-mc font-bold text-xl text-[#141210] truncate mb-0.5">
                {st.value}
              </h3>
              <div className="flex items-center justify-between text-xs font-mono text-[#373737] font-bold">
                <span className="truncate">{st.subtext}</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0 ml-1 text-[#141210]" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Full-Width Championship Leaderboard with All Games */}
      <section aria-label="Admin Championship Leaderboard">
        <LeaderboardTableView
          leaderboard={leaderboard}
          games={data.games || []}
          onOpenQuickScore={onOpenQuickScore}
          isAdmin={true}
        />
      </section>

      {/* Operator Activity Feed & Scoring Terminal Shortcuts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
        <div className="mc-panel-inventory p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4 border-b-3 border-[#373737] pb-3">
              <div className="flex items-center gap-2 font-pixel text-xs text-[#141210] font-bold">
                <Activity className="w-4 h-4 text-[#2D681B]" />
                <span>RECENT DISPATCHED SCORES</span>
              </div>
              <button
                onClick={() => {
                  soundFx.play('switch');
                  setCurrentView('scoring');
                }}
                className="text-xs font-mono text-[#2D681B] hover:underline font-bold"
              >
                Scoring Terminal →
              </button>
            </div>

            <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
              {(data.transactions || [])
                .slice(-6)
                .reverse()
                .map((tx) => {
                  const participant = (data.participants || []).find((p) => p.id === tx.participantId);
                  const game = (data.games || []).find((g) => g.id === tx.gameId);
                  const isPositive = Number(tx.pointsDelta) >= 0;
                  const noteText = tx.note || tx.reason || 'Points update';

                  return (
                    <div
                      key={tx.id}
                      className="p-3 bg-[#E8E8E8] border-2 border-[#373737] text-xs font-mono"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#141210] truncate max-w-[170px] flex items-center gap-1.5">
                          <MinecraftEmblem value={participant?.avatar} className="w-4 h-4 text-sm shrink-0" />
                          <span className="truncate">{participant?.name || 'Participant'}</span>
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
                      <p className="text-[11px] text-[#373737] truncate mt-0.5 font-medium">
                        in {game?.name || 'Game'}: "{noteText}"
                      </p>
                      <div className="text-[10px] text-[#4A4A4A] flex justify-between mt-1 font-bold">
                        <span>{new Date(tx.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </div>
                  );
                })}

              {(data.transactions || []).length === 0 && (
                <div className="text-center py-8 text-[#4A4A4A] font-mono text-xs font-bold">
                  No scores recorded yet.
                </div>
              )}
            </div>
          </div>

          <button
            onClick={() => {
              soundFx.play('switch');
              setCurrentView('scoring');
            }}
            className="mc-btn-gold w-full mt-4 text-center justify-center text-xs py-3 font-bold"
          >
            Launch Scoring Console
          </button>
        </div>

        <div className="mc-panel-obsidian p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4 border-b-3 border-[#3A3530] pb-3">
              <div className="flex items-center gap-2 font-pixel text-xs text-[#FFD038] font-bold uppercase">
                <MinecraftBlockIcon type="grass" className="w-4 h-4" />
                <span>TOURNAMENT GAMES DIRECTORY</span>
              </div>
              <button
                onClick={() => {
                  soundFx.play('switch');
                  setCurrentView('games');
                }}
                className="text-xs font-mono text-[#EFE9D8] hover:text-[#FFD038] hover:underline font-bold"
              >
                Manage Games →
              </button>
            </div>

            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
              {(data.games || []).map((g, idx) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between p-2.5 mc-panel-inventory text-xs font-mono font-bold"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-pixel text-[#4A4A4A]">#{idx + 1}</span>
                    <div>
                      <span className="font-bold text-[#141210] block">{g.name}</span>
                      <span className="text-[10px] text-[#4A4A4A] font-normal">Entry: {Number(g.cost || 0)} virtual coins</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 border border-[#141210] font-bold font-pixel text-[9px] ${
                      g.isActive ? 'bg-[#3C8527] text-white' : 'bg-[#8B8B8B] text-[#212121]'
                    }`}>
                      {g.isActive ? 'ACTIVE' : 'OFFLINE'}
                    </span>
                  </div>
                </div>
              ))}

              {(data.games || []).length === 0 && (
                <div className="text-center py-8 text-[#B8B0A0] font-mono text-xs">
                  No games configured. Click "Manage Games" to add games.
                </div>
              )}
            </div>
          </div>

          <button
            onClick={() => {
              soundFx.play('switch');
              setCurrentView('games');
            }}
            className="mc-btn-green w-full mt-4 text-center justify-center text-xs py-3 font-bold"
          >
            Add / Edit Games
          </button>
        </div>
      </div>
    </div>
  );
}
