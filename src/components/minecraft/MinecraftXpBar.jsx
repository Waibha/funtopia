import React from 'react';
import MinecraftBlockIcon from './MinecraftBlockIcon';
import { calculateXpProgress } from '../../utilities/xpEngine';

/**
 * Authentic Minecraft segmented lime-green Experience (XP) bar + Level orb badge.
 */
export default function MinecraftXpBar({ totalPoints = 0, compact = false, showMilestones = false }) {
  const xp = calculateXpProgress(totalPoints);

  return (
    <div className={compact ? 'space-y-1' : 'space-y-2'}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 font-pixel text-[9px] font-bold border-2 border-[#141210]"
            style={{
              backgroundColor: xp.milestone.badgeBg,
              color: xp.milestone.textColor,
            }}
          >
            <MinecraftBlockIcon type={xp.milestone.icon} className="w-3 h-3" />
            <span>LV {xp.level}</span>
          </span>
          <span className="font-pixel text-[9px] text-[#FFD038] font-bold uppercase tracking-wider">
            {xp.title}
          </span>
        </div>

        <span className="font-mono text-[11px] font-bold text-[#80FF20]">
          {xp.totalXp.toLocaleString()} XP
          {!compact && (
            <span className="text-[#B8B0A0] ml-1.5 font-normal">
              ({xp.xpToNext} to Lv {xp.level + 1})
            </span>
          )}
        </span>
      </div>

      {/* Classic Minecraft Segmented XP Bar */}
      <div className="relative h-3.5 bg-[#12100E] border-2 border-[#141210] shadow-inner overflow-hidden">
        <div
          className="h-full transition-all duration-700 ease-out"
          style={{
            width: `${xp.progressPct}%`,
            background: 'linear-gradient(180deg, #98FF4B 0%, #55FF55 45%, #2D8A1E 100%)',
            boxShadow: '0 0 8px rgba(128, 255, 32, 0.45)',
          }}
        />
        {/* 10 Minecraft notch dividers */}
        <div className="absolute inset-0 grid grid-cols-10 pointer-events-none">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="border-r border-[#141210]/70 last:border-r-0" />
          ))}
        </div>
      </div>

      {showMilestones && (
        <div className="flex items-center gap-1.5 flex-wrap pt-1">
          {xp.unlockedMilestones.map((m) => (
            <span
              key={m.title}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[9px] font-mono font-bold border border-[#141210]"
              style={{ backgroundColor: m.badgeBg, color: m.textColor }}
            >
              <MinecraftBlockIcon type={m.icon} className="w-2.5 h-2.5" />
              {m.title}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
