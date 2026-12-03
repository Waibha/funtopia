import React from 'react';

/**
 * Crisp 16x16 pixel SVG block & inventory icons (shape-rendering="crispEdges")
 */
export default function MinecraftBlockIcon({ type = 'grass', className = 'w-6 h-6' }) {
  if (type === 'emerald') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
        <rect x="5" y="2" width="6" height="1" fill="#0B5325" />
        <rect x="4" y="3" width="8" height="1" fill="#17DD62" />
        <rect x="3" y="4" width="10" height="8" fill="#0FA648" />
        <rect x="4" y="4" width="3" height="6" fill="#55FF88" />
        <rect x="6" y="5" width="4" height="6" fill="#17DD62" />
        <rect x="4" y="12" width="8" height="1" fill="#0B7D35" />
        <rect x="5" y="13" width="6" height="1" fill="#08401C" />
      </svg>
    );
  }

  if (type === 'gold') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
        <rect x="4" y="3" width="8" height="10" fill="#B87309" />
        <rect x="5" y="4" width="6" height="8" fill="#FFD038" />
        <rect x="5" y="4" width="4" height="3" fill="#FFF3A8" />
        <rect x="3" y="5" width="1" height="6" fill="#9E5E04" />
        <rect x="12" y="5" width="1" height="6" fill="#9E5E04" />
      </svg>
    );
  }

  if (type === 'command') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
        <rect width="16" height="16" fill="#9E6A4E" />
        <rect x="1" y="1" width="14" height="14" fill="#B57E62" />
        <rect x="3" y="3" width="10" height="10" fill="#463834" />
        <rect x="5" y="5" width="6" height="6" fill="#2A2422" />
        <rect x="6" y="6" width="4" height="4" fill="#55E2CC" />
        <rect x="7" y="7" width="2" height="2" fill="#E4FFFA" />
      </svg>
    );
  }

  if (type === 'torch') {
    return (
      <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
        <rect x="7" y="2" width="2" height="2" fill="#FFF8B8" />
        <rect x="6" y="4" width="4" height="2" fill="#FFA726" />
        <rect x="7" y="6" width="2" height="8" fill="#7C5331" />
        <rect x="7" y="8" width="2" height="2" fill="#5C3B1E" />
      </svg>
    );
  }

  // Default: Isometric-look / Classic Grass Block
  return (
    <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
      <rect width="16" height="16" fill="#774F2D" />
      <rect x="2" y="8" width="3" height="3" fill="#5E3D21" />
      <rect x="10" y="10" width="4" height="3" fill="#8B5F39" />
      <rect x="5" y="12" width="3" height="2" fill="#4D3018" />
      <rect width="16" height="5" fill="#55A832" />
      <rect x="0" y="0" width="16" height="2" fill="#6CC349" />
      <rect x="1" y="5" width="3" height="2" fill="#49962B" />
      <rect x="7" y="5" width="4" height="2" fill="#55A832" />
      <rect x="13" y="5" width="2" height="3" fill="#3C8527" />
    </svg>
  );
}
