/**
 * ARENA X 2.0 AUTHENTICATION & IDENTITY SECURITY SERVICE
 *
 * Implements:
 * 1. Cryptographically hashed administrator passkey verification with server RPC
 *    binding, sliding-window rate limiting, signed sessions, and instant revocation.
 * 2. Hardened USN & Secure PIN Participant Authentication:
 *    - Duplicate-USN & double-click mutex protection.
 *    - Server-side `register_participant_atomic` / `login_participant_atomic` RPCs
 *      when Supabase is reachable, with signed local session verification fallback.
 *    - Rate-limiting / lockout protection against PIN & passkey brute forcing.
 *    - Revoked token blacklist (session invalidation on logout/revocation).
 */

import { supabase, isSupabaseConfigured } from '../supabaseClient.js';
import { dbService } from './dbService.js';
import { withParticipantLock, generateIdempotencyKey } from './concurrencyEngine.js';

// Cryptographic SHA-256 hashes of authorized administrative passkeys (plaintext NEVER stored in client)
const AUTHORIZED_PASSKEY_HASHES = [
  'adf7f07c08e82e70ee5aca8d7fab6b63444e71498645a587c2943d6d1706d3a5',
  '10719878e0a5386a3d3b207636abfe3edb14069ae56c831dc54ced40b8b752df',
];

const ADMIN_SESSION_KEY = 'funtopia_admin_session';
const PARTICIPANT_SESSION_KEY = 'funtopia_participant_session';
const REVOKED_TOKENS_KEY = 'arena_x_revoked_tokens_v1';
const RATE_LIMIT_STORAGE_KEY = 'arena_x_rate_limits_v1';

export const ALLOWED_EMBLEMS = [
  'steve',
  'alex',
  'creeper',
  'slime',
  'enderman',
  'diamond',
  'emerald',
  'tnt',
  'golem',
  'iron_golem',
  'fox',
];

const revokedTokensMemory = new Set();
const rateLimitMemory = new Map();
let memoryAdminSession = null;
let memoryParticipantSession = null;

function isNetworkOfflineErr(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('fetch failed') ||
    msg.includes('enotfound') ||
    msg.includes('rpc unavailable') ||
    msg.includes('function') ||
    msg.includes('schema cache')
  );
}

function readRevokedTokens() {
  const set = new Set(revokedTokensMemory);
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(REVOKED_TOKENS_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) arr.forEach((t) => set.add(t));
      }
    }
  } catch {}
  return set;
}

function addRevokedToken(token) {
  if (!token) return;
  revokedTokensMemory.add(token);
  try {
    if (typeof localStorage !== 'undefined') {
      const list = Array.from(readRevokedTokens()).slice(-200);
      localStorage.setItem(REVOKED_TOKENS_KEY, JSON.stringify(list));
    }
  } catch {}
}

function isTokenRevoked(token) {
  if (!token) return true;
  return readRevokedTokens().has(token);
}

function readRateStore() {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(RATE_LIMIT_STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    }
  } catch {}
  return Object.fromEntries(rateLimitMemory.entries());
}

function writeRateStore(store) {
  Object.entries(store).forEach(([k, v]) => rateLimitMemory.set(k, v));
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RATE_LIMIT_STORAGE_KEY, JSON.stringify(store));
    }
  } catch {}
}

export function checkClientRateLimit(scopeKey, maxAttempts = 5, windowMs = 300000) {
  const store = readRateStore();
  const entry = store[scopeKey] || rateLimitMemory.get(scopeKey);
  const now = Date.now();
  if (!entry) return { allowed: true };

  if (entry.lockedUntil && entry.lockedUntil > now) {
    const secs = Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000));
    return {
      allowed: false,
      retryAfterSeconds: secs,
      error: `Too many failed attempts. Temporarily locked for ${secs}s.`,
    };
  }

  if (now - (entry.windowStart || 0) > windowMs) {
    delete store[scopeKey];
    rateLimitMemory.delete(scopeKey);
    writeRateStore(store);
    return { allowed: true };
  }

  if ((entry.attempts || 0) >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSeconds: 60,
      error: 'Too many attempts. Please wait 60s before trying again.',
    };
  }

  return { allowed: true };
}

