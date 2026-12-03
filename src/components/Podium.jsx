import React from 'react';
import { soundFx } from '../utilities/soundFx';
import MinecraftBlockIcon from './minecraft/MinecraftBlockIcon';
import MinecraftEmblem from './minecraft/MinecraftEmblem';

export default function Podium({ topParticipants = [], onSelectParticipant }) {
  if (!topParticipants || topParticipants.length < 3) return null;

  const first = topParticipants[0];
  const second = topParticipants[1];
  const third = topParticipants[2];

  const handlePedestalClick = (participant) => {
    soundFx.play('coin');
    if (onSelectParticipant) onSelectParticipant(participant);
  };

  return (
    <div className="relative pt-4 pb-4 px-2 sm:px-4 max-w-4xl mx-auto select-none">
      <div className="flex items-center justify-center gap-3 mb-6">
        <MinecraftBlockIcon type="gold" className="w-7 h-7" />
        <span className="font-pixel text-xs sm:text-sm text-[#FFD038] uppercase tracking-widest font-bold drop-shadow-[2px_2px_0_#141210]">
          CHAMPIONSHIP PODIUM
        </span>
        <MinecraftBlockIcon type="emerald" className="w-7 h-7" />
      </div>

      <div className="grid grid-cols-3 gap-2.5 sm:gap-6 items-end justify-center">
        {/* 2ND PLACE (IRON BLOCK - LEFT) */}
        <div
          onClick={() => handlePedestalClick(second)}
          className="flex flex-col items-center cursor-pointer group"
          role="button"
          tabIndex={0}
          aria-label={`2nd place: ${second.name}`}
          onKeyDown={(e) => e.key === 'Enter' && handlePedestalClick(second)}
        >
          <div className="flex flex-col items-center mb-2.5 group-hover:-translate-y-1.5 transition-transform duration-200">
            <div className="mc-panel-inventory px-3 py-1 text-[10px] font-mono font-bold mb-1.5">
              {second.totalPoints.toLocaleString()} XP
            </div>

            <div className="w-16 h-16 sm:w-20 sm:h-20 mc-slot p-2 flex items-center justify-center text-3xl sm:text-4xl relative group-hover:scale-105 transition-transform duration-200">
              <MinecraftEmblem value={second.avatar} className="w-full h-full" />
              <div className="absolute -top-3 -right-2 bg-[#D8D8D8] text-[#141210] font-pixel text-[10px] px-2 py-0.5 border-2 border-[#141210] font-bold shadow-pixel-sm">
                #2
              </div>
            </div>

            <div className="text-center mt-2">
              <h4 className="font-mc font-bold text-xs sm:text-sm text-white truncate max-w-[100px] sm:max-w-none drop-shadow-[1px_1px_0_#141210]">
                {second.name}
              </h4>
              <p className="font-mono text-[11px] text-[#E6DFCE] truncate max-w-[100px]">
                {second.bestGame}
              </p>
            </div>
          </div>

          <div className="w-full h-36 sm:h-44 mc-panel-stone p-2.5 flex flex-col items-center justify-between">
            <div className="w-full text-center py-1 bg-[#E6E6E6] text-[#141210] font-pixel text-[9px] sm:text-[10px] font-bold border-2 border-[#141210]">
              2ND PLACE
            </div>
            <div className="my-auto text-center">
              <span className="font-mc text-3xl sm:text-4xl text-white font-bold mc-title-stone">
                2
              </span>
            </div>
            <div className="w-full text-[9px] font-pixel text-white text-center bg-[#141210]/70 py-0.5 font-bold">
              IRON TIER
            </div>
          </div>
        </div>

        {/* 1ST PLACE (GOLD & GRASS BLOCK - CENTER) */}
        <div
          onClick={() => handlePedestalClick(first)}
          className="flex flex-col items-center cursor-pointer group z-10 -mx-1 sm:mx-0"
          role="button"
          tabIndex={0}
          aria-label={`1st place: ${first.name}`}
          onKeyDown={(e) => e.key === 'Enter' && handlePedestalClick(first)}
        >
          <div className="flex flex-col items-center mb-3 group-hover:-translate-y-2 transition-transform duration-200">
            <div className="bg-[#3C8527] text-white font-pixel text-[10px] px-3 py-1 border-2 border-[#141210] shadow-pixel-sm font-bold mb-1.5 animate-bounce">
              👑 CHAMPION
            </div>

            <div className="bg-[#FFD038] text-[#141210] px-3.5 py-1 border-2 border-[#141210] text-xs font-mono font-bold mb-1.5 glow-champion-pulse">
              {first.totalPoints.toLocaleString()} XP
            </div>

            <div className="w-20 h-20 sm:w-24 sm:h-24 mc-btn-gold p-2.5 flex items-center justify-center text-4xl sm:text-5xl relative group-hover:scale-105 transition-transform duration-200">
              <MinecraftEmblem value={first.avatar} className="w-full h-full" />
              <div className="absolute -top-3 -right-2 bg-[#DF302B] text-white font-pixel text-xs px-2.5 py-0.5 border-2 border-[#141210] font-bold shadow-pixel-sm">
                #1
              </div>
            </div>

            <div className="text-center mt-2">
              <h3 className="font-mc font-bold text-base sm:text-xl text-[#FFD038] truncate max-w-[130px] sm:max-w-none drop-shadow-[2px_2px_0_#141210]">
                {first.name}
              </h3>
              <p className="font-mono text-xs text-[#EFE9D8] truncate max-w-[130px]">
                Top: {first.bestGame}
              </p>
            </div>
          </div>

          <div className="w-full h-48 sm:h-60 mc-panel-wood p-3 flex flex-col items-center justify-between border-4 border-[#141210] relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-3 mc-grass-strip" />
            <div className="w-full text-center py-1.5 bg-[#FFD038] text-[#141210] font-pixel text-xs font-bold border-2 border-[#141210] mt-2">
              ★ 1ST PLACE ★
            </div>
            <div className="my-auto text-center">
              <span className="font-mc text-5xl sm:text-6xl text-[#FFD038] font-bold mc-title-gold">
                1
              </span>
            </div>
            <div className="w-full text-[10px] font-pixel text-[#FFD038] text-center bg-[#141210]/80 py-1 font-bold">
              REALM RULER
            </div>
          </div>
        </div>

        {/* 3RD PLACE (OAK / COPPER TIER - RIGHT) */}
        <div
          onClick={() => handlePedestalClick(third)}
          className="flex flex-col items-center cursor-pointer group"
          role="button"
          tabIndex={0}
          aria-label={`3rd place: ${third.name}`}
          onKeyDown={(e) => e.key === 'Enter' && handlePedestalClick(third)}
        >
          <div className="flex flex-col items-center mb-2.5 group-hover:-translate-y-1.5 transition-transform duration-200">
            <div className="mc-panel-inventory px-3 py-1 text-[10px] font-mono font-bold mb-1.5">
              {third.totalPoints.toLocaleString()} XP
            </div>

            <div className="w-16 h-16 sm:w-20 sm:h-20 mc-slot p-2 flex items-center justify-center text-3xl sm:text-4xl relative group-hover:scale-105 transition-transform duration-200">
              <MinecraftEmblem value={third.avatar} className="w-full h-full" />
              <div className="absolute -top-3 -right-2 bg-[#A9834D] text-white font-pixel text-[10px] px-2 py-0.5 border-2 border-[#141210] font-bold shadow-pixel-sm">
                #3
              </div>
            </div>

            <div className="text-center mt-2">
              <h4 className="font-mc font-bold text-xs sm:text-sm text-white truncate max-w-[100px] sm:max-w-none drop-shadow-[1px_1px_0_#141210]">
                {third.name}
              </h4>
              <p className="font-mono text-[11px] text-[#E6DFCE] truncate max-w-[100px]">
                {third.bestGame}
              </p>
            </div>
          </div>

          <div className="w-full h-28 sm:h-36 mc-dirt-strip p-2.5 flex flex-col items-center justify-between border-x-4 border-t-4 border-[#141210]">
            <div className="w-full text-center py-1 bg-[#E6E6E6] text-[#141210] font-pixel text-[9px] sm:text-[10px] font-bold border-2 border-[#141210]">
              3RD PLACE
            </div>
            <div className="my-auto text-center">
              <span className="font-mc text-2xl sm:text-3xl text-[#FFD038] font-bold mc-title-gold">
                3
              </span>
            </div>
            <div className="w-full text-[9px] font-pixel text-white text-center bg-[#141210]/70 py-0.5 font-bold">
              PODIUM
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
