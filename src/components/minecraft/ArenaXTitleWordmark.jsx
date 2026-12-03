import React from 'react';

/**
 * Pixel-matched vector wordmark for the landing page "ARENA X 2.0" hero title,
 * crafted directly from the provided reference sheet:
 * - Warm stone-taupe face gradient (#CBBDBA -> #B9AEAA)
 * - Dark charcoal lower bevel (#3E3937)
 * - Crisp black outer block frame & stepped cutouts (#070606)
 * - Creeper-faced 'A' and subtle etched stone crack lines
 */

const STONE_CRACK_DARK = '#6A615E';
const STONE_CRACK_LIGHT = '#DCD3CE';

function Crack({ d }) {
  return (
    <g fill="none" strokeLinecap="square" strokeLinejoin="miter">
      <path d={d} stroke={STONE_CRACK_LIGHT} strokeWidth="1.2" transform="translate(0.9, 0.9)" opacity="0.65" />
      <path d={d} stroke={STONE_CRACK_DARK} strokeWidth="1.2" />
    </g>
  );
}

function SolidStoneGlyph({
  width = 62,
  cutouts = [],
  cracks = [],
  extra = null,
}) {
  return (
    <g>
      {/* Crisp black outer block */}
      <rect x="0" y="0" width={width} height="96" fill="#070606" />
      {/* Inner upper stone face */}
      <rect x="5" y="5" width={width - 10} height="66" fill="url(#arenaRefStoneFace)" />
      {/* Top & left subtle bevel highlight */}
      <rect x="5" y="5" width={width - 10} height="1.5" fill="#E3DAD5" opacity="0.7" />
      <rect x="5" y="5" width="1.5" height="66" fill="#E3DAD5" opacity="0.55" />
      {/* Lower 3D charcoal bevel */}
      <rect x="5" y="71" width={width - 10} height="20" fill="#3E3937" />
      <rect x="5" y="71" width={width - 10} height="1" fill="#2A2625" opacity="0.65" />
      {/* Stone fracture lines */}
      {cracks.map((d, idx) => (
        <Crack key={idx} d={d} />
      ))}
      {/* Optional custom glyph details (e.g. Creeper face) */}
      {extra}
      {/* Crisp black letter cutouts */}
      {cutouts.map(([cx, cy, cw, ch], idx) => (
        <rect key={idx} x={cx} y={cy} width={cw} height={ch} fill="#070606" />
      ))}
    </g>
  );
}

function GlyphA({ x }) {
  return (
    <g transform={`translate(${x}, 0)`}>
      <SolidStoneGlyph
        width={62}
        cutouts={[
          // Bottom leg gap extending cleanly to base
          [28, 50, 6, 46],
        ]}
        cracks={[
          'M 5 29 H 13',
          'M 57 49 H 44 V 44',
          'M 16 64 V 80',
        ]}
        extra={
          <g fill="#070606">
            {/* Creeper face inside letter A */}
            <rect x="18" y="18" width="8" height="8" />
            <rect x="36" y="18" width="8" height="8" />
            <rect x="26" y="26" width="10" height="9" />
            <rect x="22" y="31" width="4" height="11" />
            <rect x="36" y="31" width="4" height="11" />
          </g>
        }
      />
    </g>
  );
}

function GlyphR({ x }) {
  return (
    <g transform={`translate(${x}, 0)`}>
      <SolidStoneGlyph
        width={64}
        cutouts={[
          [29, 20, 6, 12],
          [50, 36, 14, 6],
          [29, 49, 6, 47],
        ]}
        cracks={[
          'M 14 5 V 28 H 22',
          'M 22 57 H 44',
          'M 18 57 V 80',
        ]}
      />
    </g>
  );
}

function GlyphE({ x }) {
  return (
    <g transform={`translate(${x}, 0)`}>
      <SolidStoneGlyph
        width={62}
        cutouts={[
          [26, 21, 36, 11],
          [26, 46, 36, 12],
        ]}
        cracks={[
          'M 5 57 H 16 V 79',
          'M 45 58 V 65 H 37 V 79',
        ]}
      />
    </g>
  );
}

