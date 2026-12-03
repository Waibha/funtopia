import React from 'react';

export default function CosmicBackground() {
  return (
    <div
      className="fixed inset-0 pointer-events-none z-0"
      style={{
        background:
          'linear-gradient(180deg, rgba(16, 14, 11, 0.52) 0%, rgba(18, 15, 11, 0.72) 100%)',
      }}
    />
  );
}
