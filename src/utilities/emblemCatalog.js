/**
 * Pure JavaScript Minecraft Emblem catalog and fair random allocator
 * (shared cleanly between React UI components, API services, and Node tests).
 */

export const MINECRAFT_EMBLEMS = [
  { id: 'steve', label: 'Steve', role: 'Overworld Hero', accent: '#18A7BA' },
  { id: 'alex', label: 'Alex', role: 'Forest Ranger', accent: '#5AA63C' },
  { id: 'creeper', label: 'Creeper', role: 'Stealth Mob', accent: '#4BA83D' },
  { id: 'slime', label: 'Slime', role: 'Bouncy Cube', accent: '#6DD648' },
  { id: 'enderman', label: 'Enderman', role: 'Void Walker', accent: '#D875F5' },
  { id: 'diamond', label: 'Diamond', role: 'Rare Ore', accent: '#4EE2EC' },
  { id: 'emerald', label: 'Emerald', role: 'Village Gem', accent: '#17DD62' },
  { id: 'tnt', label: 'TNT', role: 'Blast Block', accent: '#DF302B' },
  { id: 'golem', label: 'Iron Golem', role: 'Town Guardian', accent: '#C6C6C6' },
  { id: 'fox', label: 'Fox', role: 'Taiga Scout', accent: '#E57A25' },
];

export function getEmblemMeta(value) {
  const normalized = value === 'iron_golem' ? 'golem' : value;
  return MINECRAFT_EMBLEMS.find((e) => e.id === normalized) || null;
}

/**
 * Automatically selects a random emblem from the catalog for newly registered
 * participants, prioritizing least-assigned emblems so variety stays high.
 */
export function selectRandomAvailableEmblem(existingParticipants = []) {
  const counts = new Map(MINECRAFT_EMBLEMS.map((e) => [e.id, 0]));
  for (const p of existingParticipants || []) {
    const raw = String(p?.avatar || '').trim().toLowerCase();
    const id = raw === 'iron_golem' ? 'golem' : raw;
    if (counts.has(id)) {
      counts.set(id, counts.get(id) + 1);
    }
  }

  let minCount = Infinity;
  for (const c of counts.values()) {
    if (c < minCount) minCount = c;
  }
  const pool = MINECRAFT_EMBLEMS.filter((e) => counts.get(e.id) === minCount);
  const candidates = pool.length > 0 ? pool : MINECRAFT_EMBLEMS;

  let randIdx = 0;
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    randIdx = buf[0] % candidates.length;
  } else {
    randIdx = Math.floor(Math.random() * candidates.length);
  }
  return candidates[randIdx]?.id || 'steve';
}
