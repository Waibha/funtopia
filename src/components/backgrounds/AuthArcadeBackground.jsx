import React from 'react';

export default function AuthArcadeBackground() {
  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 30% 25%, rgba(255, 224, 130, 0.14) 0%, rgba(16, 18, 22, 0.42) 60%, rgba(10, 10, 14, 0.72) 100%)',
      }}
    />
  );
}
