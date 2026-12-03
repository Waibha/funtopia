/**
 * FUNTOPIA - Clean Production Data Store v2
 * Supports Admin-controlled Starting Coins, Independent Coin Economy,
 * Games Catalog, Participant Profiles, and Competition Points Ledger.
 */

const STORAGE_KEY = 'funtopia_production_v2';

export const INITIAL_DATA = {
  activeCompetition: {
    id: 'arena-x-championship',
    name: 'ARENA X 2.0 Championship',
    description: 'Official block realm competition and tournament platform.',
  },
  // Admin-controlled system settings
  settings: {
    startingCoins: 10, // Configurable by administrator; applies to future registrations
    lastUpdated: new Date().toISOString(),
  },
  games: [],
  participants: [],
  transactions: [], // Competition performance points (Leaderboard ranking)
  coinTransactions: [], // Virtual coin audit trail (Entry fees, starting allocations, admin adjustments)
  registrationCodes: [], // Single-use SHA-256 registration codes issued by coordinators
  gameEntries: [], // Per-entry game queue, attempts, outcomes & approval audit trail
  participantGameStats: [], // Authoritative per-(participant, game) approved_wins & total_attempts
};

/**
 * Loads stored data from localStorage.
 * Initializes with clean empty state and configured settings if no existing data is found.
 */
export function loadStoredData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return JSON.parse(JSON.stringify(INITIAL_DATA));
    }
    const parsed = JSON.parse(raw);
    const storedComp = parsed.activeCompetition;
    const isLegacyComp =
      !storedComp ||
      storedComp.id === 'madagascar-championship' ||
      /madagascar/i.test(String(storedComp.name || ''));
    return {
      activeCompetition: isLegacyComp ? INITIAL_DATA.activeCompetition : storedComp,
      settings: parsed.settings && typeof parsed.settings.startingCoins === 'number'
        ? parsed.settings
        : INITIAL_DATA.settings,
      games: Array.isArray(parsed.games) ? parsed.games : [],
      participants: Array.isArray(parsed.participants) ? parsed.participants : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      coinTransactions: Array.isArray(parsed.coinTransactions) ? parsed.coinTransactions : [],
      registrationCodes: Array.isArray(parsed.registrationCodes) ? parsed.registrationCodes : [],
      gameEntries: Array.isArray(parsed.gameEntries) ? parsed.gameEntries : [],
      participantGameStats: Array.isArray(parsed.participantGameStats) ? parsed.participantGameStats : [],
    };
  } catch (e) {
    console.error('Error loading stored Funtopia data, defaulting to clean database', e);
    return JSON.parse(JSON.stringify(INITIAL_DATA));
  }
}

/**
 * Persists application state to localStorage.
 */
export function saveStoredData(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    console.error('Error persisting Funtopia data', e);
  }
}

/**
 * Clears stored database completely.
 */
export function clearStoredData() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (e) {
    console.error('Error clearing Funtopia data', e);
  }
}
