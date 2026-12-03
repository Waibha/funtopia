import React from 'react';

export default function Card({
  children,
  variant = 'default', // 'default' | 'light' | 'pink' | 'cyan' | 'gold' | 'hologram'
  className = '',
  ...props
}) {
  const variantStyles = {
    default: 'mc-panel-obsidian text-white',
    light: 'mc-panel-inventory text-[#141210]',
    pink: 'mc-panel-obsidian border-[#DF302B] text-white',
    cyan: 'mc-panel-obsidian border-[#4EE2EC] text-white',
    gold: 'mc-panel-wood border-[#FFD038] text-white',
    hologram: 'mc-panel-obsidian text-[#EFE9D8]',
  };

  return (
    <div
      className={`relative p-6 transition-all duration-200 ${variantStyles[variant] || variantStyles.default} ${className}`}
      {...props}
    >
      <div className="relative z-10">{children}</div>
    </div>
  );
}
