import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  verifyAdminPasskey,
  validateAdminSession,
  saveAdminSession,
  revokeAdminSession,
  loginParticipantByName,
  createSignedParticipantSession,
  validateParticipantSession,
  saveParticipantSession,
  revokeParticipantSession,
  resetSecurityTestState,
} from '../src/services/api/authService.js';
import {
  createRegistrationCodeRecord,
  registerParticipantWithCode,
  resetRegistrationCodeCacheForTests,
} from '../src/services/api/registrationCodeService.js';
import { createAtomicCoordinatorStore } from '../src/services/api/concurrencyEngine.js';

test('--- ARENA X 2.0: ADVERSARIAL SECURITY & EXPLOIT RESISTANCE SUITE ---', async (t) => {
  await t.test('1. Single-use registration code cannot be reused after first signup', async () => {
    resetSecurityTestState();
    resetRegistrationCodeCacheForTests();

    const issued = await createRegistrationCodeRecord({
      paymentConfirmed: true,
      issuedBy: 'sec@arenax.realm',
    });
    const codes = [issued.record];
    const existing = [];

    const p1 = await registerParticipantWithCode({
      firstName: 'First',
      lastName: 'Racer',
      password: 'password123',
      registrationCode: issued.plaintextCode,
      existingParticipants: existing,
      registrationCodes: codes,
      idempotencyKey: 'sec-reg-1',
    });
    assert.equal(p1.success, true);
    existing.push(p1.participant);
    codes[0] = p1.updatedCode;

    await assert.rejects(
      () =>
        registerParticipantWithCode({
          firstName: 'Clone',
          lastName: 'Attacker',
          password: 'password999',
          registrationCode: issued.plaintextCode,
          existingParticipants: existing,
          registrationCodes: codes,
          idempotencyKey: 'sec-reg-2',
        }),
      /already been redeemed/i
    );
  });

  await t.test('2. Forged, expired, and revoked participant & admin sessions are rejected', async () => {
    resetSecurityTestState();
    resetRegistrationCodeCacheForTests();
    const adm = await verifyAdminPasskey({
      passkey: 'QWERTY404',
      operatorEmail: 'sec-audit@arenax.realm',
    });
    assert.equal(adm.success, true);
    assert.equal(await validateAdminSession(adm.session), true);

    // Tamper operator identity
    const forgedAdmin = { ...adm.session, operator: 'evil@attacker.com' };
    assert.equal(await validateAdminSession(forgedAdmin), false, 'Forged operator identity must fail signature verification');

    // Revoke session & attempt token replay
    saveAdminSession(adm.session);
    revokeAdminSession();
    assert.equal(await validateAdminSession(adm.session), false, 'Revoked admin session must fail replay check');

    // Participant signup + session tampering
    const issued = await createRegistrationCodeRecord({
      paymentConfirmed: true,
      issuedBy: 'sec@arenax.realm',
    });
    const reg = await registerParticipantWithCode({
      firstName: 'Honest',
      lastName: 'Player',
      password: 'password5678',
      registrationCode: issued.plaintextCode,
      existingParticipants: [],
      registrationCodes: [issued.record],
      idempotencyKey: 'sec-reg-3',
    });
    assert.equal(reg.success, true);
    const session = await createSignedParticipantSession(reg.participant);
    assert.equal(await validateParticipantSession(session), true);

    const impersonatedParticipant = { ...session, participantId: 'p-victim-999' };
    assert.equal(
      await validateParticipantSession(impersonatedParticipant),
      false,
      'Impersonating another participantId in session must fail cryptographic signature'
    );

    saveParticipantSession(session);
    revokeParticipantSession();
    assert.equal(
      await validateParticipantSession(session),
      false,
      'Revoked participant session must reject replay'
    );
  });

  await t.test('3. Brute-force Password and Admin Passkey attempts trigger temporary rate-limit lockout', async () => {
    resetSecurityTestState();
    resetRegistrationCodeCacheForTests();
    const issued = await createRegistrationCodeRecord({
      paymentConfirmed: true,
      issuedBy: 'sec@arenax.realm',
    });
    const reg = await registerParticipantWithCode({
      firstName: 'Rate',
      lastName: 'Target',
      password: 'pass2468',
      registrationCode: issued.plaintextCode,
      existingParticipants: [],
      registrationCodes: [issued.record],
      idempotencyKey: 'sec-reg-4',
    });
    const list = [reg.participant];

    for (let i = 0; i < 5; i++) {
      const failRes = await loginParticipantByName({
        name: 'Rate Target',
        password: `wrong00${i}`,
        participants: list,
      });
      assert.equal(failRes.success, false);
    }

    const lockedRes = await loginParticipantByName({
      name: 'Rate Target',
      password: 'pass2468',
      participants: list,
    });
    assert.equal(lockedRes.success, false, 'Even valid password must be blocked during active lockout');
    assert.match(lockedRes.error, /Too many/i);

    for (let i = 0; i < 5; i++) {
      const admFail = await verifyAdminPasskey({ passkey: `WRONG${i}`, operatorEmail: 'brute@arenax.realm' });
      assert.equal(admFail.success, false);
    }
    const admLocked = await verifyAdminPasskey({ passkey: 'QWERTY404', operatorEmail: 'brute@arenax.realm' });
    assert.equal(admLocked.success, false, 'Valid passkey blocked during active lockout window');
    assert.match(admLocked.error, /Too many/i);
  });

  await t.test('4. Negative, manipulated, float, or unattributed XP awards are blocked', async () => {
    const store = createAtomicCoordinatorStore({
      participants: [{ id: 'p1', name: 'Target', usn: '1AX100', coins: 20 }],
      games: [{ id: 'g1', name: 'Sprint', cost: 5, isActive: true }],
    });

    const neg = await store.awardScore({
      participantId: 'p1',
      gameId: 'g1',
      pointsDelta: -50,
      admin: 'coord@arenax.realm',
    });
    assert.equal(neg.success, false, 'Negative XP manipulation must be rejected');

    const zero = await store.awardScore({
      participantId: 'p1',
      gameId: 'g1',
      pointsDelta: 0,
      admin: 'coord@arenax.realm',
    });
    assert.equal(zero.success, false, 'Zero XP payload must be rejected');

    const huge = await store.awardScore({
      participantId: 'p1',
      gameId: 'g1',
      pointsDelta: 999999,
      admin: 'coord@arenax.realm',
    });
    assert.equal(huge.success, false, 'Out-of-bounds manipulated XP payload must be rejected');

    const anon = await store.awardScore({
      participantId: 'p1',
      gameId: 'g1',
      pointsDelta: 25,
      admin: '',
    });
    assert.equal(anon.success, false, 'Unattributed XP award without coordinator identity must be rejected');
  });

  await t.test('5. Database RLS, security migration, and single-XP UI invariants verified', () => {
    const schemaSql = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/supabase/funtopia_schema.sql'),
      'utf8'
    );
    const secMigration = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/supabase/migrations/20261202_arena_x_security_hardening.sql'),
      'utf8'
    );

    assert.ok(!schemaSql.includes('Public write'), 'Schema must NOT allow unrestricted public write policies');
    assert.ok(secMigration.includes('GRANT SELECT (id, usn, name, avatar, coins, created_at) ON public.participants'), 'pin_hash must be hidden from anon/authenticated table SELECT');
    assert.ok(secMigration.includes('_verify_admin_session'), 'Privileged RPCs must validate coordinator sessions server-side');
    assert.ok(secMigration.includes('_verify_participant_session'), 'Participant RPCs must validate participant session ownership server-side');

    // Verify no duplicate PTS vs XP UI labels remain
    const uiFiles = [
      'src/pages/ParticipantPortal.jsx',
      'src/pages/PublicLeaderboard.jsx',
      'src/components/leaderboard/LeaderboardTableView.jsx',
      'src/components/Podium.jsx',
      'src/pages/ScoringManagement.jsx',
      'src/pages/AdminDashboard.jsx',
      'src/components/minecraft/HighStrikerModal.jsx',
    ];
    for (const rel of uiFiles) {
      const code = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.ok(!/\bPTS\b/.test(code), `${rel} must use unified XP rather than legacy PTS label`);
    }
  });
});
