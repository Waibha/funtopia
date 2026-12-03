import React from 'react';
import { Link } from 'react-router-dom';
import { Home, Trophy } from 'lucide-react';
import AuthArcadeBackground from '../components/backgrounds/AuthArcadeBackground';
import MinecraftBlockIcon from '../components/minecraft/MinecraftBlockIcon';

export default function NotFoundPage() {
  return (
    <div className="relative min-h-screen bg-transparent text-white flex items-center justify-center px-4 py-16">
      <AuthArcadeBackground />
      <div className="relative z-10 max-w-lg w-full mc-panel-obsidian text-center p-8 sm:p-10">
        <div className="w-16 h-16 mc-slot-dark mx-auto flex items-center justify-center p-3 mb-4">
          <MinecraftBlockIcon type="command" className="w-full h-full" />
        </div>

        <span className="inline-block px-3 py-1 bg-[#DF302B] text-white font-pixel text-[10px] font-bold border-2 border-[#141210] mb-4">
          CHUNK 404 NOT FOUND
        </span>

        <h1 className="text-4xl sm:text-5xl font-mc font-bold text-[#FFD038] mc-title-gold mb-3">
          OUT OF BOUNDS
        </h1>

        <p className="font-mono text-xs text-[#E6DFCE] leading-relaxed mb-8">
          These world coordinates do not exist in the ARENA X 2.0 realm map. Return to spawn or check the live leaderboard.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link to="/" className="mc-btn-green py-3 px-5 text-xs flex items-center gap-2">
            <Home className="w-4 h-4" />
            <span>RETURN TO SPAWN</span>
          </Link>
          <Link to="/leaderboard" className="mc-btn-stone py-3 px-5 text-xs flex items-center gap-2">
            <Trophy className="w-4 h-4 text-[#FFD038]" />
            <span>LEADERBOARD</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
