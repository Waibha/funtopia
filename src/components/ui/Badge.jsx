import React from 'react';

export default function Badge({
  children,
  variant = 'green', // 'pink' | 'cyan' | 'gold' | 'purple' | 'green' | 'red'
  pulse = false,
  size = 'md', // 'sm' | 'md'
  className = '',
}) {
  const variantStyles = {
    pink: 'bg-[#DF302B] text-white border-[#141210]',
    red: 'bg-[#DF302B] text-white border-[#141210]',
    cyan: 'bg-[#4EE2EC] text-[#141210] border-[#141210]',
    gold: 'bg-[#FFD038] text-[#141210] border-[#141210]',
    purple: 'bg-[#3C8527] text-white border-[#141210]',
    green: 'bg-[#3C8527] text-white border-[#141210]',
  };

  const sizeStyles = {
    sm: 'text-[9px] px-2 py-0.5',
    md: 'text-[10px] px-3 py-1',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-pixel uppercase border-2 font-bold tracking-wider ${sizeStyles[size] || sizeStyles.md} ${variantStyles[variant] || variantStyles.green} ${pulse ? 'animate-pulse' : ''} ${className}`}
    >
      {pulse && <span className="w-1.5 h-1.5 bg-current animate-ping" />}
      {children}
    </span>
  );
}