function GlyphN({ x }) {
  return (
    <g transform={`translate(${x}, 0)`}>
      {/* Left & right vertical outer pillars preserving open top notch and open bottom leg split */}
      <path
        d="M0 0 H31 V15 H37 V0 H69 V96 H37 V78 H31 V96 H0 Z"
        fill="#070606"
      />
      {/* Diagonal stepped stone face inside N (connects top-left -> bottom-right) */}
      <path
        d="M5 5 H27 V20 H36 V34 H42 V5 H64 V71 H42 V55 H35 V41 H27 V71 H5 Z"
        fill="url(#arenaRefStoneFace)"
      />
      {/* Top & left subtle bevel highlights */}
      <rect x="5" y="5" width="22" height="1.5" fill="#E3DAD5" opacity="0.7" />
      <rect x="42" y="5" width="22" height="1.5" fill="#E3DAD5" opacity="0.7" />
      <rect x="5" y="5" width="1.5" height="66" fill="#E3DAD5" opacity="0.55" />
      {/* Left & right dark lower bevels */}
      <rect x="5" y="71" width="22" height="20" fill="#3E3937" />
      <rect x="42" y="71" width="22" height="20" fill="#3E3937" />
      {/* Stepped diagonal inner cutouts forming the N */}
      <rect x="27" y="15" width="15" height="5" fill="#070606" />
      <rect x="36" y="15" width="6" height="19" fill="#070606" />
      <rect x="27" y="41" width="8" height="14" fill="#070606" />
      <rect x="27" y="55" width="15" height="23" fill="#070606" />
      {/* Reference stone cracks inside N */}
      <Crack d="M 15 17 H 27" />
      <Crack d="M 42 17 H 64" />
      <Crack d="M 5 52 H 27" />
      <Crack d="M 35 52 H 53 V 79" />
      <Crack d="M 15 65 V 82" />
    </g>
  );
}

function GlyphX({ x }) {
  return (
    <g transform={`translate(${x}, 0)`}>
      <SolidStoneGlyph
        width={62}
        cutouts={[
          [28, 5, 6, 19],
          [0, 33, 19, 6],
          [43, 33, 19, 6],
          [28, 53, 6, 43],
        ]}
        cracks={[
          'M 14 5 V 20 H 24',
          'M 34 57 H 44 V 79',
          'M 13 82 H 23',
        ]}
      />
    </g>
  );
}

function Glyph2({ x }) {
  return (
    <g transform={`translate(${x}, 0)`}>
      <SolidStoneGlyph
        width={62}
        cutouts={[
          [0, 19, 34, 10],
          [26, 46, 36, 12],
        ]}
        cracks={[
          'M 45 5 V 25 H 57',
          'M 18 79 V 56 H 26',
        ]}
      />
    </g>
  );
}

function GlyphDot({ x }) {
  return (
    <g transform={`translate(${x}, 0)`}>
      <rect x="0" y="68" width="22" height="28" fill="#070606" />
      <rect x="5" y="73" width="12" height="10" fill="url(#arenaRefStoneFace)" />
      <rect x="5" y="73" width="12" height="1.5" fill="#E3DAD5" opacity="0.7" />
      <rect x="5" y="83" width="12" height="8" fill="#3E3937" />
    </g>
  );
}

function Glyph0({ x }) {
  return (
    <g transform={`translate(${x}, 0)`}>
      <SolidStoneGlyph
        width={62}
        cutouts={[
          [28, 19, 6, 32],
        ]}
        cracks={[
          'M 34 29 H 57',
          'M 5 44 H 17 V 54 H 28',
        ]}
      />
    </g>
  );
}

export default function ArenaXTitleWordmark({ className = '' }) {
  return (
    <svg
      viewBox="0 0 623 96"
      role="img"
      aria-label="ARENA X 2.0"
      className={className}
      style={{
        filter: 'drop-shadow(0 8px 14px rgba(0, 0, 0, 0.72))',
        shapeRendering: 'crispEdges',
      }}
    >
      <defs>
        <linearGradient id="arenaRefStoneFace" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#CCC0BB" />
          <stop offset="55%" stopColor="#C2B6B0" />
          <stop offset="100%" stopColor="#B9AEAA" />
        </linearGradient>
      </defs>

      {/* ARENA */}
      <GlyphA x={0} />
      <GlyphR x={69} />
      <GlyphE x={140} />
      <GlyphN x={209} />
      <GlyphA x={285} />

      {/* X */}
      <GlyphX x={375} />

      {/* 2.0 */}
      <Glyph2 x={465} />
      <GlyphDot x={533} />
      <Glyph0 x={561} />
    </svg>
  );
}
