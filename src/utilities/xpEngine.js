/**
 * ARENA X 2.0 — Unified XP & Level Progression Engine
 *
 * ONE authoritative progression number: competition awards, leaderboard totals,
 * profiles, and High Striker rewards all use committed XP directly (1:1).
 * Historical score_transactions (points_delta) map 1:1 to XP with zero silent multiplication.
 */

export const XP_PER_POINT = 1;

export const XP_MILESTONES = [
  { minLevel: 10, title: 'DIAMOND LEGEND', badgeBg: '#1B6E75', badgeBorder: '#4EE2EC', textColor: '#4EE2EC', icon: 'diamond' },
  { minLevel: 7, title: 'EMERALD MASTER', badgeBg: '#1E4D12', badgeBorder: '#55FF55', textColor: '#55FF55', icon: 'emerald' },
  { minLevel: 5, title: 'GOLD CHAMPION', badgeBg: '#6B4806', badgeBorder: '#FFD038', textColor: '#FFD038', icon: 'gold' },
  { minLevel: 4, title: 'REDSTONE ENGINEER', badgeBg: '#6E1412', badgeBorder: '#FF6B66', textColor: '#FFD038', icon: 'command' },
  { minLevel: 3, title: 'IRON CHALLENGER', badgeBg: '#4A4A4A', badgeBorder: '#E6E6E6', textColor: '#FFFFFF', icon: 'stone' },
  { minLevel: 2, title: 'STONE STRIKER', badgeBg: '#3D3730', badgeBorder: '#A8A8A8', textColor: '#E6DFCE', icon: 'cobble' },
  { minLevel: 1, title: 'WOODEN SCOUT', badgeBg: '#4A3118', badgeBorder: '#A9834D', textColor: '#FFD038', icon: 'grass' },
];

/**
 * Calibrated directly to competition XP totals:
 * Lv 1: 0 XP, Lv 2: 25 XP, Lv 3: 60 XP, Lv 4: 105 XP, Lv 5: 160 XP, Lv 6: 225 XP ...
 */
export function xpRequiredForLevel(level) {
  const L = Math.max(1, Math.floor(level));
  if (L <= 1) return 0;
  return 25 * (L - 1) + 5 * (L - 1) * (L - 2);
}

export function getMilestoneForLevel(level) {
  const L = Math.max(1, Math.floor(level));
  return XP_MILESTONES.find((m) => L >= m.minLevel) || XP_MILESTONES[XP_MILESTONES.length - 1];
}

export function calculateXpProgress(authoritativeXp = 0) {
  const totalXp = Math.max(0, Math.round(Number(authoritativeXp || 0)));

  let level = 1;
  while (totalXp >= xpRequiredForLevel(level + 1) && level < 100) {
    level += 1;
  }

  const floorXp = xpRequiredForLevel(level);
  const nextXp = xpRequiredForLevel(level + 1);
  const span = Math.max(1, nextXp - floorXp);
  const currentLevelXp = totalXp - floorXp;
  const xpToNext = Math.max(0, nextXp - totalXp);
  const progressPct = Math.min(100, Math.max(0, Math.round((currentLevelXp / span) * 100)));
  const milestone = getMilestoneForLevel(level);

  const unlockedMilestones = XP_MILESTONES.filter((m) => level >= m.minLevel).slice().reverse();

  return {
    totalXp,
    level,
    floorXp,
    nextXp,
    span,
    currentLevelXp,
    xpToNext,
    progressPct,
    title: milestone.title,
    milestone,
    unlockedMilestones,
  };
}

export function calculateXpTransition(oldXp = 0, newXp = 0) {
  const before = calculateXpProgress(oldXp);
  const after = calculateXpProgress(newXp);
  const xpEarned = Math.max(0, after.totalXp - before.totalXp);
  const leveledUp = after.level > before.level;

  return {
    xpEarned,
    leveledUp,
    oldLevel: before.level,
    newLevel: after.level,
    before,
    after,
  };
}
