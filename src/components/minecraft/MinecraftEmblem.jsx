import React from 'react';
import {
  MINECRAFT_EMBLEMS,
  getEmblemMeta,
  selectRandomAvailableEmblem,
} from '../../utilities/emblemCatalog';

export { MINECRAFT_EMBLEMS, getEmblemMeta, selectRandomAvailableEmblem };

/**
 * Crisp 16x16 Minecraft Character & Item Emblem Renderer.
 * Gracefully renders legacy emojis if present in existing database rows.
 */
export default function MinecraftEmblem({ value = 'steve', className = 'w-8 h-8' }) {
  const raw = typeof value === 'string' ? value.trim() : 'steve';
  const id = raw === 'iron_golem' ? 'golem' : raw;

  if (id === 'steve') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-label="Steve">
        <rect width="16" height="16" fill="#E3B08C" />
        <rect width="16" height="4" fill="#3C2617" />
        <rect x="0" y="4" width="2" height="2" fill="#3C2617" />
        <rect x="14" y="4" width="2" height="2" fill="#3C2617" />
        <rect x="2" y="7" width="2" height="2" fill="#FFFFFF" />
        <rect x="4" y="7" width="2" height="2" fill="#4B5BD7" />
        <rect x="10" y="7" width="2" height="2" fill="#4B5BD7" />
        <rect x="12" y="7" width="2" height="2" fill="#FFFFFF" />
        <rect x="6" y="9" width="4" height="2" fill="#C58A68" />
        <rect x="4" y="11" width="2" height="4" fill="#5D3620" />
        <rect x="10" y="11" width="2" height="4" fill="#5D3620" />
        <rect x="6" y="13" width="4" height="2" fill="#5D3620" />
        <rect x="6" y="11" width="4" height="2" fill="#9B5D4A" />
      </svg>
    );
  }

  if (id === 'alex') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-label="Alex">
        <rect width="16" height="16" fill="#F5CBA7" />
        <rect width="16" height="4" fill="#E07024" />
        <rect x="0" y="4" width="3" height="3" fill="#E07024" />
        <rect x="13" y="4" width="3" height="3" fill="#E07024" />
        <rect x="0" y="7" width="2" height="4" fill="#C95912" />
        <rect x="2" y="7" width="2" height="2" fill="#FFFFFF" />
        <rect x="4" y="7" width="2" height="2" fill="#3F8E33" />
        <rect x="10" y="7" width="2" height="2" fill="#3F8E33" />
        <rect x="12" y="7" width="2" height="2" fill="#FFFFFF" />
        <rect x="6" y="9" width="4" height="2" fill="#DE9D76" />
        <rect x="6" y="12" width="4" height="2" fill="#C46F5A" />
      </svg>
    );
  }

  if (id === 'creeper') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-label="Creeper">
        <rect width="16" height="16" fill="#4FA83D" />
        <rect x="0" y="0" width="4" height="4" fill="#63BD4F" />
        <rect x="8" y="0" width="4" height="4" fill="#3E8F2E" />
        <rect x="12" y="4" width="4" height="4" fill="#6ED156" />
        <rect x="0" y="10" width="4" height="6" fill="#3B872B" />
        <rect x="10" y="12" width="6" height="4" fill="#5CB848" />
        <rect x="2" y="4" width="4" height="4" fill="#111111" />
        <rect x="10" y="4" width="4" height="4" fill="#111111" />
        <rect x="6" y="8" width="4" height="3" fill="#111111" />
        <rect x="4" y="10" width="8" height="3" fill="#111111" />
        <rect x="4" y="13" width="2" height="2" fill="#111111" />
        <rect x="10" y="13" width="2" height="2" fill="#111111" />
      </svg>
    );
  }

  if (id === 'slime') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-label="Slime">
        <rect width="16" height="16" fill="#82E35D" />
        <rect x="0" y="0" width="16" height="2" fill="#9AF277" />
        <rect x="2" y="2" width="12" height="12" fill="#58B839" />
        <rect x="3" y="3" width="10" height="10" fill="#6ED64C" />
        <rect x="3" y="5" width="3" height="3" fill="#193D10" />
        <rect x="10" y="5" width="3" height="3" fill="#193D10" />
        <rect x="4" y="10" width="2" height="1" fill="#193D10" />
        <rect x="10" y="10" width="2" height="1" fill="#193D10" />
        <rect x="6" y="11" width="4" height="2" fill="#193D10" />
        <rect x="2" y="13" width="12" height="1" fill="#46962C" />
      </svg>
    );
  }

  if (id === 'enderman') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-label="Enderman">
        <rect width="16" height="16" fill="#16141A" />
        <rect x="0" y="0" width="4" height="4" fill="#1E1B24" />
        <rect x="10" y="10" width="6" height="6" fill="#1D1922" />
        <rect x="1" y="7" width="5" height="2" fill="#CC58F2" />
        <rect x="2" y="7" width="3" height="2" fill="#F8C8FF" />
        <rect x="10" y="7" width="5" height="2" fill="#CC58F2" />
        <rect x="11" y="7" width="3" height="2" fill="#F8C8FF" />
      </svg>
    );
  }

  if (id === 'diamond') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-label="Diamond">
        <rect width="16" height="16" fill="#1E2B33" />
        <rect x="5" y="2" width="6" height="1" fill="#156B78" />
        <rect x="3" y="3" width="10" height="2" fill="#35D2E3" />
        <rect x="2" y="5" width="12" height="6" fill="#4EE2EC" />
        <rect x="4" y="4" width="4" height="5" fill="#B8FBFF" />
        <rect x="3" y="11" width="10" height="2" fill="#1FA7B8" />
        <rect x="5" y="13" width="6" height="1" fill="#136875" />
      </svg>
    );
  }

  if (id === 'emerald') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-label="Emerald">
        <rect width="16" height="16" fill="#18291C" />
        <rect x="5" y="2" width="6" height="1" fill="#0B5325" />
        <rect x="4" y="3" width="8" height="1" fill="#17DD62" />
        <rect x="3" y="4" width="10" height="8" fill="#0FA648" />
        <rect x="4" y="4" width="3" height="6" fill="#7AFFAA" />
        <rect x="6" y="5" width="4" height="6" fill="#17DD62" />
        <rect x="4" y="12" width="8" height="1" fill="#0B7D35" />
        <rect x="5" y="13" width="6" height="1" fill="#08401C" />
      </svg>
    );
  }

  if (id === 'tnt') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-label="TNT">
        <rect width="16" height="16" fill="#CE2D27" />
        <rect x="0" y="0" width="4" height="16" fill="#B8221D" />
        <rect x="12" y="0" width="4" height="16" fill="#DF423C" />
        <rect x="0" y="5" width="16" height="6" fill="#F2EFE9" />
        {/* T */}
        <rect x="2" y="6" width="3" height="1" fill="#141210" />
        <rect x="3" y="7" width="1" height="3" fill="#141210" />
        {/* N */}
        <rect x="6" y="6" width="1" height="4" fill="#141210" />
        <rect x="7" y="7" width="1" height="1" fill="#141210" />
        <rect x="8" y="8" width="1" height="1" fill="#141210" />
        <rect x="9" y="6" width="1" height="4" fill="#141210" />
        {/* T */}
        <rect x="11" y="6" width="3" height="1" fill="#141210" />
        <rect x="12" y="7" width="1" height="3" fill="#141210" />
      </svg>
    );
  }

  if (id === 'golem') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-label="Iron Golem">
        <rect width="16" height="16" fill="#B8B4AC" />
        <rect x="0" y="0" width="5" height="3" fill="#498A3A" />
        <rect x="11" y="0" width="5" height="2" fill="#5CA34A" />
        <rect x="2" y="5" width="12" height="2" fill="#6E6A63" />
        <rect x="2" y="7" width="3" height="2" fill="#D9453B" />
        <rect x="11" y="7" width="3" height="2" fill="#D9453B" />
        <rect x="6" y="8" width="4" height="6" fill="#9E9A92" />
        <rect x="6" y="13" width="4" height="1" fill="#6E6A63" />
      </svg>
    );
  }

  if (id === 'fox') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-label="Fox">
        <rect width="16" height="16" fill="#E57A25" />
        <rect x="1" y="0" width="3" height="3" fill="#453020" />
        <rect x="12" y="0" width="3" height="3" fill="#453020" />
        <rect x="2" y="7" width="2" height="2" fill="#111111" />
        <rect x="4" y="7" width="1" height="2" fill="#FFFFFF" />
        <rect x="12" y="7" width="2" height="2" fill="#111111" />
        <rect x="11" y="7" width="1" height="2" fill="#FFFFFF" />
        <rect x="0" y="10" width="5" height="6" fill="#F2EFE9" />
        <rect x="11" y="10" width="5" height="6" fill="#F2EFE9" />
        <rect x="5" y="11" width="6" height="5" fill="#F2EFE9" />
        <rect x="6" y="12" width="4" height="3" fill="#1E1916" />
      </svg>
    );
  }

  // Fallback for legacy emoji/text avatars
  return (
    <span className={`inline-flex items-center justify-center leading-none ${className}`} role="img" aria-label="Avatar">
      {id || '⛏️'}
    </span>
  );
}
