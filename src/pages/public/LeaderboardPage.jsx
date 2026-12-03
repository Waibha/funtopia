import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Trophy } from 'lucide-react';
import AuthArcadeBackground from '../../components/backgrounds/AuthArcadeBackground';
import PublicLeaderboard from '../PublicLeaderboard';
import { loadStoredData } from '../../services/mockData';
import { dbService } from '../../services/api/dbService';
import { calculateLeaderboard } from '../../utilities/leaderboardEngine';

export default function LeaderboardPage() {
  const [data, setData] = useState(() => loadStoredData());

  useEffect(() => {
    let active = true;
    dbService.loadFromSupabase().then((remote) => {
      if (active && remote) {
        setData((prev) => ({
          ...prev,
          participants: remote.participants,
          games: remote.games,
          transactions: remote.transactions,
          coinTransactions: remote.coinTransactions,
          settings: remote.settings || prev.settings,
        }));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const leaderboard = useMemo(
    () => calculateLeaderboard(data.participants || [], data.transactions || [], null, data.games || []),
    [data.participants, data.transactions, data.games]
  );

  return (
    <div className="relative min-h-screen bg-transparent text-white flex flex-col justify-between font-sans arcade-page-transition">
      <AuthArcadeBackground />

      <div className="relative z-10 flex flex-col flex-grow">
        <header className="mc-texture-deepslate border-b-4 border-[#141210] px-4 sm:px-6 py-4">
          <div className="max-w-7xl mx-auto flex items-center justify-between">
            <Link to="/" className="mc-btn-stone py-2 px-3.5 text-xs flex items-center gap-1.5">
              <ArrowLeft className="w-4 h-4" />
              <span>TITLE SCREEN</span>
            </Link>
            <div className="flex items-center gap-2 font-pixel text-xs text-[#FFD038]">
              <Trophy className="w-4 h-4" />
              <span>PUBLIC STANDINGS</span>
            </div>
            <Link to="/select-portal" className="mc-btn-green py-2 px-3.5 text-xs">
              ENTER PORTAL
            </Link>
          </div>
        </header>

        <main className="max-w-7xl mx-auto px-4 sm:px-6 w-full flex-grow py-6">
          <PublicLeaderboard
            leaderboard={leaderboard}
            activeEvent={data.activeCompetition}
            games={data.games || []}
            transactions={data.transactions || []}
            triggerCelebration={() => {}}
          />
        </main>
      </div>
    </div>
  );
}
