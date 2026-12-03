import React from 'react';
import { Link } from 'react-router-dom';
import MinecraftBlockIcon from '../minecraft/MinecraftBlockIcon';

export default function Footer() {
  return (
    <footer className="relative z-10 w-full mt-12 select-none">
      <div className="mc-grass-strip h-3 w-full" />
      <div className="mc-dirt-strip py-6 px-6 text-xs font-mono text-[#EFE9D8]">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <MinecraftBlockIcon type="grass" className="w-5 h-5" />
            <span className="font-pixel text-[#FFD038] text-xs">ARENA X 2.0 REALM</span>
          </div>
          <div className="flex items-center gap-4 font-pixel text-[10px]">
            <Link to="/" className="hover:text-[#FFD038]">TITLE</Link>
            <Link to="/leaderboard" className="hover:text-[#FFD038]">LEADERBOARD</Link>
            <Link to="/rules" className="hover:text-[#FFD038]">RULES</Link>
            <Link to="/schedule" className="hover:text-[#FFD038]">SCHEDULE</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