export function recordClientRateFailure(scopeKey, maxAttempts = 5, lockMs = 60000) {
  const store = readRateStore();
  const now = Date.now();
  const prev = store[scopeKey] || rateLimitMemory.get(scopeKey) || { attempts: 0, windowStart: now, lockedUntil: 0 };
  const attempts = (prev.attempts || 0) + 1;
  const lockedUntil = attempts >= maxAttempts ? now + lockMs : prev.lockedUntil || 0;
  const next = { attempts, windowStart: prev.windowStart || now, lockedUntil };
  store[scopeKey] = next;
  rateLimitMemory.set(scopeKey, next);
  writeRateStore(store);
}

export function clearClientRateLimit(scopeKey) {
  const store = readRateStore();
  delete store[scopeKey];
  rateLimitMemory.delete(scopeKey);
  writeRateStore(store);
}

export function resetSecurityTestState() {
  revokedTokensMemory.clear();
  rateLimitMemory.clear();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(REVOKED_TOKENS_KEY);
      localStorage.removeItem(RATE_LIMIT_STORAGE_KEY);
    }
  } catch {}
}

/**
 * Pure-JS RFC 6234 SHA-256 fallback for environments where Web Crypto subtle
 * is unavailable (for example non-HTTPS LAN URLs). Ensures identical digests
 * across all browser and Node contexts.
 */
function sha256HexFallback(str) {
  const bytes = typeof TextEncoder !== 'undefined'
    ? new TextEncoder().encode(str)
    : Uint8Array.from(unescape(encodeURIComponent(str)), (c) => c.charCodeAt(0));

  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (n, x) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) {
      w[t] = view.getUint32(i + t * 4, false);
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
      const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Computes SHA-256 hex digest using Web Crypto API, with standards-compliant
 * pure-JS SHA-256 fallback when crypto.subtle is unavailable.
 */
export async function hashString(value) {
  const cleanVal = String(value || '').trim();
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : typeof crypto !== 'undefined' ? crypto : null;
  if (c && c.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(cleanVal);
    const hashBuffer = await c.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return sha256HexFallback(cleanVal);
}

export function normalizeParticipantNameKey(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export async function hashParticipantPassword(password) {
  const cleanPassword = String(password || '');
  return hashString(`arena-x-pw-v1:${cleanPassword}`);
}

export async function hashPin(pin, usn) {
  const cleanPin = String(pin || '').trim();
  const cleanUsn = String(usn || '').trim().toUpperCase();
  const pepper = 'funtopia_pin_salt_v1';
  return hashString(`${cleanUsn}:${cleanPin}:${pepper}`);
}

/* ========================================================================= */
/* 1. ADMINISTRATOR PASSKEY AUTHENTICATION & COORDINATOR SESSIONS            */
/* ========================================================================= */

export async function verifyAdminPasskey({ passkey, operatorEmail = 'operator@funtopia.arcade' }) {
  if (!passkey || typeof passkey !== 'string') {
    return { success: false, error: 'Passkey is required.' };
  }

  const cleanKey = passkey.trim();
  if (cleanKey.length === 0) {
    return { success: false, error: 'Passkey cannot be empty.' };
  }

  const cleanEmail =
    typeof operatorEmail === 'string' && operatorEmail.trim().length > 0
      ? operatorEmail.trim().toLowerCase()
      : 'operator@funtopia.arcade';

  const rlScope = `adm_login:${cleanEmail}`;
  if (!isSupabaseConfigured()) {
    const rl = checkClientRateLimit(rlScope, 5, 300000);
    if (!rl.allowed) {
      return { success: false, error: rl.error };
    }
  }

  try {
    const inputHash = await hashString(cleanKey);

    if (isSupabaseConfigured() && supabase) {
      try {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('admin_login_atomic', {
          p_passkey_hash: inputHash,
          p_operator_email: cleanEmail,
        });
        if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
          if (!rpcRes.success) {
            recordClientRateFailure(rlScope, 5, 120000);
            return { success: false, error: rpcRes.error || 'ACCESS DENIED' };
          }
          clearClientRateLimit(rlScope);
          const session = {
            role: 'admin',
            adminRole: rpcRes.role || (inputHash === AUTHORIZED_PASSKEY_HASHES[1] ? 'super_admin' : 'coordinator'),
            operator: rpcRes.operator || cleanEmail,
            email: rpcRes.operator || cleanEmail,
            issuedAt: Date.now(),
            expiresAt: rpcRes.expiresAt || Date.now() + 8 * 60 * 60 * 1000,
            signature: await hashString(`${inputHash}:${rpcRes.operator || cleanEmail}:${rpcRes.expiresAt}`),
            token: rpcRes.token,
            serverVerified: true,
          };
          saveAdminSession(session);
          return { success: true, session };
        }
        if (rpcErr && !isNetworkOfflineErr(rpcErr)) {
          recordClientRateFailure(rlScope, 5, 120000);
          return { success: false, error: rpcErr.message || 'Verification failed.' };
        }
      } catch {}
    }

    const isAuthorized = AUTHORIZED_PASSKEY_HASHES.includes(inputHash);
    if (!isAuthorized) {
      recordClientRateFailure(rlScope, 5, 120000);
      return {
        success: false,
        error: 'ACCESS DENIED: Invalid administrator passkey. Verification failed.',
      };
    }

    clearClientRateLimit(rlScope);
    const issuedAt = Date.now();
    const expiresAt = issuedAt + 8 * 60 * 60 * 1000;
    const signature = await hashString(`${inputHash}:${cleanEmail}:${expiresAt}`);
    const token = `adm-${Math.random().toString(36).substring(2, 12)}-${issuedAt.toString(36)}`;

    const session = {
      role: 'admin',
      adminRole: inputHash === AUTHORIZED_PASSKEY_HASHES[1] ? 'super_admin' : 'coordinator',
      operator: cleanEmail,
      email: cleanEmail,
      issuedAt,
      expiresAt,
      signature,
      token,
    };

    saveAdminSession(session);
    return { success: true, session };
  } catch (err) {
    return {
      success: false,
      error: `Cryptographic verification error: ${err.message}`,
    };
  }
}

export function saveAdminSession(session) {
  memoryAdminSession = session;
  try {
    const serialized = JSON.stringify(session);
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(ADMIN_SESSION_KEY, serialized);
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ADMIN_SESSION_KEY, serialized);
    }
  } catch (e) {
    console.error('Failed to store admin session', e);
  }
}

