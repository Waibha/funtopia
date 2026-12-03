import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Volume2,
  VolumeX,
  Sliders,
  Trophy,
  ArrowRight,
  ScrollText,
  Sun,
  Moon,
  RotateCcw,
  Compass,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
} from 'lucide-react';
import AudioSettingsModal from '../components/AudioSettingsModal';
import MinecraftBlockIcon from '../components/minecraft/MinecraftBlockIcon';
import ArenaXTitleWordmark from '../components/minecraft/ArenaXTitleWordmark';
import { soundFx } from '../utilities/soundFx';

export default function WelcomeHomepage({
  soundEnabled,
  setSoundEnabled,
  triggerCelebration,
  onWarpChange,
  worldMode = 'day',
  onWorldModeChange,
  onResetCamera,
  moveVectorRef,
}) {
  const navigate = useNavigate();
  const [enteringRealm, setEnteringRealm] = useState(false);
  const [isAudioModalOpen, setIsAudioModalOpen] = useState(false);

  useEffect(() => {
    return () => {
      if (onWarpChange) onWarpChange(false);
      if (moveVectorRef?.current) {
        moveVectorRef.current = { forward: 0, right: 0 };
      }
    };
  }, [onWarpChange, moveVectorRef]);

  const handleStart = () => {
    soundFx.play('coin');
    setEnteringRealm(true);
    if (onWarpChange) onWarpChange(true);
    triggerCelebration();

    setTimeout(() => {
      soundFx.play('fanfare');
      if (onWarpChange) onWarpChange(false);
      navigate('/select-portal');
    }, 640);
  };

  const handleSoundToggle = (e) => {
    e.stopPropagation();
    const newState = soundFx.toggleSound();
    setSoundEnabled(newState);
  };

  const setMoveDir = (forward, right) => {
    if (moveVectorRef?.current) {
      moveVectorRef.current = { forward, right };
    }
  };

  const isNight = worldMode === 'night';

  return (
    <div className="relative min-h-screen text-white flex flex-col justify-between overflow-hidden select-none font-sans pointer-events-none">
      {/* Minimal Edge Vignette only (keeps middle 3D world bright, interactive & clear) */}
      <div
        className="fixed inset-0 pointer-events-none z-10 transition-all duration-700"
        style={{
          background: enteringRealm
            ? 'radial-gradient(circle at center, rgba(255, 224, 130, 0.25) 0%, rgba(12, 14, 24, 0.72) 100%)'
            : isNight
            ? 'linear-gradient(180deg, rgba(6, 10, 28, 0.35) 0%, rgba(6, 10, 28, 0.0) 32%, rgba(6, 10, 28, 0.0) 70%, rgba(6, 10, 28, 0.45) 100%)'
            : 'linear-gradient(180deg, rgba(16, 22, 32, 0.22) 0%, rgba(16, 22, 32, 0.0) 32%, rgba(16, 22, 32, 0.0) 70%, rgba(16, 22, 32, 0.36) 100%)',
        }}
      />

      {/* TOP GAME MENU HUD BAR */}
      <header className="relative z-20 px-3 sm:px-6 py-3 flex items-center justify-between gap-2 max-w-7xl mx-auto w-full">
        <div className="pointer-events-auto flex items-center gap-2 sm:gap-3 mc-panel-obsidian px-2.5 sm:px-3.5 py-1.5 sm:py-2 min-w-0">
          <div className="w-7 h-7 sm:w-8 sm:h-8 mc-slot flex items-center justify-center p-1 shrink-0">
            <MinecraftBlockIcon type="grass" className="w-full h-full" />
          </div>
          <div className="hidden sm:block font-mono text-xs leading-tight truncate">
            <span className="font-pixel text-[#FFD038] font-bold uppercase tracking-wider block truncate">
              ARENA X 2.0
            </span>
            <span className="text-[#EFE9D8] text-[10px] font-bold flex items-center gap-1.5">
              <span className="w-2 h-2 bg-[#55FF55] inline-block border border-[#141210]" />
              {isNight ? 'NIGHT REALM • MOONLIT' : 'DAY REALM • SUNLIT'}
            </span>
          </div>
        </div>

        {/* Center Exploration Hint Pill (Desktop) */}
        <div className="hidden lg:flex pointer-events-auto items-center gap-2 bg-[#141210]/75 border-2 border-[#3A3530] px-3 py-1.5 text-[10px] font-mono text-[#EFE9D8]">
          <Compass className="w-3.5 h-3.5 text-[#4EE2EC]" />
          <span>DRAG TO ROTATE • SCROLL TO ZOOM • WASD / ARROWS TO EXPLORE</span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={() => {
              soundFx.play('click');
              if (onResetCamera) onResetCamera();
            }}
            className="mc-btn-stone py-1.5 px-2.5 sm:py-2 sm:px-3 text-xs flex items-center gap-1"
            title="Reset 3D Camera View"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#4EE2EC]" />
            <span className="hidden md:inline">RESET</span>
          </button>

          <button
            onClick={() => setIsAudioModalOpen(true)}
            className="mc-btn-gold py-1.5 px-2.5 sm:py-2 sm:px-3 text-xs flex items-center gap-1.5"
            title="Audio Settings"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">AUDIO</span>
          </button>

          <button
            onClick={handleSoundToggle}
            className={`py-1.5 px-2.5 sm:py-2 sm:px-3 border-3 border-[#141210] text-[10px] sm:text-xs font-pixel font-bold shadow-pixel-sm transition-all flex items-center gap-1 ${
              soundEnabled ? 'mc-btn-green' : 'mc-btn-stone opacity-85'
            }`}
            title={soundEnabled ? 'Sound On' : 'Audio Muted'}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{soundEnabled ? 'SFX' : 'MUTE'}</span>
          </button>
        </div>
      </header>

      {/* CENTER STAGE (Leaves center 3D world open to mouse/touch exploration!) */}
      <main className="relative z-20 flex flex-col items-center justify-between text-center px-3 sm:px-4 flex-grow py-2 sm:py-3 pointer-events-none">
        {/* Top Title + CHOOSE YOUR WORLD (Day / Night) Selector */}
        <div className="flex flex-col items-center max-w-full mt-1">
          <div className="pointer-events-auto relative inline-block max-w-full px-1">
            <h1 className="select-none leading-none inline-flex items-center justify-center">
              <span className="sr-only">ARENA X 2.0</span>
              <ArenaXTitleWordmark className="h-[2.35rem] sm:h-[3.3rem] md:h-[4.15rem] w-auto max-w-[92vw] overflow-visible" />
            </h1>
            <div className="mt-1 sm:mt-0 sm:absolute sm:-bottom-3.5 sm:-right-3 animate-mc-splash pointer-events-none">
              <span className="font-pixel text-[10px] sm:text-xs font-bold text-[#FFD038] drop-shadow-[2px_2px_0_#141210] whitespace-nowrap">
                Claim Your Crown!
              </span>
            </div>
          </div>

          {/* CHOOSE YOUR WORLD: DAY WORLD vs NIGHT WORLD SELECTOR */}
          <div className="pointer-events-auto mt-4 sm:mt-5 mc-panel-obsidian px-3 py-2 inline-flex flex-col items-center gap-1.5">
            <span className="font-pixel text-[9px] sm:text-[10px] text-[#FFD038] tracking-widest uppercase font-bold">
              CHOOSE YOUR WORLD
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  soundFx.play('switch');
                  if (onWorldModeChange) onWorldModeChange('day');
                }}
                className={`px-3 py-1.5 text-[10px] sm:text-xs font-pixel font-bold flex items-center gap-1.5 transition-all border-2 ${
                  !isNight
                    ? 'mc-btn-gold scale-[1.03]'
                    : 'bg-[#26221E] text-[#D6CFC2] border-[#141210] hover:text-white hover:bg-[#342E28]'
                }`}
                aria-pressed={!isNight}
              >
                <Sun className={`w-3.5 h-3.5 ${!isNight ? 'text-[#141210]' : 'text-[#FFD038]'}`} />
                <span>DAY WORLD</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundFx.play('switch');
                  if (onWorldModeChange) onWorldModeChange('night');
                }}
                className={`px-3 py-1.5 text-[10px] sm:text-xs font-pixel font-bold flex items-center gap-1.5 transition-all border-2 ${
                  isNight
                    ? 'bg-[#283B8A] text-[#FFD038] border-[#6F8EFF] shadow-[inset_2px_2px_0_#5270DB,0_3px_0_#0D0B09] scale-[1.03]'
                    : 'bg-[#26221E] text-[#D6CFC2] border-[#141210] hover:text-white hover:bg-[#342E28]'
                }`}
                aria-pressed={isNight}
              >
                <Moon className={`w-3.5 h-3.5 ${isNight ? 'text-[#FFD038]' : 'text-[#89A8FF]'}`} />
                <span>NIGHT WORLD</span>
              </button>
            </div>
          </div>
        </div>

        {/* Lower Menu Dock + Mobile Touch Movement Pad */}
        <div className="w-full max-w-5xl mx-auto flex flex-col md:flex-row items-center md:items-end justify-center md:justify-between gap-3 mt-auto mb-1 sm:mb-2">
          {/* Touch D-Pad for Mobile/Tablet World Movement */}
          <div className="pointer-events-auto md:hidden flex items-center gap-1.5 bg-[#141210]/75 border-2 border-[#3A3530] p-1.5">
            <button
              type="button"
              onPointerDown={() => setMoveDir(0, -1)}
              onPointerUp={() => setMoveDir(0, 0)}
              onPointerLeave={() => setMoveDir(0, 0)}
              className="mc-btn-stone p-2"
              aria-label="Move Left"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onPointerDown={() => setMoveDir(1, 0)}
                onPointerUp={() => setMoveDir(0, 0)}
                onPointerLeave={() => setMoveDir(0, 0)}
                className="mc-btn-stone p-2"
                aria-label="Move Forward"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onPointerDown={() => setMoveDir(-1, 0)}
                onPointerUp={() => setMoveDir(0, 0)}
                onPointerLeave={() => setMoveDir(0, 0)}
                className="mc-btn-stone p-2"
                aria-label="Move Backward"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onPointerDown={() => setMoveDir(0, 1)}
              onPointerUp={() => setMoveDir(0, 0)}
              onPointerLeave={() => setMoveDir(0, 0)}
              className="mc-btn-stone p-2"
              aria-label="Move Right"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Primary Play Menu Centered */}
          <div className="pointer-events-auto w-full max-w-sm mx-auto space-y-2">
            <button
              onClick={handleStart}
              disabled={enteringRealm}
              className={`mc-btn-green w-full py-3.5 sm:py-4 px-5 text-sm sm:text-lg flex items-center justify-center gap-2.5 ${
                enteringRealm ? 'brightness-125 scale-[0.98]' : ''
              }`}
            >
              <MinecraftBlockIcon type="emerald" className="w-5 h-5 shrink-0" />
              <span>{enteringRealm ? 'ENTERING WORLD...' : 'PLAY CHAMPIONSHIP'}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => {
                  soundFx.play('click');
                  navigate('/leaderboard');
                }}
                className="mc-btn-stone py-2.5 px-3 text-[11px] sm:text-xs flex items-center justify-center gap-1.5"
              >
                <Trophy className="w-3.5 h-3.5 text-[#FFD038] shrink-0" />
                <span>LEADERBOARD</span>
              </button>

              <button
                onClick={() => {
                  soundFx.play('click');
                  navigate('/rules');
                }}
                className="mc-btn-stone py-2.5 px-3 text-[11px] sm:text-xs flex items-center justify-center gap-1.5"
              >
                <ScrollText className="w-3.5 h-3.5 text-[#6CC349] shrink-0" />
                <span>REALM RULES</span>
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* BOTTOM REALM FOOTER STRIP */}
      <footer className="relative z-20 w-full select-none pointer-events-auto">
        <div className="mc-grass-strip h-2 w-full" />
        <div className="mc-dirt-strip py-2 px-4 sm:px-6 text-xs font-mono text-[#EFE9D8]">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-1 text-center">
            <span className="font-pixel text-[10px] text-[#FFD038]">
              ARENA X 2.0 • BLOCK EDITION
            </span>
            <span className="text-[10px] text-[#E6DFCE]">
              {isNight ? 'MOONLIT VILLAGE • FIREFLIES • LANTERNS' : 'SUNLIT VILLAGE • WATERFALL • EXPLORABLE 3D'}
            </span>
          </div>
        </div>
      </footer>

      <AudioSettingsModal isOpen={isAudioModalOpen} onClose={() => setIsAudioModalOpen(false)} />
    </div>
  );
}
