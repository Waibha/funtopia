import React from 'react';
import Card from './Card';

export default function StatCard({
  title,
  value,
  subtext,
  icon: Icon,
  variant = 'cyan',
  trend,
  className = '',
}) {
  const accentColors = {
    cyan: { text: 'text-[#4EE2EC]', iconBg: 'bg-[#141210] text-[#4EE2EC] border-[#4EE2EC]' },
    pink: { text: 'text-[#DF302B]', iconBg: 'bg-[#141210] text-[#DF302B] border-[#DF302B]' },
    gold: { text: 'text-[#FFD038]', iconBg: 'bg-[#141210] text-[#FFD038] border-[#FFD038]' },
    purple: { text: 'text-[#6CC349]', iconBg: 'bg-[#141210] text-[#6CC349] border-[#6CC349]' },
  }[variant] || { text: 'text-[#FFD038]', iconBg: 'bg-[#141210] text-[#FFD038] border-[#FFD038]' };

  return (
    <Card variant={variant} className={`overflow-hidden ${className}`}>
      <div className="flex items-start justify-between">
        <div>
          <span className="text-xs uppercase font-pixel font-bold tracking-wider text-[#B8B0A0] block mb-1">
            {title}
          </span>
          <div className={`text-2xl sm:text-3xl font-mc font-bold ${accentColors.text}`}>
            {value}
          </div>
          {subtext && (
            <p className="text-xs text-[#D6CFC2] mt-2 font-mono flex items-center gap-1.5">
              {trend && (
                <span className={trend.startsWith('+') ? 'text-[#55FF55]' : 'text-[#FFD038]'}>
                  {trend}
                </span>
              )}
              {subtext}
            </p>
          )}
        </div>
        {Icon && (
          <div className={`p-3 border-2 ${accentColors.iconBg}`}>
            <Icon className="w-6 h-6" />
          </div>
        )}
      </div>
    </Card>
  );
}