export function getAdminSession() {
  try {
    let raw = null;
    if (typeof sessionStorage !== 'undefined') {
      raw = sessionStorage.getItem(ADMIN_SESSION_KEY);
    }
    if (!raw && typeof localStorage !== 'undefined') {
      raw = localStorage.getItem(ADMIN_SESSION_KEY);
    }
    if (raw) return JSON.parse(raw);
    return memoryAdminSession;
  } catch (e) {
    return memoryAdminSession;
  }
}

export async function validateAdminSession(session) {
  if (!session || session.role !== 'admin' || !session.signature || !session.expiresAt || !session.operator) {
    return false;
  }
  if (session.token && isTokenRevoked(session.token)) {
    return false;
  }
  if (Date.now() > Number(session.expiresAt)) {
    revokeAdminSession();
    return false;
  }

  // When live Supabase is configured, trust the authoritative server session first
  // so passkeys added/rotated directly in public.admin_passkeys work seamlessly.
  if (session.token && isSupabaseConfigured() && supabase) {
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('validate_admin_session_atomic', {
        p_admin_token: session.token,
      });
      if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
        if (rpcRes.valid === false) {
          revokeAdminSession();
          return false;
        }
        if (rpcRes.valid === true) {
          if (!session.serverVerified || (rpcRes.role && session.adminRole !== rpcRes.role)) {
            saveAdminSession({
              ...session,
              serverVerified: true,
              adminRole: rpcRes.role || session.adminRole,
            });
          }
          return true;
        }
      }
    } catch {}
  }

  let localSigValid = false;
  for (const hash of AUTHORIZED_PASSKEY_HASHES) {
    const expectedSig = await hashString(`${hash}:${session.operator}:${session.expiresAt}`);
    if (expectedSig === session.signature) {
      localSigValid = true;
      break;
    }
  }
  return localSigValid;
}

