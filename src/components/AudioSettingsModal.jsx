import React, { useState, useEffect } from 'react';
import { Volume2, VolumeX, Music, Sliders, X } from 'lucide-react';
import { soundFx } from '../utilities/soundFx';

export default function AudioSettingsModal({ isOpen, onClose }) {
  const [sfxEnabled, setSfxEnabled] = useState(soundFx.sfxEnabled);
  const [bgmEnabled, setBgmEnabled] = useState(soundFx.bgmEnabled);
  const [sfxVol, setSfxVol] = useState(soundFx.sfxVolume);
  const [bgmVol, setBgmVol] = useState(soundFx.bgmVolume);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleToggleSfx = () => {
    const next = !sfxEnabled;
    setSfxEnabled(next);
    soundFx.setSfxEnabled(next);
  };

  const handleToggleBgm = () => {
    const next = !bgmEnabled;
    setBgmEnabled(next);
    soundFx.setBgmEnabled(next);
  };

  const handleSfxVolChange = (e) => {
    const val = parseFloat(e.target.value);
    setSfxVol(val);
    soundFx.setSfxVolume(val);
  };

  const handleBgmVolChange = (e) => {
    const val = parseFloat(e.target.value);
    setBgmVol(val);
    soundFx.setBgmVolume(val);
  };

  const testSound = (type) => {
    soundFx.play(type);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Audio and Atmosphere Settings"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141210]/85 backdrop-blur-xs select-none pointer-events-auto"
    >
      <div className="relative w-full max-w-md mc-panel-obsidian text-white p-6 sm:p-7 font-sans">
        <div className="flex items-center justify-between pb-3 border-b-2 border-[#3A3530] mb-5">
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-[#FFD038]" />
            <h3 className="font-mc font-bold text-xl text-[#FFD038] tracking-wide">
              AUDIO &amp; ATMOSPHERE
            </h3>
          </div>
          <button
            onClick={onClose}
            className="mc-btn-stone p-1.5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-6 text-xs font-mono">
          {/* Background Music */}
          <div className="bg-[#141210] p-4 border-2 border-[#3A3530] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Music className="w-4 h-4 text-[#4EE2EC]" />
                <span className="font-bold text-white text-sm">REALM AMBIENT BGM</span>
              </div>
              <button
                onClick={handleToggleBgm}
                className={`px-3 py-1 text-xs font-pixel font-bold border-2 border-[#141210] transition-all ${
                  bgmEnabled
                    ? 'bg-[#3C8527] text-white'
                    : 'bg-[#373737] text-[#B8B0A0]'
                }`}
              >
                {bgmEnabled ? 'MUSIC ON' : 'MUSIC OFF'}
              </button>
            </div>

            <p className="text-[11px] text-[#B8B0A0]">
              Calm ambient synthesizer progression (off by default).
            </p>

            <div>
              <div className="flex items-center justify-between text-[11px] font-bold text-[#EFE9D8] mb-1">
                <span>Music Volume</span>
                <span>{Math.round(bgmVol * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={bgmVol}
                onChange={handleBgmVolChange}
                disabled={!bgmEnabled}
                className="w-full accent-[#55A832] cursor-pointer"
              />
            </div>
          </div>

          {/* Sound Effects */}
          <div className="bg-[#141210] p-4 border-2 border-[#3A3530] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {sfxEnabled ? (
                  <Volume2 className="w-4 h-4 text-[#FFD038]" />
                ) : (
                  <VolumeX className="w-4 h-4 text-[#8B8B8B]" />
                )}
                <span className="font-bold text-white text-sm">REALM SOUND EFFECTS</span>
              </div>
              <button
                onClick={handleToggleSfx}
                className={`px-3 py-1 text-xs font-pixel font-bold border-2 border-[#141210] transition-all ${
                  sfxEnabled
                    ? 'bg-[#FFD038] text-[#141210]'
                    : 'bg-[#373737] text-[#B8B0A0]'
                }`}
              >
                {sfxEnabled ? 'SFX ON' : 'SFX MUTED'}
              </button>
            </div>

            <p className="text-[11px] text-[#B8B0A0]">
              Block click cues, coin gain chime, entry spend clink, and victory fanfare.
            </p>

            <div>
              <div className="flex items-center justify-between text-[11px] font-bold text-[#EFE9D8] mb-1">
                <span>SFX Volume</span>
                <span>{Math.round(sfxVol * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={sfxVol}
                onChange={handleSfxVolChange}
                disabled={!sfxEnabled}
                className="w-full accent-[#FFD038] cursor-pointer"
              />
            </div>

            <div className="pt-2 border-t border-[#3A3530]">
              <span className="text-[10px] text-[#B8B0A0] uppercase font-bold block mb-2">
                TEST INTERACTION SOUNDS:
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => testSound('click')}
                  className="px-2.5 py-1 bg-[#373737] hover:bg-[#555555] text-xs font-bold border border-[#141210]"
                >
                  Click
                </button>
                <button
                  type="button"
                  onClick={() => testSound('coin')}
                  className="px-2.5 py-1 bg-[#FFD038] text-[#141210] text-xs font-bold border border-[#141210]"
                >
                  Coin Earn
                </button>
                <button
                  type="button"
                  onClick={() => testSound('spend')}
                  className="px-2.5 py-1 bg-[#DF302B] text-white text-xs font-bold border border-[#141210]"
                >
                  Coin Spend
                </button>
                <button
                  type="button"
                  onClick={() => testSound('success')}
                  className="px-2.5 py-1 bg-[#3C8527] text-white text-xs font-bold border border-[#141210]"
                >
                  Success
                </button>
                <button
                  type="button"
                  onClick={() => testSound('transition')}
                  className="px-2.5 py-1 bg-[#4EE2EC] text-[#141210] text-xs font-bold border border-[#141210]"
                >
                  Portal
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 pt-3 border-t-2 border-[#3A3530] flex items-center justify-between">
          <span className="text-[10px] text-[#B8B0A0] font-mono">
            Preferences saved automatically
          </span>
          <button onClick={onClose} className="mc-btn-green text-xs py-2 px-4">
            DONE
          </button>
        </div>
      </div>
    </div>
  );
}
