import React from 'react';
import { playArcadeSound } from '../../utilities/sound';

export default function Button({
  children,
  variant = 'green', // 'pink' | 'cyan' | 'gold' | 'purple' | 'green' | 'ghost'
  size = 'md', // 'sm' | 'md' | 'lg'
  sound = 'blip',
  className = '',
  disabled = false,
  onClick,
  type = 'button',
  ...props
}) {
  const handleClick = (e) => {
    if (disabled) return;
    if (sound) playArcadeSound(sound);
    if (onClick) onClick(e);
  };

  const sizeStyles = {
    sm: 'text-[10px] px-3 py-1.5 gap-1.5',
    md: 'text-xs px-5 py-2.5 gap-2',
    lg: 'text-sm px-7 py-3.5 gap-2.5',
  };

  const variantStyles = {
    green: 'mc-btn-green',
    purple: 'mc-btn-green',
    gold: 'mc-btn-gold',
    cyan: 'mc-btn-stone',
    pink: 'mc-btn-red',
    ghost: 'mc-btn-stone',
  };

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={handleClick}
      className={`${variantStyles[variant] || 'mc-btn-green'} ${sizeStyles[size] || sizeStyles.md} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
