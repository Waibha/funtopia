import React from 'react';
import { Trophy, Coins, Plus } from 'lucide-react';
import MinecraftEmblem from '../minecraft/MinecraftEmblem';

export default function LeaderboardTableView({
  leaderboard = [],
  games = [],
  filterGameId = 'all',
  onSelectParticipant,
  onOpenQuickScore,
  isAdmin = false,
}) {
  return (
    <div className="w-full mc-panel-inventory overflow-hidden">
      {/* Table Subheader */}
      <div className="px-5 py-3.5 bg-[#B4B4B4] border-b-3 border-[#373737] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <Trophy className="w-4 h-4 text-[#9E6806]" />
          <span className="font-pixel text-xs text-[#141210] font-bold uppercase tracking-wider">
            CHAMPIONSHIP STANDINGS &amp; GAME-WISE BREAKDOWN
          </span>
          <span className="px-2.5 py-0.5 bg-[#FFD038] text-[#141210] font-pixel text-[9px] font-bold border-2 border-[#141210]">
            {games.length} {games.length === 1 ? 'GAME' : 'GAMES'}
          </span>
        </div>

        {games.length > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-[#141210] bg-[#D8D8D8] px-3 py-1 border border-[#373737]">
            <span>↔</span>
            <span>Scroll horizontally to view all {games.length} games</span>
          </div>
        )}
      </div>

      {/* Main Horizontally Scrollable Table Container */}
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full text-left border-collapse min-w-[780px]">
          <thead>
            <tr className="bg-[#2B2824] text-white text-xs font-mono font-bold border-b-4 border-[#141210] select-none">
              <th className="py-3.5 px-3 text-center w-16 sticky left-0 bg-[#2B2824] z-20 border-r-2 border-[#141210]">
                RANK
              </th>

              <th className="py-3.5 px-4 min-w-[210px] sm:min-w-[240px] sticky left-16 bg-[#2B2824] z-20 border-r-3 border-[#141210] shadow-[2px_0_5px_rgba(0,0,0,0.2)]">
                PARTICIPANT
              </th>

              {games.map((g, idx) => {
                const isFiltered = filterGameId === g.id;
                return (
                  <th
                    key={g.id}
                    className={`py-3 px-3 text-center min-w-[125px] max-w-[160px] border-r-2 border-[#141210]/40 transition-colors ${
                      isFiltered ? 'bg-[#3C8527] text-white' : 'bg-[#2B2824] text-white'
                    }`}
                  >
                    <div className="flex flex-col items-center justify-center gap-0.5">
                      <span className="text-[10px] font-pixel text-[#FFD038] block truncate max-w-[140px] leading-tight font-bold">
                        #{idx + 1} {g.name}
                      </span>
                      <div className="flex items-center gap-1 mt-0.5">
                        <span className="text-[9px] font-mono text-[#EFE9D8] bg-[#141210] px-1.5 py-0.2 border border-[#FFD038]/50 flex items-center gap-0.5">
                          <Coins className="w-2.5 h-2.5 text-[#FFD038]" />
                          {Number(g.cost || 0)}c
                        </span>
                        {!g.isActive && (
                          <span className="text-[8px] bg-[#555555] text-[#D8D8D8] px-1">
                            OFF
                          </span>
                        )}
                      </div>
                    </div>
                  </th>
                );
              })}

              <th className="py-3.5 px-4 text-right min-w-[130px] bg-[#1E1B18] text-[#FFD038] border-l-3 border-[#141210]">
                TOTAL XP
              </th>

              {isAdmin && (
                <th className="py-3.5 px-3 text-center min-w-[95px] bg-[#1E1B18] text-white border-l-2 border-[#141210]">
                  ACTION
                </th>
              )}
            </tr>
          </thead>

          <tbody className="divide-y-2 divide-[#555555] font-mono text-xs text-[#141210]">
            {leaderboard.map((participant) => {
              const isRank1 = participant.rank === 1;
              const isRank2 = participant.rank === 2;
              const isRank3 = participant.rank === 3;

              const rowBg = isRank1
                ? 'bg-[#FDF4CE] hover:bg-[#FCEBA6]'
                : isRank2
                ? 'bg-[#E5E5E5] hover:bg-[#D8D8D8]'
                : isRank3
                ? 'bg-[#F0DFC8] hover:bg-[#E7CEAD]'
                : 'bg-[#D6D6D6] hover:bg-[#C6C6C6]';

              const stickyBg = isRank1
                ? 'bg-[#FDF4CE]'
                : isRank2
                ? 'bg-[#E5E5E5]'
                : isRank3
                ? 'bg-[#F0DFC8]'
                : 'bg-[#D6D6D6]';

              const pointsDisplay =
                filterGameId === 'all'
                  ? participant.totalPoints
                  : participant.gameBreakdown?.[filterGameId] || 0;

              return (
                <tr
                  key={participant.id}
                  onClick={() => onSelectParticipant && onSelectParticipant(participant)}
                  className={`${rowBg} transition-colors cursor-pointer group arcade-table-row`}
                >
                  <td className={`py-3 px-2 text-center sticky left-0 ${stickyBg} z-10 border-r-2 border-[#373737] font-pixel font-bold text-xs`}>
                    <div
                      className={`w-9 h-9 mx-auto flex items-center justify-center border-2 border-[#141210] ${
                        isRank1
                          ? 'bg-[#FFD038] text-[#141210] glow-champion-pulse'
                          : isRank2
                          ? 'bg-[#B8B8B8] text-[#141210]'
                          : isRank3
                          ? 'bg-[#A9834D] text-white'
                          : 'bg-[#8B8B8B] text-white'
                      }`}
                    >
                      {isRank1 ? '👑' : `#${participant.rank}`}
                    </div>
                  </td>

                  <td className={`py-3 px-3.5 sticky left-16 ${stickyBg} z-10 border-r-3 border-[#373737]`}>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 mc-slot p-1.5 flex items-center justify-center text-xl shrink-0">
                        <MinecraftEmblem value={participant.avatar} className="w-full h-full" />
                      </div>
                      <div className="min-w-0 pr-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mc font-bold text-sm text-[#141210] truncate group-hover:text-[#2D681B] transition-colors">
                            {participant.name}
                          </span>
                          {participant.xp && (
                            <span
                              className="px-1.5 py-0.2 font-pixel text-[8px] font-bold border border-[#141210] shrink-0"
                              style={{
                                backgroundColor: participant.xp.milestone?.badgeBg || '#3D3730',
                                color: participant.xp.milestone?.textColor || '#FFD038',
                              }}
                              title={`${participant.xp.title} • ${participant.xp.totalXp} XP`}
                            >
                              LV {participant.xp.level}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-[#4A4A4A] truncate">
                          {participant.email || participant.usn}
                        </div>
                      </div>
                    </div>
                  </td>

                  {games.map((g) => {
                    const score = Number(participant.gameBreakdown?.[g.id] || 0);
                    const isFiltered = filterGameId === g.id;
                    const isBest = participant.bestGame === g.name && score > 0;

                    return (
                      <td
                        key={g.id}
                        className={`py-3 px-3 text-center border-r-2 border-[#555555]/40 transition-colors ${
                          isFiltered ? 'bg-[#3C8527]/15 font-bold' : ''
                        }`}
                      >
                        {score > 0 ? (
                          <div className="inline-flex flex-col items-center">
                            <span
                              className={`px-2.5 py-1 border-2 border-[#141210] font-mono font-bold text-xs ${
                                isBest
                                  ? 'bg-[#FFD038] text-[#141210]'
                                  : 'bg-[#E8E8E8] text-[#2D681B]'
                              }`}
                            >
                              {score}
                            </span>
                            {isBest && (
                              <span className="text-[8px] font-pixel text-[#9E6806] font-bold uppercase mt-0.5">
                                ★ BEST
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[#555555] font-mono text-xs font-bold">0</span>
                        )}
                      </td>
                    );
                  })}

                  <td className="py-3 px-4 text-right border-l-3 border-[#373737]">
                    <div className="font-mono text-lg font-bold text-[#141210] leading-none">
                      {pointsDisplay.toLocaleString()}
                      <span className="text-[10px] text-[#2D681B] font-bold ml-1">XP</span>
                    </div>
                    {participant.diffFromFirst > 0 ? (
                      <span className="text-[10px] font-mono text-[#8F1916] font-bold block mt-0.5">
                        -{participant.diffFromFirst} to #1
                      </span>
                    ) : (
                      <span className="text-[10px] font-pixel text-[#2D681B] font-bold block mt-0.5">
                        ★ 1ST PLACE
                      </span>
                    )}
                  </td>

                  {isAdmin && (
                    <td className="py-3 px-2 text-center border-l-2 border-[#373737]">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onOpenQuickScore) onOpenQuickScore(participant.id);
                        }}
                        title={`Score ${participant.name}`}
                        className="mc-btn-gold text-[10px] py-1 px-2.5 flex items-center justify-center gap-1 mx-auto font-bold"
                      >
                        <Plus className="w-3 h-3" />
                        <span>SCORE</span>
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}

            {leaderboard.length === 0 && (
              <tr>
                <td
                  colSpan={games.length + (isAdmin ? 3 : 2)}
                  className="py-12 text-center text-[#373737] font-mono text-xs font-bold bg-[#D6D6D6]"
                >
                  No participants registered yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
