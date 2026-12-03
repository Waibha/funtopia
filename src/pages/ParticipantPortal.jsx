import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Trophy,
  Gamepad2,
  ArrowLeft,
  Sliders,
  Coins,
  ShieldCheck,
  LogOut,
  User,
  Play,
  CheckCircle2,
  AlertTriangle,
  X,
} from 'lucide-react';
import PublicLeaderboard from './PublicLeaderboard';
import LiveTicker from '../components/LiveTicker';
import AudioSettingsModal from '../components/AudioSettingsModal';
import ParticipantAuthScreen from '../components/participant/ParticipantAuthScreen';
import ParticipantArcadeBackground from '../components/backgrounds/ParticipantArcadeBackground';
import MinecraftBlockIcon from '../components/minecraft/MinecraftBlockIcon';
import MinecraftEmblem, { getEmblemMeta } from '../components/minecraft/MinecraftEmblem';
import MinecraftHeartCoinDisplay from '../components/minecraft/MinecraftHeartCoinDisplay';
import MinecraftXpBar from '../components/minecraft/MinecraftXpBar';
import DrumstickRefillBanner from '../components/minecraft/DrumstickRefillBanner';
import HighStrikerModal from '../components/minecraft/HighStrikerModal';
import { soundFx } from '../utilities/soundFx';
import {
  getParticipantGameSummary,
  GAME_ENTRY_OUTCOME,
} from '../services/api/gameHistoryService';
import {
  getParticipantSession,
  saveParticipantSession,
  revokeParticipantSession,
  validateParticipantSession,
} from '../services/api/authService';
import {
  getAcknowledgedAwardIds,
  fetchRemoteAcknowledgedAwardIds,
  markAwardsAcknowledged,
  findUnseenScoreAwards,
  buildHighStrikerEvent,
  subscribeToCoinRefills,
} from '../services/api/awardNotificationService';
import { generateIdempotencyKey } from '../services/api/concurrencyEngine';

