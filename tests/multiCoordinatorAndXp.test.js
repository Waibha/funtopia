import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createAtomicCoordinatorStore } from '../src/services/api/concurrencyEngine.js';
import { calculateLeaderboard } from '../src/utilities/leaderboardEngine.js';
import { calculateXpProgress, calculateXpTransition } from '../src/utilities/xpEngine.js';

test('--- ARENA X 2.0: MULTI-COORDINATOR CONCURRENCY, XP & PORTAL RELIABILITY ---', async (t) => {
  await t.test('1. Eight coordinators awarding points simultaneously to the SAME participant lose zero updates', async () => {
    const store = createAtomicCoordinatorStore({
      participants: [
        { id: 'p1', name: 'Hero Steve', usn: '1AX001', coins: 50 },
        { id: 'p2', name: 'Alex Miner', usn: '1AX002', coins: 50 },
      ],
      games: [
        { id: 'g1', name: 'Parkour Dash', cost: 5, defaultPoints: 10, isActive: true },
        { id: 'g2', name: 'Redstone Maze', cost: 10, defaultPoints: 25, isActive: true },
      ],
    });

    const awards = Array.from({ length: 8 }, (_, idx) => ({
      txId: `score-tx-${idx + 1}`,
      idempotencyKey: `idem-score-${idx + 1}`,
      participantId: 'p1',
      gameId: idx % 2 === 0 ? 'g1' : 'g2',
      pointsDelta: 10 + idx * 5, // 10, 15, 20, 25, 30, 35, 40, 45 -> Sum = 220
      note: `Coordinator #${idx + 1} score`,
      admin: `coord${idx + 1}@arenax.realm`,
      simulatedDelayMs: (8 - idx) * 2,
    }));

    const results = await Promise.all(awards.map((a) => store.awardScore(a)));
    assert.equal(results.every((r) => r.success && !r.idempotent), true, 'All 8 concurrent awards must commit cleanly');

    const snapshot = store.getSnapshot();
    const board = calculateLeaderboard(snapshot.participants, snapshot.transactions, null, snapshot.games);
    const p1 = board.find((u) => u.id === 'p1');
    assert.equal(p1.totalPoints, 220, 'Sum of all 8 concurrent coordinator awards must be preserved exactly (220)');
    assert.equal(snapshot.transactions.length, 8, 'All 8 score audit records preserved with distinct coordinator attribution');
    assert.equal(
      new Set(snapshot.transactions.map((tx) => tx.admin)).size,
      8,
      'Each of the 8 coordinators must be recorded accurately'
    );
  });

  await t.test('2. Duplicate idempotency keys across concurrent retries never award points or deduct coins twice', async () => {
    const store = createAtomicCoordinatorStore({
      participants: [{ id: 'p1', name: 'Hero Steve', usn: '1AX001', coins: 30 }],
      games: [{ id: 'g1', name: 'Creeper Run', cost: 5, isActive: true }],
    });

    const [r1, r2, r3] = await Promise.all([
      store.awardScore({
        txId: 'tx-retry-1',
        idempotencyKey: 'same-award-key',
        participantId: 'p1',
        gameId: 'g1',
        pointsDelta: 50,
        admin: 'coord1@arenax.realm',
        simulatedDelayMs: 6,
      }),
      store.awardScore({
        txId: 'tx-retry-1-dupA',
        idempotencyKey: 'same-award-key',
        participantId: 'p1',
        gameId: 'g1',
        pointsDelta: 50,
        admin: 'coord1@arenax.realm',
        simulatedDelayMs: 2,
      }),
      store.awardScore({
        txId: 'tx-retry-1-dupB',
        idempotencyKey: 'same-award-key',
        participantId: 'p1',
        gameId: 'g1',
        pointsDelta: 50,
        admin: 'coord1@arenax.realm',
        simulatedDelayMs: 4,
      }),
    ]);

    assert.equal(r1.success && r2.success && r3.success, true);
    const nonIdempotentCount = [r1, r2, r3].filter((r) => !r.idempotent).length;
    assert.equal(nonIdempotentCount, 1, 'Exactly one score write executes; retries return idempotent hit');
    assert.equal(store.getSnapshot().transactions.length, 1, 'Ledger contains strictly 1 transaction');
  });

  await t.test('3. Eight coordinators adjusting coins & competing game joins on the same participant never create negative balance', async () => {
    const store = createAtomicCoordinatorStore({
      participants: [{ id: 'p1', name: 'Wallet Stress Player', usn: '1AX999', coins: 20 }],
      games: [{ id: 'g1', name: 'Bridge Duel', cost: 5, isActive: true }],
    });

    // 4 coordinators refill +5 coins each (+20 total possible -> max 40), while
    // simultaneously 4 coordinators try -10 deductions & 4 concurrent 5-coin game joins!
    const ops = [
      store.adjustCoins({ idempotencyKey: 'c-add-1', participantId: 'p1', amountDelta: 5, admin: 'coord1@arenax.realm', simulatedDelayMs: 4 }),
      store.adjustCoins({ idempotencyKey: 'c-ded-1', participantId: 'p1', amountDelta: -10, admin: 'coord2@arenax.realm', simulatedDelayMs: 3 }),
      store.joinGame({ idempotencyKey: 'j-1', participantId: 'p1', gameId: 'g1', simulatedDelayMs: 2 }),
      store.adjustCoins({ idempotencyKey: 'c-add-2', participantId: 'p1', amountDelta: 5, admin: 'coord3@arenax.realm', simulatedDelayMs: 5 }),
      store.adjustCoins({ idempotencyKey: 'c-ded-2', participantId: 'p1', amountDelta: -10, admin: 'coord4@arenax.realm', simulatedDelayMs: 2 }),
      store.joinGame({ idempotencyKey: 'j-2', participantId: 'p1', gameId: 'g1', simulatedDelayMs: 6 }),
      store.adjustCoins({ idempotencyKey: 'c-ded-3', participantId: 'p1', amountDelta: -15, admin: 'coord5@arenax.realm', simulatedDelayMs: 1 }),
      store.adjustCoins({ idempotencyKey: 'c-add-3', participantId: 'p1', amountDelta: 5, admin: 'coord6@arenax.realm', simulatedDelayMs: 3 }),
    ];

    const res = await Promise.all(ops);
    const snap = store.getSnapshot();
    const p1Coins = snap.participants[0].coins;

    assert.ok(p1Coins >= 0, `Final balance (${p1Coins}) must never drop below 0`);
    const committedSum = snap.coinTransactions.reduce((sum, t) => sum + t.amountDelta, 0);
    assert.equal(20 + committedSum, p1Coins, 'Committed coin ledger sum must equal exact participant coin balance');

    // Also explicitly test concurrent overdraw racing on 10 coins with 4 parallel 5-coin joins
    const tightStore = createAtomicCoordinatorStore({
      participants: [{ id: 'p2', name: 'Tight Balance', usn: '1AX777', coins: 10 }],
      games: [{ id: 'g1', name: 'Parkour', cost: 5, isActive: true }],
    });
    const joinResults = await Promise.all([
      tightStore.joinGame({ participantId: 'p2', gameId: 'g1', simulatedDelayMs: 4 }),
      tightStore.joinGame({ participantId: 'p2', gameId: 'g1', simulatedDelayMs: 2 }),
      tightStore.joinGame({ participantId: 'p2', gameId: 'g1', simulatedDelayMs: 5 }),
      tightStore.joinGame({ participantId: 'p2', gameId: 'g1', simulatedDelayMs: 1 }),
    ]);

    const succeeded = joinResults.filter((r) => r.success).length;
    const failed = joinResults.filter((r) => !r.success).length;
    assert.equal(succeeded, 2, 'Only 2 of 4 concurrent 5-coin joins should succeed on a 10-coin balance');
    assert.equal(failed, 2, 'Remaining 2 concurrent joins must be rejected cleanly');
    assert.equal(tightStore.getSnapshot().participants[0].coins, 0, 'Balance lands cleanly at 0');
  });

  await t.test('4. Unified XP & Level Progression uses single authoritative metric (1:1 committed XP)', () => {
    const startXp = calculateXpProgress(0);
    assert.equal(startXp.level, 1);
    assert.equal(startXp.totalXp, 0);
    assert.equal(startXp.title, 'WOODEN SCOUT');

    const midTransition = calculateXpTransition(0, 60);
    assert.equal(midTransition.xpEarned, 60);
    assert.equal(midTransition.leveledUp, true);
    assert.equal(midTransition.oldLevel, 1);
    assert.equal(midTransition.newLevel, 3);
    assert.equal(midTransition.after.title, 'IRON CHALLENGER');

    const board = calculateLeaderboard(
      [{ id: 'p1', name: 'Champ', usn: 'U1' }],
      [{ id: 'tx-1', participantId: 'p1', gameId: 'g1', pointsDelta: 165, timestamp: '2026-01-01T10:00:00Z' }],
      null,
      [{ id: 'g1', name: 'Sprint', cost: 5 }]
    );
    assert.equal(board[0].totalPoints, 165);
    assert.equal(board[0].totalXp, 165);
    assert.equal(board[0].xp.totalXp, 165);
    assert.equal(board[0].xp.level, 5);
    assert.equal(board[0].xp.title, 'GOLD CHAMPION');
  });

  await t.test('5. Portal Selection restores live 3D Minecraft background & complete ARENA X 2.0 branding', () => {
    const portalCode = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/PortalSelectPage.jsx'), 'utf8');
    const htmlCode = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    const worldCode = fs.readFileSync(path.resolve(process.cwd(), 'src/components/minecraft/MinecraftWorld3D.jsx'), 'utf8');

    assert.ok(!portalCode.includes('bg-[#161310]'), 'PortalSelectPage must not cover persistent 3D backdrop with opaque fill');
    assert.ok(portalCode.includes('bg-transparent'), 'PortalSelectPage must remain transparent over persistent MinecraftWorld3D');
    assert.ok(htmlCode.includes('ARENA X 2.0'), 'Browser page title must use ARENA X 2.0 branding');
    assert.ok(worldCode.includes('activeSunDir') && worldCode.includes('starField'), 'Expanded 3D world renders sun and rich starfield');
  });
});
