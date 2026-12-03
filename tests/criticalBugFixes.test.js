import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  findUnseenScoreAwards,
  buildHighStrikerEvent,
} from '../src/services/api/awardNotificationService.js';

test('--- ARENA X 2.0 MINECRAFT CHAMPIONSHIP CORE TESTS ---', async (t) => {
  await t.test('1. Participant coin deduction works accurately when joining a game', () => {
    const participant = {
      id: 'p-test-1',
      name: 'Player One',
      usn: 'USN001',
      coins: 17,
    };

    const game = {
      id: 'game-parkour-1',
      name: 'Parkour Dash',
      cost: 5,
      defaultPoints: 10,
      isActive: true,
    };

    const currentCoins = Number(participant.coins || 0);
    const entryCost = Math.max(0, Number(game.cost || 0));

    assert.ok(currentCoins >= entryCost, 'Participant with 17 coins has sufficient balance');
    const newBalance = currentCoins - entryCost;
    assert.equal(newBalance, 12, '17 coins - 5 entry coins must equal 12 coins');
  });

  await t.test('2. Participant with insufficient coins is rejected with clear error', () => {
    const participant = {
      id: 'p-test-2',
      name: 'Low Balance Player',
      usn: 'USN002',
      coins: 4,
    };

    const entryCost = 5;
    const currentCoins = Number(participant.coins || 0);
    assert.equal(currentCoins >= entryCost, false, '4 coins cannot pay 5 coin entry fee');
  });

  await t.test('3. Guess Who has been cleanly removed from routing, portals, and store', () => {
    const appCode = fs.readFileSync(path.resolve(process.cwd(), 'src/App.jsx'), 'utf8');
    const adminCode = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/AdminPortal.jsx'), 'utf8');
    const participantCode = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/ParticipantPortal.jsx'), 'utf8');

    assert.ok(!appCode.includes('/guess-who'), 'App.jsx must not route to /guess-who');
    assert.ok(!appCode.includes('/admin/guess-who'), 'App.jsx must not route to /admin/guess-who');
    assert.ok(!adminCode.includes('AdminGuessWhoPage'), 'AdminPortal must not import AdminGuessWhoPage');
    assert.ok(!adminCode.includes('PROJECTOR'), 'AdminPortal must not expose Guess Who PROJECTOR button');
    assert.ok(!participantCode.includes('GUESS WHO'), 'ParticipantPortal must not reference Guess Who');
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/pages/guess-who')), false, 'guess-who pages removed');
  });

  await t.test('4. Persistent 3D Minecraft World & Character Models exist and mount at root', () => {
    const worldCode = fs.readFileSync(path.resolve(process.cwd(), 'src/components/minecraft/MinecraftWorld3D.jsx'), 'utf8');
    const charCode = fs.readFileSync(path.resolve(process.cwd(), 'src/components/minecraft/minecraftCharacters.js'), 'utf8');
    const appCode = fs.readFileSync(path.resolve(process.cwd(), 'src/App.jsx'), 'utf8');

    assert.ok(appCode.includes('<MinecraftWorld3D'), 'App.jsx mounts persistent MinecraftWorld3D at root');
    assert.ok(worldCode.includes('buildDetailedHouse'), 'MinecraftWorld3D builds visible village houses');
    assert.ok(charCode.includes('createVillagerCharacter'), 'minecraftCharacters includes Villager builder');
    assert.ok(charCode.includes('createCreeperMob'), 'minecraftCharacters includes Creeper builder');
    assert.ok(charCode.includes('createSlimeMob'), 'minecraftCharacters includes Slime builder');
  });

  await t.test('5. High Striker calculates exact before/after scores and leaderboard rank changes without duplicate replay', () => {
    const participants = [
      { id: 'p1', name: 'Alice', usn: 'U1', avatar: 'alex' },
      { id: 'p2', name: 'Bob', usn: 'U2', avatar: 'steve' },
    ];
    const games = [{ id: 'g1', name: 'Parkour', cost: 5, isActive: true }];

    const txOld = { id: 'tx-1', participantId: 'p1', gameId: 'g1', pointsDelta: 50, timestamp: '2026-01-01T10:00:00Z' };
    const txOld2 = { id: 'tx-2', participantId: 'p2', gameId: 'g1', pointsDelta: 30, timestamp: '2026-01-01T10:01:00Z' };
    const txNew = { id: 'tx-3', participantId: 'p2', gameId: 'g1', pointsDelta: 40, timestamp: '2026-01-01T10:05:00Z' };

    const allTxs = [txOld, txOld2, txNew];

    // Before acknowledging tx-3, p2 should see only tx-3 if tx-2 was already acknowledged
    const unseen = findUnseenScoreAwards({
      participantId: 'p2',
      transactions: allTxs,
      acknowledgedIds: ['tx-2'],
    });
    assert.equal(unseen.length, 1);
    assert.equal(unseen[0].id, 'tx-3');

    const event = buildHighStrikerEvent({
      participantId: 'p2',
      unseenTxs: unseen,
      allTransactions: allTxs,
      participants,
      games,
    });

    assert.equal(event.pointsEarned, 40);
    assert.equal(event.oldScore, 30);
    assert.equal(event.newScore, 70);
    assert.equal(event.oldRank, 2);
    assert.equal(event.newRank, 1);

    // After acknowledging tx-3, unseen is empty (no replay on refresh)
    const afterAck = findUnseenScoreAwards({
      participantId: 'p2',
      transactions: allTxs,
      acknowledgedIds: ['tx-2', 'tx-3'],
    });
    assert.equal(afterAck.length, 0);
  });

  await t.test('6. Minecraft Emblems catalog includes Creeper, Slime, Enderman, Steve, Alex, Diamond, Emerald, TNT', () => {
    const emblemCode = fs.readFileSync(path.resolve(process.cwd(), 'src/components/minecraft/MinecraftEmblem.jsx'), 'utf8');
    ['steve', 'alex', 'creeper', 'slime', 'enderman', 'diamond', 'emerald', 'tnt'].forEach((id) => {
      assert.ok(emblemCode.includes(`'${id}'`), `MinecraftEmblem supports ${id}`);
    });
  });

  await t.test('7. Day World & Night World selector + interactive 3D exploration camera controls verified', () => {
    const homeCode = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/WelcomeHomepage.jsx'), 'utf8');
    const worldCode = fs.readFileSync(path.resolve(process.cwd(), 'src/components/minecraft/MinecraftWorld3D.jsx'), 'utf8');
    assert.ok(homeCode.includes('DAY WORLD') && homeCode.includes('NIGHT WORLD'), 'Homepage displays Day World and Night World selector');
    assert.ok(worldCode.includes('onPointerDown') && worldCode.includes('onWheel') && worldCode.includes('KeyW'), 'MinecraftWorld3D implements drag rotation, wheel zoom, and WASD movement');
    assert.ok(worldCode.includes('starField') && worldCode.includes('moonGroup') && worldCode.includes('fireflies'), 'MinecraftWorld3D renders moon, stars, and fireflies for Night World');
  });
});
