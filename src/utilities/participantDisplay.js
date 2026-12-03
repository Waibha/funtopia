/**
 * Shared participant identity, duplicate-name disambiguation (#001, #002),
 * and search utilities for Admin, Game History, Scoring, and Coins views.
 */

export function normalizeNamePart(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizeNameKey(value) {
  return normalizeNamePart(value).toLowerCase();
}

export function getParticipantFullName(participant) {
  if (!participant) return 'Unknown Player';
  const combined = normalizeNamePart(
    participant.name ||
      [participant.firstName ?? participant.first_name, participant.lastName ?? participant.last_name]
        .filter(Boolean)
        .join(' ')
  );
  return combined || participant.usn || participant.id || 'Unknown Player';
}

export function getParticipantFirstAndLast(participant) {
  const first = normalizeNamePart(participant?.firstName ?? participant?.first_name);
  const last = normalizeNamePart(participant?.lastName ?? participant?.last_name);
  if (first || last) {
    return { firstName: first, lastName: last };
  }
  const full = getParticipantFullName(participant);
  const parts = full.split(' ');
  return {
    firstName: parts[0] || '',
    lastName: parts.slice(1).join(' '),
  };
}

/**
 * Builds a Map<participantId, { fullName, disambiguator, displayName, uniqueCode, isDuplicateName }>
 * Assigns stable #001, #002 suffixes ordered by registration timestamp (then id) ONLY when
 * multiple participants share the exact same normalized full name.
 */
export function buildParticipantDisplayMap(participants = []) {
  const sorted = [...(participants || [])].sort((a, b) => {
    const timeA = Date.parse(a?.registeredAt || a?.created_at || 0) || 0;
    const timeB = Date.parse(b?.registeredAt || b?.created_at || 0) || 0;
    if (timeA !== timeB) return timeA - timeB;
    return 0;
  });

  const groups = new Map();
  for (const p of sorted) {
    if (!p?.id) continue;
    const key = normalizeNameKey(getParticipantFullName(p));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }

  const map = new Map();
  for (const [, list] of groups.entries()) {
    const isDuplicateName = list.length > 1;
    list.forEach((p, idx) => {
      const fullName = getParticipantFullName(p);
      const suffixNum = String(idx + 1).padStart(3, '0');
      const disambiguator = isDuplicateName ? `#${suffixNum}` : '';
      const displayName = isDuplicateName ? `${fullName} #${suffixNum}` : fullName;
      const uniqueCode = p.usn || p.id;
      map.set(p.id, {
        fullName,
        disambiguator,
        displayName,
        uniqueCode,
        isDuplicateName,
      });
    });
  }
  return map;
}

export function getParticipantDisplayLabel(participantOrId, participantsOrMap = []) {
  const map =
    participantsOrMap instanceof Map
      ? participantsOrMap
      : buildParticipantDisplayMap(participantsOrMap);

  const id = typeof participantOrId === 'string' ? participantOrId : participantOrId?.id;
  if (id && map.has(id)) {
    return map.get(id).displayName;
  }
  if (participantOrId && typeof participantOrId === 'object') {
    return getParticipantFullName(participantOrId);
  }
  return id || 'Unknown Player';
}

export function matchesParticipantSearch(participant, query, displayMap = null) {
  const q = normalizeNameKey(query);
  if (!q) return true;
  if (!participant) return false;

  const { firstName, lastName } = getParticipantFirstAndLast(participant);
  const fullName = getParticipantFullName(participant);
  const displayMeta = displayMap?.get(participant.id);
  const haystack = [
    firstName,
    lastName,
    fullName,
    displayMeta?.displayName,
    participant.id,
    participant.usn,
    participant.email,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return haystack.includes(q);
}