export default function ParticipantPortal({
  data,
  leaderboard,
  onRegisterParticipant,
  onRegisterWithCode,
  onJoinGame,
  onUpdateAvatar,
  triggerCelebration,
}) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('leaderboard'); // 'leaderboard' | 'games' | 'profile'
  const [isAudioModalOpen, setIsAudioModalOpen] = useState(false);

  // Authenticated participant session
  const [session, setSession] = useState(() => getParticipantSession());
  const [joinedGames, setJoinedGames] = useState({});
  const [isJoining, setIsJoining] = useState(false);
  const [joinStatusBanner, setJoinStatusBanner] = useState(null);

  // High Striker award overlay state
  const [acknowledgedIds, setAcknowledgedIds] = useState(() =>
    session?.participantId ? getAcknowledgedAwardIds(session.participantId) : []
  );
  const [ackLoaded, setAckLoaded] = useState(false);
  const [activeAwardEvent, setActiveAwardEvent] = useState(null);
  const [activeRefillEvent, setActiveRefillEvent] = useState(null);
  const activeAwardRef = useRef(null);
  const seenRefillIdsRef = useRef(new Set());

  useEffect(() => {
    activeAwardRef.current = activeAwardEvent;
  }, [activeAwardEvent]);

  // Verify signed participant session on mount so spoofed/expired/revoked tokens are blocked immediately
  useEffect(() => {
    let mounted = true;
    async function verifySession() {
      const current = getParticipantSession();
      if (!current) return;
      const valid = await validateParticipantSession(current);
      if (!valid && mounted) {
        revokeParticipantSession();
        setSession(null);
      }
    }
    verifySession();
    return () => {
      mounted = false;
    };
  }, [session?.participantId, session?.token]);

  // Forward to auth callback if confirmation code, error, or token is present in URL
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const search = window.location.search;
      const hash = window.location.hash;
      if (search.includes('code=') || search.includes('error=') || hash.includes('access_token=') || hash.includes('error=')) {
        navigate(`/auth/callback${search}${hash}`, { replace: true });
      }
    }
  }, [navigate]);

  // Synchronize session profile
  const loggedInParticipant = useMemo(() => {
    if (!session?.participantId) return null;
    const found = (data.participants || []).find((p) => p.id === session.participantId);
    if (found) return found;
    return {
      id: session.participantId,
      name: session.name || 'Competitor',
      usn: session.usn || '',
      email: session.email || '',
      avatar: session.avatar || 'steve',
      coins: Number(session.coins || data.settings?.startingCoins || 5),
    };
  }, [session, data.participants, data.settings]);

  // Load acknowledged awards when participant logs in
  useEffect(() => {
    let active = true;
    setAckLoaded(false);
    setActiveAwardEvent(null);

    if (!loggedInParticipant?.id) {
      setAcknowledgedIds([]);
      setAckLoaded(true);
      return;
    }

    fetchRemoteAcknowledgedAwardIds(loggedInParticipant.id).then((ids) => {
      if (active) {
        setAcknowledgedIds(ids);
        setAckLoaded(true);
      }
    });

    return () => {
      active = false;
    };
  }, [loggedInParticipant?.id]);

  // Trigger High Striker automatically when unseen verified score awards arrive
  useEffect(() => {
    if (!ackLoaded || !loggedInParticipant?.id) return;
    if (activeAwardRef.current) return;

    const unseen = findUnseenScoreAwards({
      participantId: loggedInParticipant.id,
      transactions: data.transactions || [],
      acknowledgedIds,
    });

    if (unseen.length > 0) {
      const evt = buildHighStrikerEvent({
        participantId: loggedInParticipant.id,
        unseenTxs: unseen,
        allTransactions: data.transactions || [],
        participants: data.participants || [],
        games: data.games || [],
      });
      if (evt) {
        setActiveAwardEvent(evt);
      }
    }
  }, [ackLoaded, loggedInParticipant?.id, data.transactions, data.participants, data.games, acknowledgedIds]);

  const handleAcknowledgeHighStriker = () => {
    if (!activeAwardEvent || !loggedInParticipant?.id) {
      setActiveAwardEvent(null);
      return;
    }
    const txIds = activeAwardEvent.txIds || [];
    const merged = Array.from(new Set([...acknowledgedIds, ...txIds]));
    setAcknowledgedIds(merged);
    markAwardsAcknowledged(loggedInParticipant.id, txIds);
    setActiveAwardEvent(null);
    soundFx.play('click');
  };

  const currentCoins = loggedInParticipant ? Number(loggedInParticipant.coins ?? 0) : 0;

  // Total competition points for logged in participant
  const myTotalPoints = useMemo(() => {
    if (!loggedInParticipant) return 0;
    return (data.transactions || [])
      .filter((tx) => tx.participantId === loggedInParticipant.id)
      .reduce((sum, tx) => sum + Number(tx.pointsDelta || 0), 0);
  }, [loggedInParticipant, data.transactions]);

  // Breakdown of games played by this participant
  const myGamesBreakdown = useMemo(() => {
    if (!loggedInParticipant) return [];
    const map = {};
    (data.transactions || [])
      .filter((tx) => tx.participantId === loggedInParticipant.id)
      .forEach((tx) => {
        const game = (data.games || []).find((g) => g.id === tx.gameId);
        const gName = game ? game.name : 'Tournament Challenge';
        map[gName] = (map[gName] || 0) + Number(tx.pointsDelta || 0);
      });
    return Object.entries(map).map(([name, points]) => ({ name, points }));
  }, [loggedInParticipant, data.transactions, data.games]);

  // Seed already-known coin refill IDs on mount/login & show minimal drumstick visual ONLY for new confirmed refills
  useEffect(() => {
    if (!loggedInParticipant?.id) {
      setActiveRefillEvent(null);
      return;
    }

    (data.coinTransactions || [])
      .filter((t) => t.participantId === loggedInParticipant.id && t.type === 'admin_grant' && Number(t.amountDelta) > 0)
      .forEach((t) => seenRefillIdsRef.current.add(t.id));
  }, [loggedInParticipant?.id]);

  useEffect(() => {
    if (!loggedInParticipant?.id) return;

    const handleConfirmedRefill = (tx) => {
      if (!tx || !tx.id) return;
      if (tx.participantId !== loggedInParticipant.id) return;
      if (tx.type !== 'admin_grant' || Number(tx.amountDelta || 0) <= 0) return;
      if (seenRefillIdsRef.current.has(tx.id)) return;
      seenRefillIdsRef.current.add(tx.id);
      setActiveRefillEvent(tx);
    };

    const unsubscribe = subscribeToCoinRefills(handleConfirmedRefill);

    // Also inspect latest newly committed local/synced coinTransactions
    const newest = (data.coinTransactions || []).find(
      (t) =>
        t.participantId === loggedInParticipant.id &&
        t.type === 'admin_grant' &&
        Number(t.amountDelta || 0) > 0 &&
        !seenRefillIdsRef.current.has(t.id)
    );
    if (newest) {
      handleConfirmedRefill(newest);
    }

    return unsubscribe;
  }, [loggedInParticipant?.id, data.coinTransactions]);

  const competition = data.activeCompetition || { name: 'ARENA X 2.0 Championship' };

  const handleTabChange = (tabId) => {
    soundFx.play('switch');
    setActiveTab(tabId);
  };

  const handleLogout = () => {
    soundFx.play('click');
    revokeParticipantSession();
    setSession(null);
    setActiveAwardEvent(null);
  };

  // Join / Enter game action with atomic coin validation & double-click protection
  const handleJoinGameClick = async (game) => {
    if (!loggedInParticipant) {
      soundFx.play('click');
      setJoinStatusBanner({
        type: 'error',
        message: 'Please sign in or register to join championship games.',
      });
      setActiveTab('register');
      return;
    }

    if (isJoining) return;

    setIsJoining(true);
    setJoinStatusBanner(null);

    try {
      if (onJoinGame) {
        const res = await Promise.resolve(
          onJoinGame({
            participantId: loggedInParticipant.id,
            gameId: game.id,
            idempotencyKey: generateIdempotencyKey('join'),
          })
        );

        if (!res?.success) {
          soundFx.play('scoreDown');
          const errMsg =
            res?.error ||
            res?.reason ||
            `Insufficient coins! Entry costs ${game.cost} coins, but your balance is ${currentCoins} coins.`;
          if (res?.sessionExpired || /valid participant login session/i.test(errMsg)) {
            revokeParticipantSession();
            setSession(null);
            setIsJoining(false);
            return;
          }
          setJoinStatusBanner({
            type: 'error',
            message: errMsg,
          });
          setIsJoining(false);
          return;
        }

        soundFx.play('spend');
        soundFx.play('coin');
        triggerCelebration();

        setSession((prev) => (prev ? { ...prev, coins: res.newBalance } : prev));
        setJoinedGames((prev) => ({ ...prev, [game.id]: true }));
        setJoinStatusBanner({
          type: 'success',
          message: `✓ Successfully joined ${game.name}! Deducted ${res.cost} virtual coins. New balance: ${res.newBalance} coins.`,
        });
      }
    } catch (err) {
      soundFx.play('scoreDown');
      setJoinStatusBanner({
        type: 'error',
        message: 'An error occurred while joining the game. Please retry.',
      });
    } finally {
      setIsJoining(false);
    }
  };

  // Dedicated Participant Welcome / Authentication Screen (Sign Up & Sign In)
  if (!session || !session.participantId) {
    return (
      <ParticipantAuthScreen
        startingCoins={data.settings?.startingCoins ?? 20}
        registeredParticipants={data.participants || []}
        onRegisterWithCode={onRegisterWithCode}
        triggerCelebration={triggerCelebration}
        onAuthSuccess={(participant, newSession, isNew) => {
          if (isNew && onRegisterParticipant) {
            onRegisterParticipant(participant);
          }
          setSession(newSession);
          setActiveTab('leaderboard');
        }}
      />
    );
  }

  const currentEmblemMeta = getEmblemMeta(loggedInParticipant.avatar);

  return (
    <div className="relative min-h-screen text-white flex flex-col justify-between selection:bg-[#55FF55] selection:text-[#141210] font-sans arcade-page-transition">
      <ParticipantArcadeBackground />

      <div className="relative z-10 flex flex-col flex-grow">
        {/* Universal Participant HUD Header */}
        <header className="sticky top-0 z-40 mc-texture-deepslate border-b-4 border-[#141210] shadow-pixel-lg select-none overflow-x-clip">
          <div className="max-w-7xl mx-auto px-3 sm:px-6">
            <div className="flex items-center justify-between h-16 sm:h-20 py-2 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  onClick={() => {
                    soundFx.play('transition');
                    navigate('/select-portal');
                  }}
                  className="mc-btn-stone p-2 shrink-0"
                  title="Return to Portal Selection"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-2 min-w-0">
                  <div className="hidden lg:flex w-9 h-9 mc-slot-dark items-center justify-center p-1.5 shrink-0">
                    <MinecraftBlockIcon type="grass" className="w-full h-full" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mc font-bold text-base sm:text-xl tracking-wide text-[#FFD038] mc-title-gold truncate">
                        ARENA X 2.0
                      </span>
                      <span className="hidden xl:inline-block px-2 py-0.5 bg-[#3C8527] text-white font-pixel text-[9px] font-bold uppercase border-2 border-[#141210] shrink-0">
                        PLAYER REALM
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Minecraft Hotbar Tabs */}
              <nav className="hidden md:flex items-center gap-1 bg-[#12100E] p-1 border-3 border-[#3A3530] shadow-inner shrink-0">
                <button
                  onClick={() => handleTabChange('leaderboard')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-pixel font-bold tracking-wider transition-all border-2 ${
                    activeTab === 'leaderboard'
                      ? 'bg-[#FFD038] text-[#141210] border-[#FFF3A8]'
                      : 'bg-[#26221E] text-[#D6CFC2] border-[#141210] hover:text-white'
                  }`}
                >
                  <Trophy className="w-3.5 h-3.5" />
                  <span>LEADERBOARD</span>
                </button>

                <button
                  onClick={() => handleTabChange('games')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-pixel font-bold tracking-wider transition-all border-2 ${
                    activeTab === 'games'
                      ? 'bg-[#55A832] text-white border-[#8DF065]'
                      : 'bg-[#26221E] text-[#D6CFC2] border-[#141210] hover:text-white'
                  }`}
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                  <span>GAMES ({data.games.length})</span>
                </button>

                <button
                  onClick={() => handleTabChange('profile')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-pixel font-bold tracking-wider transition-all border-2 ${
                    activeTab === 'profile'
                      ? 'bg-[#4EE2EC] text-[#141210] border-[#B6FAFF]'
                      : 'bg-[#26221E] text-[#D6CFC2] border-[#141210] hover:text-white'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>PROFILE</span>
                </button>
              </nav>

              {/* Right Side: Minecraft Heart Coin Meter, XP, Profile Pill & Audio */}
              <div className="flex items-center gap-1.5 shrink-0">
                <MinecraftHeartCoinDisplay coins={currentCoins} size="sm" />

                <div
                  title="Authoritative XP (Leaderboard Ranking)"
                  className="hidden xl:flex items-center gap-1.5 bg-[#141210] px-2.5 py-1 border-2 border-[#55A832] text-xs font-mono"
                >
                  <MinecraftBlockIcon type="emerald" className="w-4 h-4" />
                  <span className="font-bold text-[#6CC349] text-xs">{myTotalPoints} XP</span>
                </div>

                <div className="flex items-center gap-1.5 mc-panel-inventory px-2 py-1">
                  <div className="w-6 h-6 mc-slot p-0.5 flex items-center justify-center shrink-0">
                    <MinecraftEmblem value={loggedInParticipant.avatar} className="w-full h-full text-sm" />
                  </div>
                  <div className="hidden lg:block text-left font-mono">
                    <span className="font-bold text-[11px] block leading-tight truncate max-w-[90px] text-[#141210]">
                      {loggedInParticipant.name}
                    </span>
                  </div>
                  <button
                    onClick={handleLogout}
                    className="text-[#4A4A4A] hover:text-[#DF302B] p-0.5 transition-colors"
                    title="Sign Out"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  onClick={() => setIsAudioModalOpen(true)}
                  className="mc-btn-stone p-2 text-xs shrink-0"
                  title="Audio Settings"
                >
                  <Sliders className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Mobile & Tablet Tab Bar */}
            <div className="flex md:hidden items-center justify-between py-2 border-t-2 border-[#3A3530] gap-1">
              <button
                onClick={() => handleTabChange('leaderboard')}
                className={`flex-1 py-1.5 text-xs font-pixel font-bold text-center border-2 ${
                  activeTab === 'leaderboard'
                    ? 'bg-[#FFD038] text-[#141210] border-[#FFF3A8]'
                    : 'bg-[#26221E] text-[#D6CFC2] border-[#141210]'
                }`}
              >
                LEADERBOARD
              </button>
              <button
                onClick={() => handleTabChange('games')}
                className={`flex-1 py-1.5 text-xs font-pixel font-bold text-center border-2 ${
                  activeTab === 'games'
                    ? 'bg-[#55A832] text-white border-[#8DF065]'
                    : 'bg-[#26221E] text-[#D6CFC2] border-[#141210]'
                }`}
              >
                GAMES ({data.games.length})
              </button>
              <button
                onClick={() => handleTabChange('profile')}
                className={`flex-1 py-1.5 text-xs font-pixel font-bold text-center border-2 ${
                  activeTab === 'profile'
                    ? 'bg-[#4EE2EC] text-[#141210] border-[#B6FAFF]'
                    : 'bg-[#26221E] text-[#D6CFC2] border-[#141210]'
                }`}
              >
                PROFILE
              </button>
            </div>
          </div>
        </header>

        {/* Live Score Ticker Tape */}
        <LiveTicker
          activeEvent={competition}
          transactions={data.transactions}
          participants={data.participants}
          games={data.games}
        />

        {/* Participant Main Body */}
        <main className="max-w-7xl mx-auto px-4 sm:px-6 w-full flex-grow py-6">
          {loggedInParticipant && (
            <div className="mb-6 mc-panel-obsidian p-4 space-y-3">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 mc-slot p-1.5 flex items-center justify-center shrink-0">
                    <MinecraftEmblem value={loggedInParticipant.avatar} className="w-full h-full text-2xl" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mc font-bold text-lg text-[#FFD038]">
                        {loggedInParticipant.name}
                      </span>
                      <span className="px-2 py-0.5 bg-[#3C8527] text-white font-pixel text-[8px] font-bold uppercase border border-[#141210]">
                        {currentEmblemMeta ? currentEmblemMeta.label.toUpperCase() : 'VERIFIED PLAYER'}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-[#B8B0A0]">
                      Signed in as {loggedInParticipant.name}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3 font-mono text-xs">
                  <MinecraftHeartCoinDisplay coins={currentCoins} size="md" showLabel />
                  <div className="text-center bg-[#141210] px-3.5 py-1.5 border-2 border-[#55A832]">
                    <span className="text-[9px] text-[#6CC349] block font-pixel font-bold">TOTAL XP</span>
                    <span className="font-bold text-base text-[#6CC349]">{myTotalPoints} XP</span>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-[#3A3530]">
                <MinecraftXpBar totalPoints={myTotalPoints} compact />
              </div>
            </div>
          )}

          {activeTab === 'leaderboard' && (
            <PublicLeaderboard
              leaderboard={leaderboard}
              activeEvent={competition}
              games={data.games}
              transactions={data.transactions}
              participants={data.participants}
              triggerCelebration={triggerCelebration}
            />
          )}

          {activeTab === 'profile' && loggedInParticipant && (
            <div className="max-w-2xl mx-auto space-y-6">
              <div className="mc-panel-obsidian p-6 sm:p-8 text-white">
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 border-b-3 border-[#3A3530] pb-6">
                  <div className="w-20 h-20 mc-slot p-2 flex items-center justify-center shrink-0">
                    <MinecraftEmblem value={loggedInParticipant.avatar} className="w-full h-full text-4xl" />
                  </div>
                  <div className="text-center sm:text-left flex-grow">
                    <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                      <h2 className="font-mc font-bold text-2xl sm:text-3xl text-[#FFD038]">
                        {loggedInParticipant.name}
                      </h2>
                      <span className="px-2.5 py-0.5 bg-[#3C8527] text-white font-pixel text-[9px] font-bold uppercase border border-[#141210]">
                        <ShieldCheck className="w-2.5 h-2.5 inline mr-0.5" /> VERIFIED PLAYER
                      </span>
                    </div>
                    <p className="font-mono text-xs text-[#B8B0A0] mt-1">
                      Assigned Emblem:{' '}
                      <strong className="text-[#FFD038]">
                        {currentEmblemMeta ? currentEmblemMeta.label : 'Classic'}
                      </strong>{' '}
                      (Locked)
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-6">
                  <div className="bg-[#141210] p-4 border-2 border-[#FFD038] flex flex-col items-center justify-center">
                    <span className="text-[10px] font-pixel text-[#FFD038] block font-bold mb-2">
                      COIN HEALTH METER
                    </span>
                    <MinecraftHeartCoinDisplay coins={currentCoins} size="lg" showLabel />
                  </div>

                  <div className="bg-[#141210] p-4 border-2 border-[#55A832] text-center">
                    <span className="text-[10px] font-pixel text-[#6CC349] block font-bold">TOURNAMENT XP</span>
                    <span className="font-mono text-2xl font-bold text-[#6CC349] mt-1 flex items-center justify-center gap-2">
                      <MinecraftBlockIcon type="emerald" className="w-6 h-6" />
                      {myTotalPoints} XP
                    </span>
                    <span className="text-[10px] font-mono text-[#B8B0A0]">Leaderboard Ranking Score</span>
                  </div>
                </div>

                {/* Experience Level & Unlocked Milestone Titles */}
                <div className="bg-[#141210] p-4 border-2 border-[#3C8527] mb-6">
                  <span className="text-[10px] font-pixel text-[#80FF20] block font-bold mb-2 uppercase tracking-wider">
                    XP PROGRESSION &amp; UNLOCKED TITLES
                  </span>
                  <MinecraftXpBar totalPoints={myTotalPoints} showMilestones />
                </div>

                {/* Score breakdown across games */}
                <div className="bg-[#141210] p-4 border-2 border-[#3A3530] space-y-3 mb-6">
                  <span className="text-xs font-pixel text-[#FFD038] font-bold block uppercase tracking-wider">
                    YOUR QUEST BREAKDOWN ({myGamesBreakdown.length} PLAYED)
                  </span>
                  <div className="space-y-2">
                    {myGamesBreakdown.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-2.5 mc-panel-inventory font-mono text-xs font-bold"
                      >
                        <span>{item.name}</span>
                        <span className="font-bold text-[#141210] bg-[#FFD038] px-2 py-0.5 border border-[#141210]">
                          +{item.points} XP
                        </span>
                      </div>
                    ))}
                    {myGamesBreakdown.length === 0 && (
                      <p className="text-xs font-mono text-[#B8B0A0] text-center py-4">
                        You have not recorded points in any games yet. Enter championship games to compete!
                      </p>
                    )}
                  </div>
                </div>

                {/* Participant Coin Transaction Ledger (Entries, Refunds, Refills) */}
                {(() => {
                  const myCoinHistory = (data.coinTransactions || [])
                    .filter((t) => t.participantId === loggedInParticipant.id)
                    .slice(0, 12);
                  return (
                    <div className="bg-[#141210] p-4 border-2 border-[#3A3530] space-y-3">
                      <span className="text-xs font-pixel text-[#FFD038] font-bold block uppercase tracking-wider">
                        COIN TRANSACTION HISTORY ({myCoinHistory.length})
                      </span>
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {myCoinHistory.map((tx) => {
                          const delta = Number(tx.amountDelta || 0);
                          const isPositive = delta >= 0;
                          return (
                            <div
                              key={tx.id}
                              className="flex items-center justify-between gap-3 p-2.5 bg-[#1D1A17] border border-[#3A3530] font-mono text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    className={`px-1.5 py-0.5 text-[9px] font-pixel font-bold border border-[#141210] ${
                                      tx.type === 'win_refund'
                                        ? 'bg-[#FFD038] text-[#141210]'
                                        : tx.type === 'game_entry'
                                        ? 'bg-[#8F1916] text-white'
                                        : 'bg-[#3C8527] text-white'
                                    }`}
                                  >
                                    {tx.type === 'win_refund'
                                      ? 'WIN REFUND'
                                      : tx.type === 'game_entry'
                                      ? 'ENTRY'
                                      : tx.type === 'starting_allocation'
                                      ? 'WELCOME'
                                      : 'ADJUST'}
                                  </span>
                                  <span className="text-[#EFE9D8] font-bold truncate">
                                    {tx.reason || tx.gameName || 'Coin Activity'}
                                  </span>
                                </div>
                                <span className="text-[10px] text-[#B8B0A0] block mt-0.5">
                                  Bal: {tx.newBalance ?? '—'} Coins
                                </span>
                              </div>
                              <span
                                className={`font-bold shrink-0 ${
                                  isPositive ? 'text-[#8DF065]' : 'text-[#FF8C87]'
                                }`}
                              >
                                {isPositive ? `+${delta}` : delta}
                              </span>
                            </div>
                          );
                        })}
                        {myCoinHistory.length === 0 && (
                          <p className="text-xs font-mono text-[#B8B0A0] text-center py-4">
                            No coin transactions recorded yet.
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })()}

                <div className="pt-6 border-t-2 border-[#3A3530] flex justify-between items-center mt-6">
                  <span className="text-xs font-mono text-[#B8B0A0] font-bold">
                    Authenticated Player Session
                  </span>
                  <button
                    onClick={handleLogout}
                    className="mc-btn-stone text-xs py-2.5 px-4 flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>LOG OUT</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'games' && (
            <div className="space-y-6">
              {joinStatusBanner && (
                <div
                  className={`p-4 border-4 border-[#141210] shadow-pixel-lg flex items-center justify-between gap-3 ${
                    joinStatusBanner.type === 'success'
                      ? 'bg-[#3C8527] text-white'
                      : 'bg-[#DF302B] text-white'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {joinStatusBanner.type === 'success' ? (
                      <CheckCircle2 className="w-6 h-6 shrink-0 text-[#FFD038]" />
                    ) : (
                      <AlertTriangle className="w-6 h-6 shrink-0 text-white" />
                    )}
                    <span className="font-mono text-xs sm:text-sm font-bold">
                      {joinStatusBanner.message}
                    </span>
                  </div>
                  <button
                    onClick={() => setJoinStatusBanner(null)}
                    className="p-1 hover:bg-black/20 text-current transition-colors"
                    title="Dismiss notification"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              )}

              <div className="mc-panel-obsidian p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                <div>
                  <span className="px-3 py-1 bg-[#3C8527] text-white font-pixel text-[10px] font-bold uppercase border-2 border-[#141210] shadow-pixel-sm inline-block mb-2">
                    REALM QUEST CATALOG
                  </span>
                  <h2 className="font-mc font-bold text-3xl sm:text-5xl text-[#FFD038] mc-title-gold">
                    CHAMPIONSHIP GAMES
                  </h2>
                  <p className="text-[#E6DFCE] font-sans text-xs sm:text-sm mt-1 max-w-2xl font-medium">
                    Events hosted by realm operators. Virtual coins unlock entry to games. Earned XP determines your level and leaderboard rank.
                  </p>
                </div>

                <div className="bg-[#141210] p-4 sm:p-5 border-3 border-[#FFD038] flex flex-col items-center shrink-0 min-w-[210px]">
                  <span className="text-[10px] font-pixel text-[#FFD038] block font-bold mb-2">
                    YOUR COIN BALANCE
                  </span>
                  <MinecraftHeartCoinDisplay coins={currentCoins} size="lg" showLabel />
                  <span className="text-[10px] font-mono text-[#B8B0A0] block mt-2">
                    {loggedInParticipant ? 'Heart fills proportionally to 20 coins' : 'Sign in to view coins'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {(data.games || []).map((g) => {
                  const summary = getParticipantGameSummary({
                    participantId: loggedInParticipant?.id,
                    game: g,
                    gameEntries: data.gameEntries || [],
                    participantGameStats: data.participantGameStats || [],
                  });
                  const baseCost = summary.baseCost;
                  const entryCost = summary.currentEntryCost;
                  const canAfford = loggedInParticipant ? currentCoins >= entryCost : false;
                  const myGameHistory = loggedInParticipant
                    ? (data.gameEntries || [])
                        .filter((e) => e.participantId === loggedInParticipant.id && e.gameId === g.id)
                        .slice(0, 4)
                    : [];

                  return (
                    <div
                      key={g.id}
                      className="group p-6 mc-panel-inventory space-y-4 hover:-translate-y-1 transition-all duration-200"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3.5">
                          <div className="w-14 h-14 mc-slot flex items-center justify-center p-2.5 shrink-0">
                            <MinecraftBlockIcon type="emerald" className="w-full h-full" />
                          </div>
                          <div>
                            <h3 className="font-mc font-bold text-xl sm:text-2xl text-[#141210]">
                              {g.name}
                            </h3>
                            <span className="text-xs font-mono text-[#4A4A4A] font-bold block mt-0.5">
                              GAME ID: {g.id} • +{Number(g.defaultPoints || 10)} XP ON WIN
                              {Number(g.defaultCoinRefund || 0) > 0
                                ? ` • +${Number(g.defaultCoinRefund)} COINS REFUND ON WIN`
                                : ''}
                            </span>
                          </div>
                        </div>

                        <span className={`px-3 py-1 font-pixel text-[9px] font-bold border-2 border-[#141210] ${
                          g.isActive ? 'bg-[#3C8527] text-white' : 'bg-[#8B8B8B] text-[#212121]'
                        }`}>
                          {g.isActive ? 'PLAYABLE' : 'OFFLINE'}
                        </span>
                      </div>

                      {/* Authoritative Escalating Entry Cost & Wins Breakdown */}
                      <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
                        <div className="bg-[#E8E8E8] p-3 border-2 border-[#373737]">
                          <span className="text-[10px] text-[#4A4A4A] font-bold block uppercase">ORIGINAL COST</span>
                          <span className="text-sm font-bold text-[#141210]">{baseCost} COINS</span>
                        </div>
                        <div className={`p-3 border-2 ${entryCost > baseCost ? 'bg-[#FFF3A8] border-[#C98A10]' : 'bg-[#A8A8A8] border-[#373737]'}`}>
                          <span className="text-[10px] text-[#212121] font-bold block uppercase">
                            CURRENT ENTRY {summary.approvedWins > 0 ? `(×${2 ** summary.approvedWins})` : ''}
                          </span>
                          <span className="text-base font-bold text-[#141210] flex items-center gap-1">
                            <Coins className="w-4 h-4 text-[#9E6806]" />
                            {entryCost} COINS
                          </span>
                        </div>
                        <div className="bg-[#E2F3D9] p-2.5 border-2 border-[#2D681B]">
                          <span className="text-[10px] text-[#1E4D12] font-bold block uppercase">APPROVED WINS</span>
                          <span className="text-sm font-bold text-[#1E4D12]">{summary.approvedWins}</span>
                        </div>
                        <div className="bg-[#FFF7D6] p-2.5 border-2 border-[#C98A10]">
                          <span className="text-[10px] text-[#7D4E00] font-bold block uppercase">WIN COIN REFUND</span>
                          <span className="text-sm font-bold text-[#1E4D12]">
                            +{Math.max(0, Number(g.defaultCoinRefund || 0))} COINS
                          </span>
                        </div>
                        <div className="bg-[#E8E8E8] p-2.5 border-2 border-[#373737] col-span-2">
                          <span className="text-[10px] text-[#4A4A4A] font-bold block uppercase">PREV ATTEMPTS</span>
                          <span className="text-sm font-bold text-[#141210]">
                            {summary.totalAttempts}
                            {summary.pendingCount > 0 ? ` (${summary.pendingCount} pending)` : ''}
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={() => handleJoinGameClick({ ...g, cost: entryCost })}
                        disabled={!g.isActive || isJoining || (loggedInParticipant && !canAfford)}
                        className={`w-full py-3 font-pixel font-bold text-xs sm:text-sm uppercase flex items-center justify-center gap-2 ${
                          !g.isActive
                            ? 'mc-btn-stone opacity-50 cursor-not-allowed'
                            : !canAfford && loggedInParticipant
                            ? 'mc-btn-red opacity-85 cursor-not-allowed'
                            : summary.totalAttempts > 0
                            ? 'mc-btn-green'
                            : 'mc-btn-gold'
                        }`}
                      >
                        {!g.isActive ? (
                          <span>GAME CURRENTLY OFFLINE</span>
                        ) : !loggedInParticipant ? (
                          <>
                            <User className="w-4 h-4" />
                            <span>SIGN IN TO PLAY ({entryCost} COINS)</span>
                          </>
                        ) : !canAfford ? (
                          <>
                            <AlertTriangle className="w-4 h-4" />
                            <span>INSUFFICIENT COINS (NEED {entryCost - currentCoins} MORE)</span>
                          </>
                        ) : summary.totalAttempts > 0 ? (
                          <>
                            <Play className="w-4 h-4" />
                            <span>RETRY ({entryCost} COINS)</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-4 h-4" />
                            <span>PLAY ({entryCost} COINS)</span>
                          </>
                        )}
                      </button>

                      {myGameHistory.length > 0 && (
                        <div className="bg-[#141210] p-3 border-2 border-[#373737] space-y-1.5 font-mono text-[11px]">
                          <span className="font-pixel text-[9px] text-[#FFD038] font-bold block">
                            YOUR ATTEMPT HISTORY
                          </span>
                          {myGameHistory.map((h) => {
                            const out = h.outcome || GAME_ENTRY_OUTCOME.PENDING;
                            const badgeColor =
                              out === GAME_ENTRY_OUTCOME.WON
                                ? 'text-[#8DF065]'
                                : out === GAME_ENTRY_OUTCOME.LOST
                                ? 'text-[#FF8C87]'
                                : out === GAME_ENTRY_OUTCOME.REJECTED
                                ? 'text-[#FFB347]'
                                : 'text-[#FFD038]';
                            return (
                              <div key={h.id} className="flex items-center justify-between text-[#E6DFCE]">
                                <span>
                                  Attempt #{h.attemptNumber || 1} ({h.entryCost ?? entryCost} coins)
                                </span>
                                <span className={`font-bold uppercase ${badgeColor}`}>
                                  {out === GAME_ENTRY_OUTCOME.WON
                                    ? `WON${Number(h.coinRefundAmount || 0) > 0 ? ` • +${Number(h.coinRefundAmount)} COINS` : ''}`
                                    : out === GAME_ENTRY_OUTCOME.LOST
                                    ? 'LOST'
                                    : out === GAME_ENTRY_OUTCOME.REJECTED
                                    ? 'NEEDS REVIEW'
                                    : 'PENDING'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {loggedInParticipant && g.isActive && !canAfford && (
                        <div className="bg-[#141210]/90 border-2 border-[#FFD038]/60 px-3 py-2 text-[11px] font-mono text-[#FFE49E]">
                          Need more coins? Give your player name{' '}
                          <strong className="text-[#FFD038]">{loggedInParticipant.name}</strong>{' '}
                          at the Coordinator Desk for an authorised coin refill.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {data.games.length === 0 && (
                <div className="p-12 sm:p-16 text-center mc-panel-inventory">
                  <div className="w-16 h-16 mc-slot mx-auto flex items-center justify-center p-3 mb-4">
                    <MinecraftBlockIcon type="torch" className="w-full h-full" />
                  </div>
                  <h3 className="font-mc font-bold text-2xl text-[#141210]">NO ACTIVE GAMES YET</h3>
                  <p className="font-mono text-xs text-[#373737] mt-2 max-w-md mx-auto font-bold">
                    Realm operators have not configured active tournament games yet. Check back soon or add games from the Admin Command Portal.
                  </p>
                </div>
              )}
            </div>
          )}
        </main>

        {/* Platform Footer */}
        <footer className="relative z-20 w-full select-none mt-12">
          <div className="mc-grass-strip h-3.5 w-full" />
          <div className="mc-dirt-strip py-4 px-6">
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between text-xs font-mono text-white font-bold gap-3">
              <div className="flex items-center gap-2">
                <MinecraftBlockIcon type="grass" className="w-5 h-5" />
                <span className="text-[#FFD038] font-pixel text-[10px]">
                  ARENA X 2.0 REALM CHAMPIONSHIP
                </span>
                <span className="text-[#EFE9D8] text-[10px] hidden md:inline">
                  • VERIFIED PARTICIPANTS
                </span>
              </div>
              <div className="text-[10px] font-pixel text-[#EFE9D8]">
                PLAYERS: {data.participants.length} • GAMES: {data.games.length}
              </div>
            </div>
          </div>
        </footer>
      </div>

      {/* Confirmed Coin Refill Minimal Drumstick Visual */}
      <DrumstickRefillBanner
        refillEvent={activeRefillEvent}
        onDismiss={() => setActiveRefillEvent(null)}
      />

      {/* High Striker Points Award Modal */}
      <HighStrikerModal
        isOpen={Boolean(activeAwardEvent)}
        awardEvent={activeAwardEvent}
        onAcknowledge={handleAcknowledgeHighStriker}
        triggerCelebration={triggerCelebration}
      />

      <AudioSettingsModal
        isOpen={isAudioModalOpen}
        onClose={() => setIsAudioModalOpen(false)}
      />
    </div>
  );
}
