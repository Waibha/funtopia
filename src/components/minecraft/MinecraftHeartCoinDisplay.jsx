import React, { useEffect, useRef, useState } from 'react';

export const DEFAULT_HEART_MAX_COINS = 20;

/**
 * Prominent Minecraft-inspired pixel-art heart displaying the participant's
 * authoritative virtual coin balance inside a proportional red fill meter.
 * - >= 20 coins: 100% full bright red heart
 * - 10 coins: ~50% filled
 * - 0 coins: empty charcoal heart
 */
export default function MinecraftHeartCoinDisplay({
  coins = 0,
  maxCoins = DEFAULT_HEART_MAX_COINS,
  size = 'md', // 'sm' | 'md' | 'lg'
  showLabel = false,
  className = '',
}) {
  const safeCoins = Math.max(0, Number(coins || 0));
  const safeMax = Math.max(1, Number(maxCoins || DEFAULT_HEART_MAX_COINS));
  const fillRatio = Math.max(0, Math.min(1, safeCoins / safeMax));

  const prevCoinsRef = useRef(safeCoins);
  const [pulseState, setPulseState] = useState(null); // { type: 'gain'|'spend', delta: number }

  useEffect(() => {
    const prev = prevCoinsRef.current;
    if (prev !== safeCoins) {
      const delta = safeCoins - prev;
      prevCoinsRef.current = safeCoins;
      setPulseState({ type: delta > 0 ? 'gain' : 'spend', delta });
      const timer = setTimeout(() => setPulseState(null), 900);
      return () => clearTimeout(timer);
    }
  }, [safeCoins]);

  // Stepped Minecraft pixel-heart interior bounding box spans y=2..14 (height=12 inside 18x16 viewBox)
  const interiorTop = 2;
  const interiorHeight = 12;
  const fillHeight = Number((interiorHeight * fillRatio).toFixed(2));
  const fillY = Number((interiorTop + (interiorHeight - fillHeight)).toFixed(2));

  const sizeConfig = {
    sm: {
      box: 'w-9 h-8',
      num: 'text-[11px]',
      wrap: 'px-1.5 py-0.5 gap-1',
      labelText: 'text-[9px]',
    },
    md: {
      box: 'w-12 h-11',
      num: 'text-sm',
      wrap: 'px-2.5 py-1.5 gap-2',
      labelText: 'text-[10px]',
    },
    lg: {
      box: 'w-16 h-14',
      num: 'text-lg',
      wrap: 'px-4 py-2.5 gap-3',
      labelText: 'text-[11px]',
    },
  }[size] || {
    box: 'w-12 h-11',
    num: 'text-sm',
    wrap: 'px-2.5 py-1.5 gap-2',
    labelText: 'text-[10px]',
  };

  const uniqueClipId = useRef(`mc-heart-clip-${Math.random().toString(36).slice(2, 9)}`).current;

  // Pixel path forming authentic Minecraft stepped heart interior (inside 18x16 grid)
  const interiorPath =
    'M3,2 H7 V3 H8 V4 H10 V3 H11 V2 H15 V3 H16 V8 H15 V10 H13 V12 H11 V13 H10 V14 H8 V13 H7 V12 H5 V10 H3 V8 H2 V3 H3 Z';

  // Crisp 1-unit outer black pixel outline around the heart
  const borderPixels = [
    [3, 1, 4, 1],
    [11, 1, 4, 1],
    [2, 2, 1, 1],
    [7, 2, 1, 1],
    [10, 2, 1, 1],
    [15, 2, 1, 1],
    [8, 3, 2, 1],
    [1, 3, 1, 5],
    [16, 3, 1, 5],
    [2, 8, 1, 2],
    [15, 8, 1, 2],
    [3, 10, 2, 1],
    [13, 10, 2, 1],
    [5, 11, 2, 1],
    [11, 11, 2, 1],
    [7, 12, 1, 2],
    [10, 12, 1, 2],
    [8, 14, 2, 1],
  ];

  const isEmpty = safeCoins <= 0;
  const isBonus = safeCoins > safeMax;

  return (
    <div
      title={`Coin Balance: ${safeCoins} Coins`}
      className={`relative inline-flex items-center bg-[#141210] border-2 ${
        pulseState?.type === 'gain'
          ? 'border-[#6CC349] scale-105'
          : pulseState?.type === 'spend'
          ? 'border-[#DF302B] scale-95'
          : isBonus
          ? 'border-[#FFD038]'
          : 'border-[#3A3530]'
      } transition-transform duration-200 select-none ${sizeConfig.wrap} ${className}`}
    >
      <div className={`relative ${sizeConfig.box} flex items-center justify-center shrink-0`}>
        <svg
          viewBox="0 0 18 16"
          className="w-full h-full drop-shadow-[0_2px_0_rgba(0,0,0,0.85)]"
          shapeRendering="crispEdges"
          aria-hidden="true"
        >
          <defs>
            <clipPath id={uniqueClipId}>
              <path d={interiorPath} />
            </clipPath>
          </defs>

          {/* Outer Contrast Ring for visibility on any background */}
          {borderPixels.map(([x, y, w, h], idx) => (
            <rect key={idx} x={x} y={y} width={w} height={h} fill="#0B0908" />
          ))}

          {/* Empty recessed charcoal interior */}
          <path d={interiorPath} fill={isEmpty ? '#484440' : '#2B2422'} />

          {/* Proportional Red Fill clipped strictly inside heart interior */}
          {fillRatio > 0 && (
            <g clipPath={`url(#${uniqueClipId})`}>
              <rect x="0" y={fillY} width="18" height={fillHeight + 1} fill="#D9231E" />
              {/* Rich lower shading for pixel depth */}
              <rect x="0" y={Math.max(fillY, 10)} width="18" height="6" fill="#9E1411" />
              {/* Bright crimson top band */}
              <rect x="0" y={fillY} width="18" height="1.5" fill="#FF4D47" />
              {/* Authentic Minecraft 2x2 white pixel glint when upper-left lobe is filled */}
              {fillRatio >= 0.72 && (
                <>
                  <rect x="4" y="3" width="2" height="1" fill="#FFD2D0" />
                  <rect x="3" y="4" width="1" height="2" fill="#FFFFFF" />
                </>
              )}
            </g>
          )}
        </svg>

        {/* High-contrast centered numeric coin count */}
        <span
          className={`absolute inset-0 flex items-center justify-center font-pixel font-bold text-white leading-none ${sizeConfig.num}`}
          style={{
            textShadow:
              '1px 1px 0 #0B0908, -1px -1px 0 #0B0908, 1px -1px 0 #0B0908, -1px 1px 0 #0B0908, 0 2px 3px rgba(0,0,0,0.9)',
          }}
        >
          {safeCoins}
        </span>
      </div>

      {showLabel && (
        <div className="text-left leading-tight font-mono">
          <span className={`font-pixel text-[#FFD038] font-bold block ${sizeConfig.labelText}`}>
            COINS
          </span>
          <span className="text-[10px] text-[#D6CFC2] font-bold block">
            {isEmpty ? 'EMPTY' : safeCoins >= safeMax ? 'FULL HEART' : `${Math.round(fillRatio * 100)}%`}
          </span>
        </div>
      )}

      {/* Coin delta pop animation */}
      {pulseState && (
        <span
          className={`absolute -top-3 right-0 px-1.5 py-0.5 text-[10px] font-pixel font-bold border border-[#141210] pointer-events-none animate-bounce ${
            pulseState.type === 'gain'
              ? 'bg-[#6CC349] text-[#141210]'
              : 'bg-[#DF302B] text-white'
          }`}
        >
          {pulseState.delta > 0 ? `+${pulseState.delta}` : pulseState.delta}
        </span>
      )}
    </div>
  );
}
