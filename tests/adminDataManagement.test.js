import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('--- ARENA X 2.0: NAME+PASSWORD LOGIN, COMPLETE PARTICIPANT DELETION & NO DANGER ZONE SUITE ---', async (t) => {
  await t.test('1. Danger Zone & Special Access components and services are completely removed', () => {
    const removedFiles = [
      'src/components/admin/DataManagementPanel.jsx',
      'src/services/api/adminDataManagementService.js',
    ];
    for (const rel of removedFiles) {
      assert.equal(
        fs.existsSync(path.resolve(process.cwd(), rel)),
        false,
        `${rel} must be deleted`
      );
    }

    const adminPortal = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/AdminPortal.jsx'), 'utf8');
    assert.ok(!adminPortal.includes('DANGER ZONE'), 'DANGER ZONE tab must be removed from AdminPortal');
    assert.ok(!adminPortal.includes('DataManagementPanel'), 'DataManagementPanel import must be removed');
    assert.ok(!adminPortal.includes('specialAccessGrant'), 'Special Access state must be removed');

    const appCode = fs.readFileSync(path.resolve(process.cwd(), 'src/App.jsx'), 'utf8');
    assert.ok(!appCode.includes('specialAccessGrant'), 'App.jsx must not retain specialAccessGrant state');
    assert.ok(!appCode.includes('verifySpecialAccessCode'), 'App.jsx must not retain Special Access verifier');
  });

  await t.test('2. Participant Auth Screen requires ONLY Name + Password for login (no code / PIN / USN)', () => {
    const authScreen = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/participant/ParticipantAuthScreen.jsx'),
      'utf8'
    );
    assert.ok(authScreen.includes('loginParticipantByName'), 'ParticipantAuthScreen must call loginParticipantByName');
    assert.ok(authScreen.includes('FULL NAME *'), 'Sign In form must ask for FULL NAME');
    assert.ok(authScreen.includes('PASSWORD *'), 'Sign In form must ask for PASSWORD');
    assert.ok(!authScreen.includes('loginParticipantWithUSN'), 'USN/PIN login function must be removed');
    assert.ok(!authScreen.includes('PARTICIPANT ID OR USN'), 'Sign In must not prompt for Participant ID or USN');
    assert.ok(!authScreen.includes('PASSWORD / PIN'), 'Sign In must not prompt for PIN');
  });

  await t.test('3. Participant Management & Code Management provide direct atomic deletion without Danger Zone', () => {
    const roster = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/admin/ParticipantRosterManager.jsx'),
      'utf8'
    );
    assert.ok(roster.includes('DELETE PARTICIPANT?'), 'ParticipantRosterManager must confirm complete deletion');
    assert.ok(roster.includes('onRemoveParticipant(target.id)'), 'ParticipantRosterManager triggers direct deletion');

    const codeMgr = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/admin/RegistrationCodeManager.jsx'),
      'utf8'
    );
    assert.ok(codeMgr.includes("c.status === 'redeemed'"), 'RegistrationCodeManager supports redeemed code deletion');
    assert.ok(codeMgr.includes('onDeleteRedeemedCode(c.id)'), 'RegistrationCodeManager invokes onDeleteRedeemedCode directly');
  });

  await t.test('4. Consolidated migration implements salted password login, full atomic cascade delete, and direct redeemed-code delete', () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/supabase/migrations/20261202_name_login_and_admin_deletions.sql'),
      'utf8'
    );

    assert.ok(sql.includes("extensions.crypt(v_clean_pin, extensions.gen_salt('bf', 8))"), 'Passwords stored with per-user salted bcrypt digest');
    assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.login_participant_atomic('), 'Name + password RPC defined');
    assert.ok(sql.includes('p_name TEXT'), 'Login RPC takes Full Name');
    assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.delete_participant_by_admin_atomic('), 'Direct admin participant deletion RPC defined');

    // Verify all child tables are atomically purged in delete_participant_by_admin_atomic
    for (const stmt of [
      'DELETE FROM public.participant_sessions WHERE participant_id = p_participant_id',
      'DELETE FROM public.participant_game_stats WHERE participant_id = p_participant_id',
      'DELETE FROM public.game_entries WHERE participant_id = p_participant_id',
      'DELETE FROM public.score_transactions WHERE participant_id = p_participant_id',
      'DELETE FROM public.coin_transactions WHERE participant_id = p_participant_id',
      'DELETE FROM public.security_audit_log',
      'DELETE FROM public.participants WHERE id = p_participant_id',
    ]) {
      assert.ok(sql.includes(stmt), `SQL cascade delete must include: ${stmt}`);
    }

    assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.delete_redeemed_code_by_admin_atomic('), 'Direct redeemed code deletion RPC defined');
    assert.ok(sql.includes('DROP FUNCTION IF EXISTS public.verify_special_access_atomic'), 'Legacy Special Access RPCs dropped cleanly');
  });
});
