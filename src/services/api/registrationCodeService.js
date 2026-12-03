import { hashParticipantPassword, hashString } from './authService.js';
import { withParticipantLock } from './concurrencyEngine.js';
import { normalizeNamePart } from '../../utilities/participantDisplay.js';
import {
  MINECRAFT_EMBLEMS,
  selectRandomAvailableEmblem,
} from '../../utilities/emblemCatalog.js';

export const WELCOME_BONUS_COINS = 20;
export const DEFAULT_CODE_EXPIRY_DAYS = 30;

// Full 4-character alphanumeric set (A-Z, 0-9) for registration codes & helpers
const CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const MAX_UNBIASED_BYTE = Math.floor(256 / CODE_ALPHABET.length) * CODE_ALPHABET.length; // 252

function randomFromAlphabet(length) {
  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (cryptoApi && cryptoApi.getRandomValues) {
    let out = '';
    const buf = new Uint8Array(Math.max(16, length * 2));
    while (out.length < length) {
      cryptoApi.getRandomValues(buf);
      for (let i = 0; i < buf.length && out.length < length; i++) {
        if (buf[i] < MAX_UNBIASED_BYTE) {
          out += CODE_ALPHABET[buf[i] % CODE_ALPHABET.length];
        }
      }
    }
    return out;
  }

  let fallback = '';
  for (let i = 0; i < length; i++) {
    fallback += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return fallback;
}

/**
 * Normalizes a participant-entered registration code so spacing/lowercase/hyphens
 * match consistently before SHA-256 hashing.
 * Supports new 4-character alphanumeric codes (e.g. K7P2) as well as legacy
 * unredeemed AX2-XXXX-XXXX codes for backward compatibility.
 */
export function normalizeRegistrationCode(rawCode) {
  const cleaned = String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  if (cleaned.length === 4) {
    return cleaned;
  }
  if (cleaned.startsWith('AX2') && cleaned.length === 11) {
    return `AX2-${cleaned.slice(3, 7)}-${cleaned.slice(7, 11)}`;
  }
  if (cleaned.length === 8) {
    return `AX2-${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}`;
  }
  return String(rawCode || '').trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidRegistrationCodeFormat(rawCode) {
  const normalized = normalizeRegistrationCode(rawCode);
  return /^[A-Z0-9]{4}$/.test(normalized) || /^AX2-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalized);
}

export async function hashRegistrationCode(rawCode) {
  const normalized = normalizeRegistrationCode(rawCode);
  if (!normalized) return '';
  return hashString(`arena-x-reg-code::${normalized}`);
}

export function generateUniqueParticipantUsn(existingParticipants = []) {
  const used = new Set(
    (existingParticipants || []).flatMap((p) => [
      String(p?.usn || '').toUpperCase(),
      String(p?.id || '').toUpperCase(),
    ])
  );
  for (let attempt = 0; attempt < 25; attempt++) {
    const candidate = `AX-${randomFromAlphabet(5)}`;
    if (!used.has(candidate)) return candidate;
  }
  return `AX-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

/**
 * Generates an unpredictable 4-character alphanumeric single-use code (A-Z, 0-9, e.g. K7P2)
 * and its SHA-256 record. Plaintext code MUST only be shown once to the coordinator at creation.
 */
export async function createRegistrationCodeRecord({
  paymentConfirmed,
  paymentReference = '',
  issuedBy = 'Coordinator',
  existingCodes = [],
  expiryDays = DEFAULT_CODE_EXPIRY_DAYS,
}) {
  if (paymentConfirmed !== true) {
    throw new Error('Payment confirmation is required before issuing a registration code.');
  }

  const usedHashes = new Set(
    (existingCodes || [])
      .map((c) => String(c?.codeHash || c?.code_hash || '').toLowerCase())
      .filter(Boolean)
  );

  let plaintextCode = '';
  let codeHash = '';
  for (let attempt = 0; attempt < 32; attempt++) {
    const candidate = randomFromAlphabet(4);
    const candidateHash = await hashRegistrationCode(candidate);
    if (!usedHashes.has(candidateHash.toLowerCase())) {
      plaintextCode = candidate;
      codeHash = candidateHash;
      break;
    }
  }
  if (!plaintextCode || !codeHash) {
    throw new Error('Unable to generate a unique registration code. Please try again.');
  }

  const codeHint = `${plaintextCode.slice(0, 1)}••${plaintextCode.slice(-1)}`;
  const issuedDate = new Date();
  const safeDays = Math.max(1, Number(expiryDays || DEFAULT_CODE_EXPIRY_DAYS));
  const expiresDate = new Date(issuedDate.getTime() + safeDays * 24 * 60 * 60 * 1000);

  const record = {
    id: `rc-${issuedDate.getTime().toString(36)}-${randomFromAlphabet(4).toLowerCase()}`,
    codeHash,
    codeHint,
    status: 'unused',
    paymentConfirmed: true,
    paymentReference: String(paymentReference || '').trim(),
    issuedBy: String(issuedBy || 'Coordinator').trim() || 'Coordinator',
    issuedAt: issuedDate.toISOString(),
    expiresAt: expiresDate.toISOString(),
    redeemedByParticipantId: null,
    redeemedByName: null,
    redeemedAt: null,
    revokedBy: null,
    revokedAt: null,
  };

  return { plaintextCode, record };
}

/**
 * Revokes an unused code locally under concurrency lock.
 */
export async function revokeRegistrationCodeLocal({
  codeId,
  registrationCodes = [],
  revokedBy = 'Coordinator',
}) {
  return withParticipantLock(`reg_code_id:${codeId}`, async () => {
    const idx = registrationCodes.findIndex((c) => c.id === codeId);
    if (idx === -1) {
      return { success: false, error: 'Registration code not found.' };
    }
    const target = registrationCodes[idx];
    if (target.status === 'revoked') {
      return { success: true, idempotent: true, code: target };
    }
    if (target.status !== 'unused') {
      return { success: false, error: 'Only unused codes can be revoked.' };
    }

    const updated = {
      ...target,
      status: 'revoked',
      revokedBy: revokedBy || 'Coordinator',
      revokedAt: new Date().toISOString(),
    };
    return { success: true, idempotent: false, code: updated };
  });
}

// Track idempotent registration attempts in-session so rapid double clicks / retries never duplicate
const completedRegistrationCache = new Map();

/**
 * Validates and atomically redeems a single-use admin registration code,
 * allowing duplicate First Name + Last Name combinations while assigning
 * a permanent unique ID & crediting exactly 20 welcome coins once.
 */
export async function registerParticipantWithCode({
  firstName,
  lastName,
  password,
  registrationCode,
  avatar = 'auto',
  existingParticipants = [],
  registrationCodes = [],
  idempotencyKey = null,
  remoteRegisterFn = null,
}) {
  const cleanFirst = normalizeNamePart(firstName);
  const cleanLast = normalizeNamePart(lastName);

  if (!cleanFirst || cleanFirst.length < 1) {
    throw new Error('First Name is required.');
  }
  if (!cleanLast || cleanLast.length < 1) {
    throw new Error('Last Name is required.');
  }
  const cleanPassword = String(password || '');
  if (cleanPassword.length < 4 || cleanPassword.length > 64) {
    throw new Error('Password must be between 4 and 64 characters.');
  }

  const normalizedCode = normalizeRegistrationCode(registrationCode);
  if (!normalizedCode) {
    throw new Error('Admin-issued registration code is required.');
  }
  if (!isValidRegistrationCodeFormat(normalizedCode)) {
    throw new Error('Enter a valid 4-character registration code (A–Z, 0–9, e.g. K7P2).');
  }

  const codeHash = await hashRegistrationCode(normalizedCode);

  // Serialize concurrent requests targeting the exact same code hash or idempotency key
  return withParticipantLock(`reg_code:${codeHash}`, async () => {
    if (idempotencyKey && completedRegistrationCache.has(idempotencyKey)) {
      return completedRegistrationCache.get(idempotencyKey);
    }

    const usn = generateUniqueParticipantUsn(existingParticipants);
    const participantId = `p-${Date.now().toString(36)}-${randomFromAlphabet(4).toLowerCase()}`;
    const fullName = `${cleanFirst} ${cleanLast}`;
    const pinHash = await hashParticipantPassword(cleanPassword);
    const validEmblemIds = new Set(MINECRAFT_EMBLEMS.map((e) => e.id));
    const normalizedRequestedAvatar = String(avatar || '').trim().toLowerCase();
    const resolvedAvatar = validEmblemIds.has(normalizedRequestedAvatar)
      ? normalizedRequestedAvatar
      : selectRandomAvailableEmblem(existingParticipants);
    const now = new Date().toISOString();

    if (typeof remoteRegisterFn === 'function') {
      const remoteResult = await remoteRegisterFn({
        participantId,
        usn,
        firstName: cleanFirst,
        lastName: cleanLast,
        pinHash,
        avatar: resolvedAvatar,
        codeHash,
        idempotencyKey,
      });

      if (remoteResult && remoteResult.handled) {
        if (!remoteResult.success) {
          throw new Error(remoteResult.error || 'Registration code verification failed.');
        }
        const rp = remoteResult.participant || {};
        const participant = {
          id: rp.id || participantId,
          usn: rp.usn || usn,
          name: rp.name || fullName,
          firstName: rp.first_name || cleanFirst,
          lastName: rp.last_name || cleanLast,
          pinHash,
          avatar: rp.avatar || resolvedAvatar,
          coins: WELCOME_BONUS_COINS,
          registeredAt: rp.created_at || now,
        };
        const welcomeTx = {
          id: `ctx-welcome-${participant.id}`,
          idempotencyKey: idempotencyKey || `welcome:${participant.id}`,
          participantId: participant.id,
          participantName: participant.name,
          gameId: null,
          gameName: null,
          amountDelta: WELCOME_BONUS_COINS,
          newBalance: WELCOME_BONUS_COINS,
          type: 'starting_allocation',
          reason: 'Welcome Bonus (Registration Code + Payment Confirmed)',
          admin: 'System Registration',
          timestamp: participant.registeredAt,
        };
        const out = {
          success: true,
          idempotent: Boolean(remoteResult.idempotent),
          participant,
          welcomeTx,
          token: remoteResult.token || null,
          expiresAt: remoteResult.expiresAt || null,
          codeId: remoteResult.code_id || remoteResult.codeId || null,
          codeHash,
        };
        if (idempotencyKey) completedRegistrationCache.set(idempotencyKey, out);
        return out;
      }
    }

    // Local / Hybrid fallback atomic validation & redemption under mutex lock
    const codeRecord = (registrationCodes || []).find(
      (c) =>
        (c.codeHash && c.codeHash.toLowerCase() === codeHash.toLowerCase()) ||
        (c.code_hash && c.code_hash.toLowerCase() === codeHash.toLowerCase())
    );

    if (!codeRecord) {
      throw new Error('Invalid registration code. Please obtain an official code from an admin.');
    }
    if (codeRecord.status === 'revoked') {
      throw new Error('This registration code has been revoked and cannot be used.');
    }
    if (codeRecord.status !== 'unused') {
      throw new Error('This registration code has already been redeemed.');
    }
    if (codeRecord.expiresAt && Date.parse(codeRecord.expiresAt) <= Date.now()) {
      throw new Error('This registration code has expired. Please request a new code from an admin.');
    }
    if (codeRecord.paymentConfirmed !== true && codeRecord.payment_confirmed !== true) {
      throw new Error('Registration code lacks coordinator payment confirmation.');
    }

    const participant = {
      id: participantId,
      usn,
      name: fullName,
      firstName: cleanFirst,
      lastName: cleanLast,
      pinHash,
      avatar: resolvedAvatar,
      coins: WELCOME_BONUS_COINS,
      registeredAt: now,
    };

    const updatedCode = {
      ...codeRecord,
      status: 'redeemed',
      redeemedByParticipantId: participant.id,
      redeemedByName: participant.name,
      redeemedAt: now,
    };

    const welcomeTx = {
      id: `ctx-welcome-${participant.id}`,
      idempotencyKey: idempotencyKey || `welcome:${participant.id}`,
      participantId: participant.id,
      participantName: participant.name,
      gameId: null,
      gameName: null,
      amountDelta: WELCOME_BONUS_COINS,
      newBalance: WELCOME_BONUS_COINS,
      type: 'starting_allocation',
      reason: `Welcome Bonus (${codeRecord.codeHint || 'Admin Code'} • Payment Confirmed)`,
      admin: codeRecord.issuedBy || 'Coordinator',
      timestamp: now,
    };

    const out = {
      success: true,
      idempotent: false,
      participant,
      updatedCode,
      welcomeTx,
      codeId: codeRecord.id,
      codeHash,
    };
    if (idempotencyKey) completedRegistrationCache.set(idempotencyKey, out);
    return out;
  });
}

export function resetRegistrationCodeCacheForTests() {
  completedRegistrationCache.clear();
}
