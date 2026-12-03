import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users,
  Gamepad2,
  Coins,
  Trophy,
  LogOut,
  ArrowLeft,
  Sparkles,
  Sliders,
  Ticket,
  History,
} from 'lucide-react';
import AudioSettingsModal from '../components/AudioSettingsModal';
import AdminDashboard from './AdminDashboard';
import GameManagement from './GameManagement';
import ScoringManagement from './ScoringManagement';
import ParticipantRosterManager from '../components/admin/ParticipantRosterManager';
import CoinEconomyManager from '../components/admin/CoinEconomyManager';
import RegistrationCodeManager from '../components/admin/RegistrationCodeManager';
import GameHistoryManager from '../components/admin/GameHistoryManager';
import AdminLogin from '../components/admin/AdminLogin';
import LiveTicker from '../components/LiveTicker';
import AdminArcadeBackground from '../components/backgrounds/AdminArcadeBackground';
import MinecraftBlockIcon from '../components/minecraft/MinecraftBlockIcon';
import { soundFx } from '../utilities/soundFx';
import { getAdminSession, validateAdminSession, revokeAdminSession } from '../services/api/authService';

export default function AdminPortal({
  data,
  leaderboard,
  onSaveGame,
  onDeleteGame,
  onToggleGameActive,
  onAwardScore,
  onRollbackTransaction,
  onAddParticipant,
  onRemoveParticipant,
  onUpdateStartingCoins,
  onAdjustParticipantCoins,
  onGenerateRegistrationCode,
  onRevokeRegistrationCode,
  onDeleteRedeemedCode,
  onMarkGameEntryPlayed,
  onReviewGameAttempt,
  triggerCelebration,
}) {
  const navigate = useNavigate();
  const [adminSession, setAdminSession] = useState(() => getAdminSession());
  const [isVerifyingSession, setIsVerifyingSession] = useState(true);

  const [currentTab, setCurrentTab] = useState('leaderboard'); // 'leaderboard' | 'games' | 'participants' | 'coins' | 'scoring'
  const [quickScoreParticipantId, setQuickScoreParticipantId] = useState(null);
  const [isAudioModalOpen, setIsAudioModalOpen] = useState(false);

  // Validate session integrity on mount and prevent spoofing
  useEffect(() => {
    let isMounted = true;
    async function verify() {
      const current = getAdminSession();
      if (!current) {
        if (isMounted) {
          setAdminSession(null);
          setIsVerifyingSession(false);
        }
        return;
      }
      const isValid = await validateAdminSession(current);
      if (isMounted) {
        if (!isValid) {
          revokeAdminSession();
          setAdminSession(null);
        } else {
          setAdminSession(getAdminSession() || current);
        }
        setIsVerifyingSession(false);
      }
    }
    verify();
    return () => {
      isMounted = false;
    };
  }, []);

  const competition = data.activeCompetition || { name: 'ARENA X 2.0 Tournament' };
  const operatorIdentity = adminSession?.operator || adminSession?.email || 'Coordinator';

  const handleLoginSuccess = (session) => {
    setAdminSession(session);
  };

  const handleLogout = () => {
    soundFx.play('click');
    revokeAdminSession();
    setAdminSession(null);
  };

  const handleTabChange = (tabId) => {
    soundFx.play('switch');
    setCurrentTab(tabId);
  };

  const handleOpenQuickScore = (participantId = null) => {
    setQuickScoreParticipantId(participantId);
    setCurrentTab('scoring');
  };

  // If verifying active session token, display brief secure loader
  if (isVerifyingSession && getAdminSession()) {
    return (
      <div className="relative min-h-screen bg-transparent flex items-center justify-center text-white font-mono text-sm">
        <AdminArcadeBackground />
        <div className="relative z-10 mc-panel-inventory p-6 text-[#141210] text-center">
          <div className="w-12 h-12 mc-slot mx-auto flex items-center justify-center p-2 mb-3 animate-bounce">
            <MinecraftBlockIcon type="command" className="w-full h-full" />
          </div>
          <p className="font-pixel text-xs font-bold">VERIFYING OPERATOR PASSKEY...</p>
        </div>
      </div>
    );
  }

  // If not logged in as admin, show the restricted login screen
  if (!adminSession) {
    return (
      <AdminLogin
        onLoginSuccess={handleLoginSuccess}
        onReturnToPortals={() => navigate('/select-portal')}
      />
    );
  }

  const navItems = [
    { id: 'leaderboard', label: 'LEADERBOARD', icon: Trophy },
    { id: 'games', label: 'GAMES', icon: Gamepad2 },
    { id: 'participants', label: 'PLAYERS', icon: Users },
    { id: 'codes', label: 'CODES', icon: Ticket },
    { id: 'history', label: 'HISTORY', icon: History },
    { id: 'coins', label: 'COINS', icon: Coins },
    { id: 'scoring', label: 'SCORING', icon: Trophy },
  ];

  return (
    <div className="relative min-h-screen bg-transparent text-white flex flex-col justify-between selection:bg-[#55FF55] selection:text-[#141210] font-sans arcade-page-transition">
      {/* Live 3D Minecraft Shaders World Backdrop */}
      <AdminArcadeBackground />

      <div className="relative z-10 flex flex-col flex-grow">
        {/* Admin Command Header */}
        <header className="sticky top-0 z-40 mc-texture-deepslate border-b-4 border-[#141210] shadow-pixel-lg select-none overflow-x-clip">
          <div className="max-w-7xl mx-auto px-3 sm:px-6">
            <div className="flex items-center justify-between h-16 sm:h-20 py-2 gap-2">
              {/* Brand & Portal Switch */}
              <div className="flex items-center gap-2 min-w-0">
                <button
                  onClick={() => navigate('/select-portal')}
                  className="mc-btn-stone p-2 shrink-0"
                  title="Return to Portal Selection"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-2 min-w-0">
                  <div className="hidden lg:flex w-9 h-9 mc-slot-dark items-center justify-center p-1.5 shrink-0">
                    <MinecraftBlockIcon type="command" className="w-full h-full" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mc font-bold text-base sm:text-xl tracking-wide text-[#FFD038] mc-title-gold truncate">
                        ARENA X 2.0
                      </span>
                      <span className="hidden xl:inline-block px-2 py-0.5 bg-[#DF302B] text-white font-pixel text-[9px] font-bold uppercase border-2 border-[#141210] shrink-0">
                        OP: {operatorIdentity.split('@')[0].slice(0, 14)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Minecraft Hotbar Navigation Tabs */}
              <nav className="hidden lg:flex items-center gap-1 bg-[#12100E] p-1 border-3 border-[#3A3530] shadow-inner shrink-0">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleTabChange(item.id)}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-pixel font-bold tracking-wider transition-all border-2 ${
                        isActive
                          ? 'bg-[#FFD038] text-[#141210] border-[#FFF3A8]'
                          : 'bg-[#26221E] text-[#D6CFC2] border-[#141210] hover:text-white hover:bg-[#342E28]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              {/* Action Controls */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => setIsAudioModalOpen(true)}
                  className="mc-btn-gold p-2 text-xs"
                  title="Audio Settings"
                >
                  <Sliders className="w-3.5 h-3.5" />
                </button>

                <button
                  onClick={() => {
                    soundFx.play('fanfare');
                    triggerCelebration();
                  }}
                  className="mc-btn-green p-2"
                  title="Celebrate Achievement"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#FFD038]" />
                </button>

                <button
                  onClick={handleLogout}
                  className="mc-btn-stone flex items-center gap-1 text-xs py-1.5 px-2.5"
                  title="Log out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline font-mono">LOGOUT</span>
                </button>
              </div>
            </div>

            {/* Mobile / Tablet Hotbar */}
            <div className="flex lg:hidden items-center gap-1 py-2 border-t-2 border-[#3A3530] overflow-x-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleTabChange(item.id)}
                    className={`flex items-center gap-1 px-3 py-1.5 text-[10px] font-pixel font-bold whitespace-nowrap border-2 ${
                      isActive
                        ? 'bg-[#FFD038] text-[#141210] border-[#FFF3A8]'
                        : 'bg-[#26221E] text-[#D6CFC2] border-[#141210] hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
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

        {/* Admin Modules Body */}
        <main className="max-w-7xl mx-auto px-4 sm:px-6 w-full flex-grow py-6">
          {currentTab === 'leaderboard' && (
            <AdminDashboard
              data={data}
              leaderboard={leaderboard}
              setCurrentView={setCurrentTab}
              onOpenQuickScore={handleOpenQuickScore}
              triggerCelebration={triggerCelebration}
            />
          )}

          {currentTab === 'participants' && (
            <ParticipantRosterManager
              participants={data.participants || []}
              onAddParticipant={onAddParticipant}
              onRemoveParticipant={onRemoveParticipant}
            />
          )}

          {currentTab === 'games' && (
            <GameManagement
              games={data.games}
              onSaveGame={onSaveGame}
              onDeleteGame={onDeleteGame}
              onToggleGameActive={onToggleGameActive}
            />
          )}

          {currentTab === 'coins' && (
            <CoinEconomyManager
              data={data}
              onUpdateStartingCoins={onUpdateStartingCoins}
              onAdjustParticipantCoins={onAdjustParticipantCoins}
              operatorIdentity={operatorIdentity}
            />
          )}

          {currentTab === 'scoring' && (
            <ScoringManagement
              data={data}
              onAwardScore={onAwardScore}
              onRollbackTransaction={onRollbackTransaction}
              quickParticipantId={quickScoreParticipantId}
              operatorIdentity={operatorIdentity}
            />
          )}

          {currentTab === 'codes' && (
            <RegistrationCodeManager
              data={data}
              onGenerateRegistrationCode={async (payload) => {
                const res = await onGenerateRegistrationCode(payload);
                if (res && !res.success && (res.sessionExpired || /unauthorized/i.test(res.error || ''))) {
                  revokeAdminSession();
                  setAdminSession(null);
                }
                return res;
              }}
              onRevokeRegistrationCode={onRevokeRegistrationCode}
              onDeleteRedeemedCode={onDeleteRedeemedCode}
            />
          )}

          {currentTab === 'history' && (
            <GameHistoryManager
              data={data}
              onMarkGameEntryPlayed={onMarkGameEntryPlayed}
              onReviewGameAttempt={onReviewGameAttempt}
            />
          )}
        </main>

        {/* Footer */}
        <footer className="w-full mt-16 select-none">
          <div className="mc-grass-strip h-3 w-full" />
          <div className="mc-dirt-strip py-4 px-6 text-center text-xs font-mono text-white">
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-[#FFD038]">
                <span className="font-pixel text-xs">ARENA X 2.0</span>
                <span>•</span>
                <span>COMMAND ADMIN CONSOLE</span>
              </div>
              <div className="text-xs font-pixel text-[#EFE9D8]">
                OPERATOR: {operatorIdentity}
              </div>
            </div>
          </div>
        </footer>

        <AudioSettingsModal
          isOpen={isAudioModalOpen}
          onClose={() => setIsAudioModalOpen(false)}
        />
      </div>
    </div>
  );
}
