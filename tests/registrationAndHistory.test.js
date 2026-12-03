import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  loginParticipantByName,
  resetSecurityTestState,
} from '../src/services/api/authService.js';
import {
  WELCOME_BONUS_COINS,
  createRegistrationCodeRecord,
  normalizeRegistrationCode,
  isValidRegistrationCodeFormat,
  hashRegistrationCode,
  registerParticipantWithCode,
  revokeRegistrationCodeLocal,
  resetRegistrationCodeCacheForTests,
} from '../src/services/api/registrationCodeService.js';
import {
  GAME_ENTRY_STATUS,
  GAME_ENTRY_OUTCOME,
  calculateEscalatedCost,
  getParticipantGameSummary,
  reviewGameAttemptLocal,
  createGameEntryRecord,
  markGameEntryPlayedLocal,
  buildMergedGameHistory,
} from '../src/services/api/gameHistoryService.js';
import {
  MINECRAFT_EMBLEMS,
  selectRandomAvailableEmblem,
} from '../src/utilities/emblemCatalog.js';
import {
  buildParticipantDisplayMap,
  matchesParticipantSearch,
} from '../src/utilities/participantDisplay.js';
import { INITIAL_DATA } from '../src/services/mockData.js';

test('--- ARENA X 2.0: REGISTRATION CODES, DUPLICATE NAMES & GAME HISTORY ---', async (t) => {
  await t.test('1. Issuing a 4-char registration code requires payment confirmation, masks hint, sets expiry, and stores SHA-256 hash only', async () => {
    await assert.rejects(
      () => createRegistrationCodeRecord({ paymentConfirmed: false, issuedBy: 'admin@arenax' }),
      /Payment confirmation is required/i
    );

    const { plaintextCode, record } = await createRegistrationCodeRecord({
      paymentConfirmed: true,
      paymentReference: 'UPI-1024',
      issuedBy: 'admin@arenax',
    });

    assert.match(plaintextCode, /^[A-Z0-9]{4}$/);
    assert.equal(record.status, 'unused');
    assert.equal(record.paymentConfirmed, true);
    assert.equal(record.codeHash.length, 64);
    assert.equal(record.codeHash.includes(plaintextCode), false, 'Plaintext code must never be stored in the DB record');
    assert.equal(record.codeHint, `${plaintextCode[0]}••${plaintextCode[3]}`, 'Hint masks middle chars without revealing plaintext');
    assert.ok(Date.parse(record.expiresAt) > Date.now(), 'Generated code includes valid future expiry timestamp');

    // Legacy unredeemed AX2-XXXX-XXXX codes continue normalizing & validating cleanly
    assert.equal(normalizeRegistrationCode('  k7p2 '), 'K7P2');
    assert.equal(normalizeRegistrationCode('ax2-7k9p-3m4w'), 'AX2-7K9P-3M4W');
    assert.equal(isValidRegistrationCodeFormat('K7P2'), true);
    assert.equal(isValidRegistrationCodeFormat('AX2-7K9P-3M4W'), true);
    assert.equal(isValidRegistrationCodeFormat('AB'), false);

    // Uniqueness check skips colliding existing code hashes
    const second = await createRegistrationCodeRecord({
      paymentConfirmed: true,
      issuedBy: 'admin@arenax',
      existingCodes: [record],
    });
    assert.notEqual(second.record.codeHash, record.codeHash);

    // Existing unredeemed legacy AX2-XXXX-XXXX code remains redeemable
    const legacyPlaintext = 'AX2-7K9P-3M4W';
    const legacyHash = await hashRegistrationCode(legacyPlaintext);
    const legacyRecord = {
      id: 'rc-legacy-1',
      codeHash: legacyHash,
      codeHint: 'AX2-••••-3M4W',
      status: 'unused',
      paymentConfirmed: true,
      issuedBy: 'coord@arenax',
      issuedAt: new Date().toISOString(),
    };
    const legacyReg = await registerParticipantWithCode({
      firstName: 'Legacy',
      lastName: 'Holder',
      password: 'legacyPass123',
      registrationCode: legacyPlaintext,
      existingParticipants: [],
      registrationCodes: [legacyRecord],
      idempotencyKey: 'reg-legacy-1',
    });
    assert.equal(legacyReg.success, true);
    assert.equal(legacyReg.participant.coins, WELCOME_BONUS_COINS);
  });

  await t.test('2. Valid single-use code registers participant, credits 20 coins once, and permanently consumes code', async () => {
    resetSecurityTestState();
    resetRegistrationCodeCacheForTests();

    const { plaintextCode, record } = await createRegistrationCodeRecord({
      paymentConfirmed: true,
      issuedBy: 'coord@arenax',
    });

    const codes = [record];
    const participants = [];

    const regRes = await registerParticipantWithCode({
      firstName: 'Aarav',
      lastName: 'Sharma',
      password: 'mySecretPass99',
      registrationCode: plaintextCode.toLowerCase(), // normalize lowercase
      avatar: 'steve',
      existingParticipants: participants,
      registrationCodes: codes,
      idempotencyKey: 'reg-attempt-1',
    });

    assert.equal(regRes.success, true);
    assert.equal(regRes.participant.name, 'Aarav Sharma');
    assert.equal(regRes.participant.firstName, 'Aarav');
    assert.equal(regRes.participant.lastName, 'Sharma');
    assert.equal(regRes.participant.coins, WELCOME_BONUS_COINS);
    assert.equal(regRes.welcomeTx.amountDelta, 20);
    assert.equal(regRes.updatedCode.status, 'redeemed');
    assert.equal(regRes.updatedCode.redeemedByParticipantId, regRes.participant.id);

    // Apply consumed code state and participant to shared store
    participants.push(regRes.participant);
    codes[0] = regRes.updatedCode;

    // Subsequent registration using the exact same code with a new request must fail cleanly
    await assert.rejects(
      () =>
        registerParticipantWithCode({
          firstName: 'Second',
          lastName: 'Person',
          password: 'otherPassword1',
          registrationCode: plaintextCode,
          existingParticipants: participants,
          registrationCodes: codes,
          idempotencyKey: 'reg-attempt-2',
        }),
      /already been redeemed/i
    );

    // Re-submitting exact same idempotencyKey (double click retry) returns cached single account without double coin credit
    const doubleClickRetry = await registerParticipantWithCode({
      firstName: 'Aarav',
      lastName: 'Sharma',
      password: 'mySecretPass99',
      registrationCode: plaintextCode,
      existingParticipants: participants,
      registrationCodes: codes,
      idempotencyKey: 'reg-attempt-1',
    });
    assert.equal(doubleClickRetry.participant.id, regRes.participant.id);
    assert.equal(participants.length, 1);

    // Subsequent Sign In works with ONLY Full Name + password (no registration code or USN/PIN)
    const loginOk = await loginParticipantByName({
      name: 'Aarav Sharma',
      password: 'mySecretPass99',
      participants,
    });
    assert.equal(loginOk.success, true);
    assert.equal(loginOk.participant.id, regRes.participant.id);

    const badPass = await loginParticipantByName({
      name: 'Aarav Sharma',
      password: 'wrongPassword',
      participants,
    });
    assert.equal(badPass.success, false);
  });

  await t.test('3. Concurrent requests racing on the same unused registration code allow only ONE registration', async () => {
    resetSecurityTestState();
    resetRegistrationCodeCacheForTests();

    const { plaintextCode, record } = await createRegistrationCodeRecord({
      paymentConfirmed: true,
      issuedBy: 'coord@arenax',
    });
    const sharedCodes = [record];
    const sharedParticipants = [];

    const submitRace = async (firstName, lastName, idemKey) => {
      const res = await registerParticipantWithCode({
        firstName,
        lastName,
        password: 'password123',
        registrationCode: plaintextCode,
        existingParticipants: sharedParticipants,
        registrationCodes: sharedCodes,
        idempotencyKey: idemKey,
      });
      sharedParticipants.push(res.participant);
      sharedCodes[0] = res.updatedCode;
      return res;
    };

    const settled = await Promise.allSettled([
      submitRace('Racer', 'One', 'race-1'),
      submitRace('Racer', 'Two', 'race-2'),
    ]);

    const fulfilled = settled.filter((s) => s.status === 'fulfilled');
    const rejected = settled.filter((s) => s.status === 'rejected');
    assert.equal(fulfilled.length, 1, 'Exactly one concurrent claim on a single-use code may succeed');
    assert.equal(rejected.length, 1, 'Concurrent second claim must reject');
    assert.equal(sharedParticipants.length, 1);
  });

  await t.test('4. Revoked unused code cannot register anyone; duplicate full names create distinct #001/#002 accounts', async () => {
    resetSecurityTestState();
    resetRegistrationCodeCacheForTests();

    const revoked = await createRegistrationCodeRecord({ paymentConfirmed: true, issuedBy: 'coord' });
    const revokeRes = await revokeRegistrationCodeLocal({
      codeId: revoked.record.id,
      registrationCodes: [revoked.record],
      revokedBy: 'coord',
    });
    assert.equal(revokeRes.success, true);
    assert.equal(revokeRes.code.status, 'revoked');

    await assert.rejects(
      () =>
        registerParticipantWithCode({
          firstName: 'Revoked',
          lastName: 'Tester',
          password: 'pass1234',
          registrationCode: revoked.plaintextCode,
          registrationCodes: [revokeRes.code],
        }),
      /revoked/i
    );

    // Two distinct participants named "Rahul Mehta" with separate single-use codes
    const codeA = await createRegistrationCodeRecord({ paymentConfirmed: true, issuedBy: 'coord' });
    const codeB = await createRegistrationCodeRecord({ paymentConfirmed: true, issuedBy: 'coord' });
    const participants = [];

    const r1 = await registerParticipantWithCode({
      firstName: 'Rahul',
      lastName: 'Mehta',
      password: 'rahulOnePass',
      registrationCode: codeA.plaintextCode,
      existingParticipants: participants,
      registrationCodes: [codeA.record],
      idempotencyKey: 'dup-1',
    });
    participants.push(r1.participant);

    const r2 = await registerParticipantWithCode({
      firstName: 'Rahul',
      lastName: 'Mehta',
      password: 'rahulTwoPass',
      registrationCode: codeB.plaintextCode,
      existingParticipants: participants,
      registrationCodes: [codeB.record],
      idempotencyKey: 'dup-2',
    });
    participants.push(r2.participant);

    assert.notEqual(r1.participant.id, r2.participant.id);
    assert.notEqual(r1.participant.usn, r2.participant.usn);
    assert.equal(participants.length, 2, 'Duplicate names must remain two separate accounts');

    const displayMap = buildParticipantDisplayMap(participants);
    assert.equal(displayMap.get(r1.participant.id).displayName, 'Rahul Mehta #001');
    assert.equal(displayMap.get(r2.participant.id).displayName, 'Rahul Mehta #002');
    assert.equal(matchesParticipantSearch(r2.participant, '#002', displayMap), true);
    assert.equal(matchesParticipantSearch(r1.participant, 'rahul', displayMap), true);

    // Name + Password login distinguishes distinct passwords even with duplicate names
    const firstByName = await loginParticipantByName({
      name: 'Rahul Mehta',
      password: 'rahulOnePass',
      participants,
    });
    assert.equal(firstByName.success, true);
    assert.equal(firstByName.participant.id, r1.participant.id);

    const secondByName = await loginParticipantByName({
      name: '  rahul   mehta ',
      password: 'rahulTwoPass',
      participants,
    });
    assert.equal(secondByName.success, true);
    assert.equal(secondByName.participant.id, r2.participant.id);

    // If two duplicate-name accounts share the exact same password, refuse guessing ambiguously
    const codeC = await createRegistrationCodeRecord({ paymentConfirmed: true, issuedBy: 'coord' });
    const r3 = await registerParticipantWithCode({
      firstName: 'Rahul',
      lastName: 'Mehta',
      password: 'rahulTwoPass',
      registrationCode: codeC.plaintextCode,
      existingParticipants: participants,
      registrationCodes: [codeC.record],
      idempotencyKey: 'dup-3',
    });
    participants.push(r3.participant);

    const ambiguousLogin = await loginParticipantByName({
      name: 'Rahul Mehta',
      password: 'rahulTwoPass',
      participants,
    });
    assert.equal(ambiguousLogin.success, false);
    assert.match(ambiguousLogin.error, /Multiple accounts/i);
  });

  await t.test('5. Game History creates unique entries on join and MARK AS PLAYED mutates status only (zero coin/XP changes)', async () => {
    const pState = { id: 'p-101', name: 'Rahul Mehta', coins: 15, totalScore: 120 };
    const e1 = createGameEntryRecord({
      entryId: 'ge-101',
      participantId: pState.id,
      participantName: pState.name,
      gameId: 'game-1',
      gameName: 'Spleef Arena',
      coinTxId: 'ctx-1',
      registeredAt: '2026-12-02T01:00:00.000Z',
    });
    const e2 = createGameEntryRecord({
      entryId: 'ge-102',
      participantId: pState.id,
      participantName: pState.name,
      gameId: 'game-2',
      gameName: 'Parkour Trials',
      coinTxId: 'ctx-2',
      registeredAt: '2026-12-02T01:05:00.000Z',
    });

    assert.equal(e1.status, GAME_ENTRY_STATUS.AWAITING_PLAY);
    assert.equal(e2.status, GAME_ENTRY_STATUS.AWAITING_PLAY);

    const markRes = await markGameEntryPlayedLocal({
      entryId: e1.id,
      gameEntries: [e1, e2],
      operatorIdentity: 'coord@arenax',
    });

    assert.equal(markRes.success, true);
    assert.equal(markRes.entry.status, GAME_ENTRY_STATUS.PLAYED);
    assert.equal(markRes.entry.markedBy, 'coord@arenax');
    assert.ok(markRes.entry.playedAt);

    // Other entries, coins, and score remain completely untouched
    assert.equal(e2.status, GAME_ENTRY_STATUS.AWAITING_PLAY);
    assert.equal(pState.coins, 15);
    assert.equal(pState.totalScore, 120);

    // Build merged history including a legacy coin transaction fallback
    const merged = buildMergedGameHistory(
      [markRes.entry, e2],
      [
        {
          id: 'ctx-1',
          type: 'game_entry',
          participantId: pState.id,
          gameId: 'game-1',
          gameName: 'Spleef Arena',
          timestamp: '2026-12-02T01:00:00.000Z',
        },
        {
          id: 'ctx-legacy',
          type: 'game_entry',
          participantId: pState.id,
          gameId: 'game-3',
          gameName: 'Legacy Duel',
          timestamp: '2026-12-02T00:30:00.000Z',
        },
      ]
    );

    assert.equal(merged.length, 3, 'Should keep both tracked entries without duplicating ctx-1 and include unmigrated ctx-legacy');
    assert.equal(merged[0].id, 'ge-102');
    assert.equal(merged[1].status, 'played');
    assert.equal(merged[2].id, 'legacy-ctx-legacy');
  });

  await t.test('6. SQL migration & INITIAL_DATA schema alignment check', () => {
    assert.ok(Array.isArray(INITIAL_DATA.registrationCodes));
    assert.ok(Array.isArray(INITIAL_DATA.gameEntries));

    const sqlPath = path.resolve(
      process.cwd(),
      'src/services/supabase/migrations/20261202_registration_codes_and_game_history.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.registration_codes/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.game_entries/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.register_with_code_atomic/);
    assert.match(sql, /v_welcome_coins CONSTANT INT := 20;/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.mark_game_entry_played_atomic/);
    assert.match(sql, /INSERT INTO public\.security_audit_log \(id, action, actor, target_id, details, created_at\)/);
    assert.doesNotMatch(sql, /event_type/);
    assert.match(sql, /INSERT INTO public\.participant_sessions/);
    assert.match(sql, /COALESCE\(\(v_rl->>'allowed'\)::BOOLEAN, false\)/);
    assert.match(sql, /FOR UPDATE/);
  });

  await t.test('7. Infrastructure / migration errors are surfaced clearly instead of being masked as Invalid Code', async () => {
    resetSecurityTestState();
    resetRegistrationCodeCacheForTests();

    await assert.rejects(
      () =>
        registerParticipantWithCode({
          firstName: 'Infra',
          lastName: 'Check',
          password: 'password123',
          registrationCode: 'K7P2',
          remoteRegisterFn: async () => ({
            success: false,
            handled: true,
            errorKind: 'migration_missing',
            error: 'Registration backend is not ready: Supabase registration_codes migration is missing or outdated.',
          }),
        }),
      /migration is missing/i
    );
  });

  await t.test('8. Escalating game cost (5 -> 10 -> 20 -> 40 -> 80), Loss vs Win approvals, & duplicate approval lock', async () => {
    assert.equal(calculateEscalatedCost(5, 0), 5);
    assert.equal(calculateEscalatedCost(5, 1), 10);
    assert.equal(calculateEscalatedCost(5, 2), 20);
    assert.equal(calculateEscalatedCost(5, 3), 40);
    assert.equal(calculateEscalatedCost(5, 4), 80);

    const game = { id: 'game-parkour', name: 'Parkour Trials', cost: 5, defaultPoints: 25 };
    const entries = [];
    const stats = [];

    // Attempt 1 (cost 5) -> Approved LOST -> next cost remains 5
    const a1 = createGameEntryRecord({
      entryId: 'ge-att-1',
      participantId: 'p-econ-1',
      participantName: 'Player One',
      gameId: game.id,
      gameName: game.name,
      attemptNumber: 1,
      entryCost: 5,
    });
    entries.push(a1);

    const lossRes = await reviewGameAttemptLocal({
      entryId: 'ge-att-1',
      outcome: GAME_ENTRY_OUTCOME.LOST,
      operatorIdentity: 'coord@arenax',
      gameEntries: entries,
      games: [game],
      participantGameStats: stats,
    });
    assert.equal(lossRes.success, true);
    assert.equal(lossRes.entry.outcome, 'lost');
    assert.equal(lossRes.transaction, null);
    assert.equal(lossRes.stats.approvedWins, 0);
    assert.equal(lossRes.stats.nextCost, 5, 'Loss must NOT double next entry cost');
    entries[0] = lossRes.entry;
    stats.push(lossRes.stats);

    // Attempt 2 (cost still 5) -> Approved WON -> next cost doubles to 10 & awards 25 XP once
    const a2 = createGameEntryRecord({
      entryId: 'ge-att-2',
      participantId: 'p-econ-1',
      participantName: 'Player One',
      gameId: game.id,
      gameName: game.name,
      attemptNumber: 2,
      entryCost: 5,
    });
    entries.push(a2);

    const winRes = await reviewGameAttemptLocal({
      entryId: 'ge-att-2',
      outcome: GAME_ENTRY_OUTCOME.WON,
      operatorIdentity: 'coord@arenax',
      gameEntries: entries,
      games: [game],
      participantGameStats: stats,
    });
    assert.equal(winRes.success, true);
    assert.equal(winRes.entry.outcome, 'won');
    assert.equal(winRes.transaction.pointsDelta, 25);
    assert.equal(winRes.stats.approvedWins, 1);
    assert.equal(winRes.stats.nextCost, 10, 'First win must double cost from 5 to 10');
    entries[1] = winRes.entry;
    stats[0] = winRes.stats;

    // Duplicate win approval on same entry must stay idempotent with zero new reward
    const dupWinRes = await reviewGameAttemptLocal({
      entryId: 'ge-att-2',
      outcome: GAME_ENTRY_OUTCOME.WON,
      operatorIdentity: 'coord@arenax',
      gameEntries: entries,
      games: [game],
      participantGameStats: stats,
    });
    assert.equal(dupWinRes.success, true);
    assert.equal(dupWinRes.idempotent, true);

    // Attempt to flip finalized WON entry to LOST must fail cleanly
    const reverseRes = await reviewGameAttemptLocal({
      entryId: 'ge-att-2',
      outcome: GAME_ENTRY_OUTCOME.LOST,
      operatorIdentity: 'coord@arenax',
      gameEntries: entries,
      games: [game],
      participantGameStats: stats,
    });
    assert.equal(reverseRes.success, false);
    assert.match(reverseRes.error, /already finalized/i);

    const summary = getParticipantGameSummary({
      participantId: 'p-econ-1',
      game,
      gameEntries: entries,
      participantGameStats: stats,
    });
    assert.equal(summary.approvedWins, 1);
    assert.equal(summary.currentEntryCost, 10);
    assert.equal(summary.lostCount, 1);
    assert.equal(summary.totalAttempts, 2);
  });

  await t.test('9. Automatic random emblem allocation avoids early repeats & covers catalog', () => {
    const validIds = new Set(MINECRAFT_EMBLEMS.map((e) => e.id));
    const allocatedParticipants = [];
    const seenFirstBatch = new Set();

    for (let i = 0; i < MINECRAFT_EMBLEMS.length; i++) {
      const emblem = selectRandomAvailableEmblem(allocatedParticipants);
      assert.ok(validIds.has(emblem), `Allocated emblem "${emblem}" must exist in catalog`);
      seenFirstBatch.add(emblem);
      allocatedParticipants.push({ id: `p-emb-${i}`, avatar: emblem });
    }
    assert.equal(seenFirstBatch.size, MINECRAFT_EMBLEMS.length, 'First 10 registrations receive all distinct emblems before repeating');

    const sqlPath = path.resolve(
      process.cwd(),
      'src/services/supabase/migrations/20261202_game_economy_attempts_and_approvals.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.participant_game_stats/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\._compute_escalated_cost/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.join_game_atomic/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.review_game_attempt_atomic/);
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  });

  await t.test('10. Win approvals credit configured coin refund atomically once; Lost, Needs Review, Zero-refund & duplicate approvals issue zero extra coins', async () => {
    const games = [
      { id: 'g-refund', name: 'Ender Pearl Sprint', cost: 10, defaultPoints: 30, defaultCoinRefund: 7, isActive: true },
      { id: 'g-zero', name: 'Free Practice Trial', cost: 5, defaultPoints: 15, defaultCoinRefund: 0, isActive: true },
    ];
    const participants = [
      { id: 'p-ref-1', name: 'Neha Verma', coins: 20 },
    ];
    const coinTransactions = [];
    const stats = [];

    const winEntry = createGameEntryRecord({
      entryId: 'ge-win-ref-1',
      participantId: 'p-ref-1',
      participantName: 'Neha Verma',
      gameId: 'g-refund',
      gameName: 'Ender Pearl Sprint',
      attemptNumber: 1,
      entryCost: 10,
    });
    const lostEntry = createGameEntryRecord({
      entryId: 'ge-lost-ref-2',
      participantId: 'p-ref-1',
      participantName: 'Neha Verma',
      gameId: 'g-refund',
      gameName: 'Ender Pearl Sprint',
      attemptNumber: 2,
      entryCost: 20,
    });
    const reviewEntry = createGameEntryRecord({
      entryId: 'ge-rev-ref-3',
      participantId: 'p-ref-1',
      participantName: 'Neha Verma',
      gameId: 'g-refund',
      gameName: 'Ender Pearl Sprint',
      attemptNumber: 3,
      entryCost: 20,
    });
    const zeroRefundWinEntry = createGameEntryRecord({
      entryId: 'ge-win-zero-4',
      participantId: 'p-ref-1',
      participantName: 'Neha Verma',
      gameId: 'g-zero',
      gameName: 'Free Practice Trial',
      attemptNumber: 1,
      entryCost: 5,
    });

    const entries = [winEntry, lostEntry, reviewEntry, zeroRefundWinEntry];

    // A) Approve WON on refunding game -> credits +7 coins, sets newCoinBalance = 27, escalates cost
    const winRes = await reviewGameAttemptLocal({
      entryId: 'ge-win-ref-1',
      outcome: GAME_ENTRY_OUTCOME.WON,
      operatorIdentity: 'coord@arenax',
      gameEntries: entries,
      games,
      participantGameStats: stats,
      participants,
      coinTransactions,
    });
    assert.equal(winRes.success, true);
    assert.equal(winRes.idempotent, false);
    assert.equal(winRes.entry.coinRefundAmount, 7);
    assert.equal(winRes.entry.coinRefundTxId, 'ctx-refund-ge-win-ref-1');
    assert.equal(winRes.newCoinBalance, 27);
    assert.equal(winRes.coinTransaction.type, 'win_refund');
    assert.equal(winRes.coinTransaction.amountDelta, 7);
    assert.equal(winRes.coinTransaction.newBalance, 27);
    assert.equal(winRes.coinTransaction.idempotencyKey, 'win-refund:ge-win-ref-1');
    assert.equal(winRes.stats.nextCost, 20, 'Escalating pricing 10 * 2^1 = 20 preserved');
    assert.equal(winRes.transaction.pointsDelta, 30, 'XP reward preserved');

    // Commit state as App.jsx does
    entries[0] = winRes.entry;
    participants[0].coins = winRes.newCoinBalance;
    coinTransactions.unshift(winRes.coinTransaction);
    stats.push(winRes.stats);

    // B) Duplicate WON approval -> idempotent, ZERO extra coin refund
    const dupRes = await reviewGameAttemptLocal({
      entryId: 'ge-win-ref-1',
      outcome: GAME_ENTRY_OUTCOME.WON,
      operatorIdentity: 'coord-2@arenax',
      gameEntries: entries,
      games,
      participantGameStats: stats,
      participants,
      coinTransactions,
    });
    assert.equal(dupRes.success, true);
    assert.equal(dupRes.idempotent, true);
    assert.equal(dupRes.coinTransaction, undefined);
    assert.equal(participants[0].coins, 27, 'Duplicate approval must NEVER credit refund twice');
    assert.equal(coinTransactions.length, 1);

    // C) Approve LOST on refunding game -> ZERO refund
    const lostRes = await reviewGameAttemptLocal({
      entryId: 'ge-lost-ref-2',
      outcome: GAME_ENTRY_OUTCOME.LOST,
      operatorIdentity: 'coord@arenax',
      gameEntries: entries,
      games,
      participantGameStats: stats,
      participants,
      coinTransactions,
    });
    assert.equal(lostRes.success, true);
    assert.equal(lostRes.entry.coinRefundAmount, 0);
    assert.equal(lostRes.coinTransaction, null);
    assert.equal(participants[0].coins, 27);

    // D) Flag Needs Review -> ZERO refund
    const rejRes = await reviewGameAttemptLocal({
      entryId: 'ge-rev-ref-3',
      outcome: GAME_ENTRY_OUTCOME.REJECTED,
      operatorIdentity: 'coord@arenax',
      gameEntries: entries,
      games,
      participantGameStats: stats,
      participants,
      coinTransactions,
    });
    assert.equal(rejRes.success, true);
    assert.equal(rejRes.entry.coinRefundAmount, 0);
    assert.equal(participants[0].coins, 27);

    // E) Approve WON on zero-refund game -> awards XP, escalates cost, ZERO coin refund tx
    const zeroWinRes = await reviewGameAttemptLocal({
      entryId: 'ge-win-zero-4',
      outcome: GAME_ENTRY_OUTCOME.WON,
      operatorIdentity: 'coord@arenax',
      gameEntries: entries,
      games,
      participantGameStats: stats,
      participants,
      coinTransactions,
    });
    assert.equal(zeroWinRes.success, true);
    assert.equal(zeroWinRes.entry.coinRefundAmount, 0);
    assert.equal(zeroWinRes.coinTransaction, null);
    assert.equal(zeroWinRes.transaction.pointsDelta, 15);
    assert.equal(participants[0].coins, 27);

    // F) Migration SQL safety & atomic checks
    const refundSqlPath = path.resolve(
      process.cwd(),
      'src/services/supabase/migrations/20261202_game_win_coin_refunds.sql'
    );
    const refundSql = fs.readFileSync(refundSqlPath, 'utf8');
    assert.match(refundSql, /ADD COLUMN IF NOT EXISTS default_coin_refund INT NOT NULL DEFAULT 0/);
    assert.match(refundSql, /ADD COLUMN IF NOT EXISTS coin_refund_amount INT NOT NULL DEFAULT 0/);
    assert.match(refundSql, /ADD COLUMN IF NOT EXISTS coin_refund_tx_id TEXT/);
    assert.match(refundSql, /CREATE OR REPLACE FUNCTION public\.save_game_atomic/);
    assert.match(refundSql, /CREATE OR REPLACE FUNCTION public\.review_game_attempt_atomic/);
    assert.match(refundSql, /'win-refund:' \|\| v_entry\.id/);
    assert.match(refundSql, /'win_refund'/);
  });
});