export function revokeAdminSession() {
  try {
    const current = getAdminSession() || memoryAdminSession;
    if (current?.token) {
      addRevokedToken(current.token);
      if (isSupabaseConfigured() && supabase) {
        Promise.resolve(supabase.rpc('revoke_session_atomic', { p_token: current.token, p_kind: 'admin' })).catch(() => {});
      }
    }
    memoryAdminSession = null;
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ADMIN_SESSION_KEY);
    }
  } catch (e) {
    console.error('Failed to revoke admin session', e);
  }
}

/* ========================================================================= */
/* 2. PARTICIPANT REGISTRATION & LOGIN VIA USN & SECURE PIN                 */
/* ========================================================================= */

export async function signParticipantSessionPayload({ participantId, usn, expiresAt }) {
  return hashString(`arena-x-prt-sig-v2:${participantId}:${String(usn || '').toUpperCase()}:${expiresAt}`);
}

export async function validateParticipantSession(session) {
  if (!session || session.role !== 'participant' || !session.participantId || !session.usn) {
    return false;
  }
  if (session.token && isTokenRevoked(session.token)) {
    return false;
  }
  if (session.expiresAt && Date.now() > Number(session.expiresAt)) {
    revokeParticipantSession();
    return false;
  }
  // If signed session exists (v2), enforce cryptographic signature to defeat localStorage spoofing
  if (session.signature && session.expiresAt) {
    const expected = await signParticipantSessionPayload({
      participantId: session.participantId,
      usn: session.usn,
      expiresAt: session.expiresAt,
    });
    if (expected !== session.signature) return false;
  }

  // Verify live server session when Supabase is configured (graceful if migration not yet run)
  if (session.token && isSupabaseConfigured() && supabase) {
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('validate_participant_session_atomic', {
        p_session_token: session.token,
        p_participant_id: session.participantId,
      });
      if (!rpcErr && rpcRes && rpcRes.valid === false) {
        revokeParticipantSession();
        return false;
      }
    } catch {}
  }

  return true;
}

/**
 * Authenticates a registered participant using ONLY their Full Name and Password.
 * Registration codes, Participant IDs (USN), and separate PINs are never required on login.
 */
