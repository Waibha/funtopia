import React from 'react';
import MinecraftEmblem from './minecraft/MinecraftEmblem';

export default function LiveTicker({ activeEvent, transactions = [], participants = [], games = [] }) {
  const recent = transactions.slice(-5).reverse();

  return (
    <div className="bg-[#12100E] border-b-3 border-[#3A3530] py-2 overflow-hidden select-none">
      <div className="max-w-7xl mx-auto px-4 flex items-center">
        {/* Ticker Tag */}
        <div className="flex items-center gap-1.5 bg-[#3C8527] text-white font-pixel text-[10px] px-3 py-1 font-bold shrink-0 mr-4 border-2 border-[#141210]">
          <span className="w-2 h-2 bg-[#55FF55] animate-ping" />
          <span>LIVE LOG</span>
        </div>

        {/* Marquee Content */}
        <div className="overflow-hidden whitespace-nowrap flex items-center text-xs font-mono font-bold">
          <div className="inline-flex items-center gap-8 animate-marquee">
            {recent.map((tx) => {
              const participant = participants.find((p) => p.id === tx.participantId);
              const game = games.find((g) => g.id === tx.gameId);
              const isPositive = Number(tx.pointsDelta) >= 0;

              return (
                <div key={tx.id} className="inline-flex items-center gap-2 text-white">
                  <MinecraftEmblem value={participant?.avatar} className="w-4 h-4 text-base" />
                  <span className="font-mc font-bold text-[#FFD038]">
                    {participant?.name || 'Participant'}
                  </span>
                  <span
                    className={`font-mono text-xs px-2 py-0.5 border border-[#141210] ${
                      isPositive
                        ? 'bg-[#3C8527] text-white font-bold'
                        : 'bg-[#DF302B] text-white font-bold'
                    }`}
                  >
                    {isPositive ? `+${tx.pointsDelta}` : tx.pointsDelta} XP
                  </span>
                  <span className="text-[#B8B0A0]">in</span>
                  <span className="text-[#4EE2EC] font-mc font-bold">{game?.name || 'Game'}</span>
                  <span className="text-[#FFD038] font-bold">◆</span>
                </div>
              );
            })}

            <div className="inline-flex items-center gap-2 text-white">
              <span className="font-pixel text-[10px] text-[#6CC349] uppercase">
                REALM: {activeEvent?.name || 'ARENA X 2.0 CHAMPIONSHIP'}
              </span>
              {activeEvent?.description && (
                <span className="text-[#D6CFC2]">— {activeEvent.description}</span>
              )}
              <span className="text-[#FFD038] font-bold">◆</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
