import React from 'react';

export default function AdminArcadeBackground() {
  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 22% 18%, rgba(255, 194, 62, 0.13) 0%, rgba(24, 18, 16, 0.40) 58%, rgba(11, 9, 12, 0.74) 100%)',
      }}
    />
  );
}