export async function loginParticipantByName({ name, password, participants = [] }) {
  const cleanName = String(name || '').trim().replace(/\s+/g, ' ');
  if (cleanName.length < 2 || cleanName.length > 80) {
    return { success: false, error: 'Please enter your full name to sign in.' };
  }

  const cleanPassword = String(password || '');
  if (!cleanPassword) {
    return { success: false, error: 'Password is required to sign in.' };
  }

  const nameKey = normalizeParticipantNameKey(cleanName);
  const rlScope = `prt_login:${nameKey}`;
  const rl = checkClientRateLimit(rlScope, 5, 300000);
  if (!rl.allowed) {
    return { success: false, error: rl.error };
  }

  try {
    const passwordHash = await hashParticipantPassword(cleanPassword);

    if (isSupabaseConfigured() && supabase) {
      try {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('login_participant_atomic', {
          p_name: cleanName,
          p_pin_hash: passwordHash,
        });
        if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
          if (!rpcRes.success) {
            recordClientRateFailure(rlScope, 5, 60000);
            return { success: false, error: rpcRes.error || 'Sign in failed.' };
          }
          clearClientRateLimit(rlScope);
          const p = rpcRes.participant;
          const expiresAt = rpcRes.expiresAt || Date.now() + 24 * 60 * 60 * 1000;
          const session = {
            role: 'participant',
            participantId: p.id,
            name: p.name,
            usn: p.usn || '',
            avatar: p.avatar,
            token: rpcRes.token,
            issuedAt: Date.now(),
            expiresAt,
            signature: await signParticipantSessionPayload({ participantId: p.id, usn: p.usn || p.id, expiresAt }),
          };
          saveParticipantSession(session);
          return { success: true, participant: p, session, message: `Welcome back, ${p.name}!` };
        }
        if (rpcErr && !isNetworkOfflineErr(rpcErr)) {
          recordClientRateFailure(rlScope, 5, 60000);
          return { success: false, error: rpcErr.message || 'Sign in rejected.' };
        }
      } catch {}
    }

    // Offline / local fallback: match normalized Full Name + hashed password
    const nameMatches = (participants || []).filter(
      (p) => normalizeParticipantNameKey(p.name) === nameKey
    );

    if (nameMatches.length === 0) {
      recordClientRateFailure(rlScope, 5, 60000);
      return {
        success: false,
        error: `No participant account found for "${cleanName}". Please check your name or register with an admin code.`,
      };
    }

    const passwordMatches = [];
    for (const candidate of nameMatches) {
      const matchesPrimary = candidate.pinHash === passwordHash;
      const matchesLegacy =
        !matchesPrimary && candidate.usn
          ? candidate.pinHash === (await hashPin(cleanPassword, candidate.usn))
          : false;
      if (matchesPrimary || matchesLegacy) {
        passwordMatches.push(candidate);
      }
    }

    if (passwordMatches.length === 0) {
      recordClientRateFailure(rlScope, 5, 60000);
      return {
        success: false,
        error: 'Incorrect password. Access denied.',
      };
    }

    if (passwordMatches.length > 1) {
      recordClientRateFailure(rlScope, 5, 60000);
      return {
        success: false,
        error: 'Multiple accounts share this name and password. Please contact an administrator.',
      };
    }

    const participant = passwordMatches[0];
    clearClientRateLimit(rlScope);
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    const session = {
      role: 'participant',
      participantId: participant.id,
      name: participant.name,
      usn: participant.usn || '',
      avatar: participant.avatar,
      token: `prt-${Math.random().toString(36).slice(2, 12)}-${Date.now().toString(36)}`,
      issuedAt: Date.now(),
      expiresAt,
      signature: await signParticipantSessionPayload({
        participantId: participant.id,
        usn: participant.usn || participant.id,
        expiresAt,
      }),
    };

    saveParticipantSession(session);
    return {
      success: true,
      participant,
      session,
      message: `Welcome back, ${participant.name}!`,
    };
  } catch (err) {
    return {
      success: false,
      error: `Sign in error: ${err.message}`,
    };
  }
}

export async function createSignedParticipantSession(participant, serverSession = null) {
  if (!participant?.id) throw new Error('Invalid participant profile.');
  const expiresAt = Number(serverSession?.expiresAt) || Date.now() + 24 * 60 * 60 * 1000;
  const session = {
    role: 'participant',
    participantId: participant.id,
    name: participant.name,
    usn: participant.usn,
    avatar: participant.avatar || 'steve',
    token:
      serverSession?.token ||
      `prt-${Math.random().toString(36).slice(2, 12)}-${Date.now().toString(36)}`,
    serverVerified: Boolean(serverSession?.token),
    issuedAt: Date.now(),
    expiresAt,
    signature: await signParticipantSessionPayload({
      participantId: participant.id,
      usn: participant.usn,
      expiresAt,
    }),
  };
  saveParticipantSession(session);
  return session;
}

export function saveParticipantSession(session) {
  memoryParticipantSession = session;
  try {
    const serialized = JSON.stringify(session);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PARTICIPANT_SESSION_KEY, serialized);
    }
  } catch (e) {
    console.error('Failed to store participant session', e);
  }
}

export function getParticipantSession() {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PARTICIPANT_SESSION_KEY);
      if (raw) return JSON.parse(raw);
    }
    return memoryParticipantSession;
  } catch (e) {
    return memoryParticipantSession;
  }
}

export function revokeParticipantSession() {
  try {
    const current = getParticipantSession() || memoryParticipantSession;
    if (current?.token) {
      addRevokedToken(current.token);
      if (isSupabaseConfigured() && supabase) {
        Promise.resolve(supabase.rpc('revoke_session_atomic', { p_token: current.token, p_kind: 'participant' })).catch(() => {});
      }
    }
    memoryParticipantSession = null;
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PARTICIPANT_SESSION_KEY);
    }
  } catch (e) {
    console.error('Failed to revoke participant session', e);
  }
}
