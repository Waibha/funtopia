import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Trophy, Calendar, BookOpen, ShieldCheck, Volume2, VolumeX, Menu, X, Sparkles } from 'lucide-react';
import { isAudioEnabled, setAudioEnabled, initAudioPreferences, playArcadeSound } from '../../utilities/sound';
import MinecraftBlockIcon from '../minecraft/MinecraftBlockIcon';

export default function Navbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [audioOn, setAudioOn] = useState(true);
  const location = useLocation();

  useEffect(() => {
    setAudioOn(initAudioPreferences());
  }, []);

  const toggleAudio = () => {
    const next = !audioOn;
    setAudioOn(next);
    setAudioEnabled(next);
    if (next) playArcadeSound('coin');
  };

  const navLinks = [
    { name: 'Home', path: '/', icon: Sparkles },
    { name: 'Leaderboard', path: '/leaderboard', icon: Trophy },
    { name: 'Schedule', path: '/schedule', icon: Calendar },
    { name: 'Rules', path: '/rules', icon: BookOpen },
    { name: 'Admin', path: '/admin', icon: ShieldCheck },
  ];

  const isActive = (path) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  return (
    <header className="sticky top-0 z-40 w-full mc-texture-deepslate border-b-4 border-[#141210]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <Link to="/" onClick={() => playArcadeSound('blip')} className="flex items-center gap-3 group">
            <div className="w-10 h-10 mc-slot-dark p-1.5 flex items-center justify-center">
              <MinecraftBlockIcon type="grass" className="w-full h-full" />
            </div>
            <span className="font-mc font-bold text-xl text-[#FFD038] mc-title-gold">ARENA X 2.0</span>
          </Link>

          <nav className="hidden md:flex items-center gap-2">
            {navLinks.map((link) => {
              const Icon = link.icon;
              return (
                <Link
                  key={link.path}
                  to={link.path}
                  onClick={() => playArcadeSound('blip')}
                  className={`px-3 py-1.5 text-xs font-pixel flex items-center gap-1.5 border-2 transition-all ${
                    isActive(link.path)
                      ? 'bg-[#FFD038] text-[#141210] border-[#FFF3A8]'
                      : 'bg-[#26221E] text-[#EFE9D8] border-[#141210] hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{link.name}</span>
                </Link>
              );
            })}
            <button onClick={toggleAudio} className="mc-btn-stone py-1.5 px-3 text-xs">
              {audioOn ? <Volume2 className="w-4 h-4 text-[#55FF55]" /> : <VolumeX className="w-4 h-4 text-[#B8B0A0]" />}
            </button>
          </nav>

          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden mc-btn-stone p-2"
            aria-label="Toggle Menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden pb-4 space-y-2 border-t-2 border-[#3A3530] pt-3">
            {navLinks.map((link) => {
              const Icon = link.icon;
              return (
                <Link
                  key={link.path}
                  to={link.path}
                  onClick={() => {
                    playArcadeSound('blip');
                    setMobileMenuOpen(false);
                  }}
                  className="block px-3 py-2 bg-[#26221E] border-2 border-[#141210] text-xs font-pixel text-white flex items-center gap-2"
                >
                  <Icon className="w-4 h-4 text-[#FFD038]" />
                  <span>{link.name}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </header>
  );
}
