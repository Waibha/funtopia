import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Trophy,
  ShieldCheck,
  ArrowRight,
  ArrowLeft,
  Users,
  Lock,
  Gamepad2,
  Coins,
  Calendar,
  UserPlus,
} from 'lucide-react';
import { soundFx } from '../utilities/soundFx';
import AuthArcadeBackground from '../components/backgrounds/AuthArcadeBackground';
import MinecraftBlockIcon from '../components/minecraft/MinecraftBlockIcon';

export default function PortalSelectPage() {
  const navigate = useNavigate();

  const handleSelect = (destination) => {
    soundFx.play('coin');
    navigate(destination);
  };

  const handleBack = () => {
    soundFx.play('switch');
    navigate('/');
  };

  return (
    <div className="relative min-h-screen bg-transparent text-white flex flex-col justify-between select-none overflow-x-hidden font-sans arcade-page-transition">
      {/* Live Persistent 3D Minecraft World Translucent Vignette */}
      <AuthArcadeBackground />

      {/* Top Header */}
      <div className="relative z-10 max-w-7xl mx-auto w-full flex items-center justify-between p-4 sm:p-6">
        <button
          onClick={handleBack}
          className="mc-btn-stone text-[11px] py-2 px-3.5 flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>RETURN TO TITLE</span>
        </button>

        <div className="flex items-center gap-3">
          <div className="mc-panel-obsidian px-3 py-1.5 flex items-center gap-2 font-pixel text-[10px] text-[#6CC349]">
            <span className="w-2.5 h-2.5 bg-[#55FF55] border border-[#141210] inline-block animate-pulse" />
            <span>WORLD SELECT</span>
          </div>
        </div>
      </div>

      {/* Main Choice Stage */}
      <main className="relative z-10 max-w-5xl mx-auto w-full my-auto py-4 px-4">
        <div className="text-center mb-5">
          <div className="inline-flex items-center gap-2 px-4 py-1 mc-panel-obsidian border-2 border-[#141210] mb-2">
            <MinecraftBlockIcon type="emerald" className="w-4 h-4" />
            <span className="font-pixel text-[10px] text-[#FFD038] uppercase tracking-widest">
              CHOOSE YOUR GAME MODE
            </span>
          </div>
          <h2 className="font-mc font-bold text-3xl sm:text-5xl text-white mc-title-stone tracking-wide">
            CHOOSE YOUR PORTAL
          </h2>
          <p className="text-[#E6DFCE] font-mono text-xs sm:text-sm mt-2 max-w-xl mx-auto bg-[#141210]/65 px-4 py-1.5 border-2 border-[#141210]">
            Select your destination in the ARENA X 2.0 realm. Join as a competitor to spend coins and climb the rankings, or open the Command Portal to run the tournament.
          </p>
        </div>

        {/* Dual Portal Choices */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-7 items-stretch max-w-4xl mx-auto">
          {/* PORTAL CHOICE 1: PARTICIPANT PORTAL */}
          <div
            onClick={() => handleSelect('/participant')}
            className="group cursor-pointer mc-panel-inventory p-5 sm:p-6 hover:-translate-y-1.5 transition-all duration-200 flex flex-col justify-between relative overflow-hidden"
          >
            <div className="absolute top-0 right-0 bg-[#3C8527] text-white font-pixel text-[9px] font-bold px-3 py-1 border-l-3 border-b-3 border-[#141210]">
              PUBLIC REALM
            </div>

            <div>
              <div className="flex items-center gap-4 mb-5">
                <div className="w-14 h-14 sm:w-16 sm:h-16 mc-slot p-2.5 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <MinecraftBlockIcon type="grass" className="w-full h-full" />
                </div>
                <div>
                  <span className="font-pixel text-[10px] text-[#2D681B] font-bold block">
                    FOR COMPETITORS & PLAYERS
                  </span>
                  <h3 className="font-mc font-bold text-xl sm:text-2xl text-[#141210]">
                    PARTICIPANT PORTAL
                  </h3>
                </div>
              </div>

              {/* Mini Biome Inventory Bar */}
              <div className="w-full h-24 sm:h-28 mc-panel-obsidian mb-5 p-3 flex items-center justify-around relative overflow-hidden">
                <div className="flex items-center justify-center gap-4 sm:gap-6 z-10">
                  <div className="text-center">
                    <div className="w-10 h-10 mc-slot-dark mx-auto flex items-center justify-center mb-1">
                      <UserPlus className="w-5 h-5 text-[#6CC349]" />
                    </div>
                    <span className="text-[9px] font-pixel text-[#FFD038]">PROFILE</span>
                  </div>
                  <div className="text-center -translate-y-1">
                    <div className="w-11 h-11 mc-slot-dark mx-auto flex items-center justify-center mb-1 border-[#FFD038]">
                      <Trophy className="w-6 h-6 text-[#FFD038]" />
                    </div>
                    <span className="text-[9px] font-pixel text-[#55FF55]">PODIUM</span>
                  </div>
                  <div className="text-center">
                    <div className="w-10 h-10 mc-slot-dark mx-auto flex items-center justify-center mb-1">
                      <Coins className="w-5 h-5 text-[#4EE2EC]" />
                    </div>
                    <span className="text-[9px] font-pixel text-[#4EE2EC]">WALLET</span>
                  </div>
                </div>
                <div className="absolute bottom-0 inset-x-0 h-2 mc-grass-strip" />
              </div>

              <p className="text-[#2E2B26] font-sans text-xs sm:text-sm font-medium mb-4 leading-relaxed">
                Enter the survival championship as an individual contender. Track live podium standings, join active games, and manage your virtual coin pouch.
              </p>

              {/* Inventory Checklist */}
              <div className="space-y-2 text-xs font-mono font-bold text-[#141210] mb-6 bg-[#B0B0B0]/70 p-3.5 rounded-none border-2 border-[#373737] shadow-inner">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-[#2D681B] shrink-0" />
                  <span>Competitor profile &amp; virtual coin pouch</span>
                </div>
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[#9E6806] shrink-0" />
                  <span>Live individual leaderboard &amp; podium</span>
                </div>
                <div className="flex items-center gap-2">
                  <Gamepad2 className="w-4 h-4 text-[#8F1916] shrink-0" />
                  <span>Browse active realm games &amp; coin fees</span>
                </div>
                <div className="flex items-center gap-2">
                  <Coins className="w-4 h-4 text-[#1B6E75] shrink-0" />
                  <span>Track individual XP &amp; level progression</span>
                </div>
              </div>
            </div>

            <button className="mc-btn-green w-full text-center justify-center text-sm py-3.5 sm:py-4">
              <span>ENTER PARTICIPANT PORTAL</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* PORTAL CHOICE 2: ADMIN PORTAL */}
          <div
            onClick={() => handleSelect('/admin')}
            className="group cursor-pointer mc-panel-obsidian text-white hover:-translate-y-1.5 transition-all duration-200 flex flex-col justify-between relative overflow-hidden"
          >
            {/* Command Block Titlebar Header */}
            <div className="bg-[#342F2A] text-[#FFD038] font-pixel font-bold text-[10px] sm:text-xs px-4 py-2 flex items-center justify-between gap-2 border-b-4 border-[#141210]">
              <span className="flex items-center gap-2 min-w-0 truncate">
                <Lock className="w-3.5 h-3.5 text-[#FFD038] shrink-0" />
                <span className="truncate">COMMAND_TERMINAL.CFG</span>
              </span>
              <span className="bg-[#DF302B] text-white font-pixel text-[8px] sm:text-[9px] font-bold px-2 py-0.5 border-2 border-[#141210] shrink-0">
                OP RESTRICTED
              </span>
            </div>

            <div className="p-5 sm:p-6 flex flex-col justify-between flex-grow">
              <div>
                <div className="flex items-center gap-4 mb-5">
                  <div className="w-14 h-14 sm:w-16 sm:h-16 mc-slot-dark p-2.5 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <MinecraftBlockIcon type="command" className="w-full h-full" />
                  </div>
                  <div>
                    <span className="font-pixel text-[10px] text-[#FFD038] font-bold block">
                      FOR ORGANISERS &amp; OPERATORS
                    </span>
                    <h3 className="font-mc font-bold text-xl sm:text-2xl text-[#FFD038]">
                      ADMIN PORTAL
                    </h3>
                  </div>
                </div>

                {/* Graphic Command Box */}
                <div className="w-full h-24 sm:h-28 bg-[#12100E] border-3 border-[#3A3530] mb-5 p-3 flex items-center justify-around relative overflow-hidden">
                  <div className="flex items-center justify-center gap-4 sm:gap-6 z-10 font-mono text-xs">
                    <div className="text-center">
                      <div className="w-10 h-10 mc-slot-dark mx-auto flex items-center justify-center mb-1">
                        <MinecraftBlockIcon type="torch" className="w-6 h-6" />
                      </div>
                      <span className="text-[9px] font-pixel text-[#4EE2EC]">CONFIG</span>
                    </div>
                    <div className="text-center bg-[#231F1B] px-3 py-1.5 border-2 border-[#FFD038]">
                      <span className="text-[10px] font-pixel text-[#FFD038] block">OPERATOR ACCESS</span>
                      <span className="text-[9px] font-mono text-[#B8B0A0]">PASSKEY VERIFIED</span>
                    </div>
                    <div className="text-center">
                      <div className="w-10 h-10 mc-slot-dark mx-auto flex items-center justify-center mb-1">
                        <ShieldCheck className="w-5 h-5 text-[#6CC349]" />
                      </div>
                      <span className="text-[9px] font-pixel text-[#6CC349]">SECURE</span>
                    </div>
                  </div>
                </div>

                <p className="text-[#D6CFC2] font-sans text-xs sm:text-sm font-medium mb-4 leading-relaxed">
                  Restricted to event organisers and realm moderators. Full operational control over tournament games, participant roster, coin economy, and live scoring ledger.
                </p>

                <div className="space-y-2 text-xs font-mono font-bold text-[#EFE9D8] mb-6 bg-[#141210] p-3.5 border-2 border-[#3A3530]">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#FFD038] shrink-0" />
                    <span>Configure championship games &amp; entry coin costs</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#6CC349] shrink-0" />
                    <span>Manage participant roster &amp; profiles</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Coins className="w-4 h-4 text-[#4EE2EC] shrink-0" />
                    <span>Adjust starting coins &amp; manual treasury grants</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-[#DF302B] shrink-0" />
                    <span>Award/deduct match scores &amp; 1-click rollback</span>
                  </div>
                </div>
              </div>

              <button className="mc-btn-gold w-full text-center justify-center text-sm py-3.5 sm:py-4">
                <span>ACCESS ADMIN PORTAL</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 w-full select-none mt-8">
        <div className="mc-grass-strip h-2.5 w-full" />
        <div className="mc-dirt-strip py-3.5 px-6 text-center text-xs font-pixel text-[#FFF7E2]">
          ARENA X 2.0 REALM • SELECT PORTAL TO BEGIN
        </div>
      </footer>
    </div>
  );
}
