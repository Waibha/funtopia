import React, { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import MinecraftBlockIcon from './MinecraftBlockIcon';
import { soundFx } from '../../utilities/soundFx';

/**
 * Minimal, non-intrusive visual celebration when an authorised coordinator
 * confirms a positive coin refill (`admin_grant`). Never grants coins itself.
 */
export default function DrumstickRefillBanner({ refillEvent, onDismiss }) {
  const [biteStep, setBiteStep] = useState(0);

  useEffect(() => {
    if (!refillEvent) return;
    setBiteStep(0);
    soundFx.play('eatDrumstick');

    const t1 = setTimeout(() => setBiteStep(1), 320);
    const t2 = setTimeout(() => setBiteStep(2), 680);
    const t3 = setTimeout(() => {
      setBiteStep(3);
      soundFx.play('regenPop');
    }, 1020);

    const autoClose = setTimeout(() => {
      if (onDismiss) onDismiss();
    }, 6500);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(autoClose);
    };
  }, [refillEvent?.id]);

  if (!refillEvent) return null;

  return (
    <div
      className="fixed bottom-5 right-4 z-50 max-w-sm w-[calc(100%-2rem)] mc-panel-obsidian p-3.5 border-3 border-[#FFD038] shadow-pixel-lg select-none"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3">
        {/* Small pixel character munching a drumstick */}
        <div className="w-14 h-14 bg-[#141210] border-2 border-[#3A3530] flex items-center justify-center relative shrink-0 overflow-hidden">
          <svg viewBox="0 0 48 48" className="w-12 h-12" shapeRendering="crispEdges">
            {/* Character Head & Torso */}
            <rect x="14" y="10" width="16" height="16" fill="#E3B08C" />
            <rect x="14" y="10" width="16" height="4" fill="#3C2617" />
            <rect x="18" y="17" width="3" height="2" fill="#4B5BD7" />
            <rect x="25" y="17" width="3" height="2" fill="#4B5BD7" />
            <rect x="12" y="26" width="20" height="16" fill="#18A7BA" />
            {/* Animated Drumstick moving up to mouth */}
            <g
              style={{
                transformOrigin: '28px 30px',
                transform:
                  biteStep === 1
                    ? 'translate(-4px, -6px) rotate(-14deg)'
                    : biteStep === 2
                    ? 'translate(-6px, -8px) rotate(-22deg)'
                    : biteStep === 3
                    ? 'scale(0.85) translate(-3px, -5px)'
                    : 'translate(0, 0)',
                transition: 'transform 0.22s ease-out',
              }}
            >
              {/* Bone */}
              <rect x="33" y="26" width="8" height="3" fill="#F3EDE0" />
              {/* Crispy Drumstick Meat */}
              <rect x="25" y="22" width="10" height="9" fill="#B85D1E" />
              <rect x="26" y="23" width="6" height="5" fill="#D97A2E" />
            </g>
          </svg>
          {biteStep >= 2 && (
            <Sparkles className="w-4 h-4 text-[#55FF55] absolute top-1 right-1 animate-ping" />
          )}
        </div>

        <div className="min-w-0 flex-grow">
          <div className="flex items-center gap-1.5">
            <span className="font-pixel text-[9px] bg-[#3C8527] text-white px-1.5 py-0.5 border border-[#141210]">
              POUCH REFILLED
            </span>
          </div>
          <div className="font-mc font-bold text-base text-[#FFD038] flex items-center gap-1.5 mt-1">
            <MinecraftBlockIcon type="gold" className="w-4 h-4 shrink-0" />
            <span>+{refillEvent.amountDelta} COINS</span>
            <span className="text-[#55FF55] text-xs font-mono">
              ({refillEvent.newBalance} total)
            </span>
          </div>
          <p className="font-mono text-[10px] text-[#EFE9D8] truncate mt-0.5">
            {refillEvent.reason || 'Confirmed coordinator top-up'}
          </p>
        </div>

        <button
          onClick={onDismiss}
          className="mc-btn-stone p-1 self-start shrink-0"
          aria-label="Dismiss coin refill notice"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
