import React from 'react';

export default function ParticipantArcadeBackground() {
  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 70% 15%, rgba(62, 228, 240, 0.12) 0%, rgba(14, 24, 20, 0.34) 55%, rgba(9, 12, 16, 0.68) 100%)',
      }}
    />
  );
}
