import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ScrollText } from 'lucide-react';
import AuthArcadeBackground from '../../components/backgrounds/AuthArcadeBackground';
import Card from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';

export default function RulesPage() {
  const ruleSections = [
    {
      title: '1. GENERAL REALM CODE OF CONDUCT',
      rules: [
        'Contenders must adhere to fair play guidelines and respect event marshals.',
        'Automated macros, tampering with client requests, or account sharing is prohibited.',
        'All match scores are verified by authorized tournament administrators.',
      ],
    },
    {
      title: '2. COINS & GAME ENTRY ECONOMY',
      rules: [
        'Every newly registered participant receives the configured spawn coin allocation.',
        'Virtual coins are spent when entering active championship games in the Participant Portal.',
        'Coins track game entry budgets separately and do not directly decide leaderboard rank.',
      ],
    },
    {
      title: '3. XP PROGRESSION & LEADERBOARD RANKING',
      rules: [
        'Championship rankings are calculated dynamically from verified tournament XP.',
        'Authorized coordinators award positive XP per event with full immutable transaction audit history.',
        'Levels and milestone titles derive automatically from your authoritative XP total across the podium and leaderboard.',
      ],
    },
  ];

  return (
    <div className="relative min-h-screen bg-transparent text-white flex flex-col justify-between font-sans arcade-page-transition">
      <AuthArcadeBackground />

      <div className="relative z-10">
        <header className="mc-texture-deepslate border-b-4 border-[#141210] px-4 sm:px-6 py-4">
          <div className="max-w-4xl mx-auto flex items-center justify-between">
            <Link to="/" className="mc-btn-stone py-2 px-3.5 text-xs flex items-center gap-1.5">
              <ArrowLeft className="w-4 h-4" />
              <span>TITLE SCREEN</span>
            </Link>
            <div className="flex items-center gap-2 font-pixel text-xs text-[#6CC349]">
              <ScrollText className="w-4 h-4" />
              <span>REALM CODEX</span>
            </div>
          </div>
        </header>

        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
          <div className="text-center space-y-3">
            <Badge variant="gold" size="md">
              OFFICIAL RULEBOOK
            </Badge>
            <h1 className="text-3xl sm:text-5xl font-mc font-bold text-[#FFD038] mc-title-gold">
              CHAMPIONSHIP RULES
            </h1>
            <p className="text-sm sm:text-base text-[#EFE9D8] font-mono max-w-xl mx-auto bg-[#141210]/70 px-4 py-2 border-2 border-[#141210]">
              Realm conduct, coin entry economy, and verified leaderboard scoring criteria for ARENA X 2.0.
            </p>
          </div>

          <div className="space-y-6">
            {ruleSections.map((sec, idx) => (
              <Card key={idx} variant="default" className="p-6">
                <h3 className="font-pixel text-xs sm:text-sm text-[#FFD038] mb-4 tracking-wider flex items-center gap-2">
                  <span className="w-2.5 h-2.5 bg-[#55FF55] border border-[#141210]" />
                  {sec.title}
                </h3>
                <ul className="space-y-3">
                  {sec.rules.map((rule, rIdx) => (
                    <li key={rIdx} className="flex items-start gap-3 text-xs sm:text-sm text-[#E6DFCE] font-sans">
                      <CheckCircle2 className="w-4 h-4 text-[#6CC349] shrink-0 mt-0.5" />
                      <span>{rule}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        </div>
      </div>

      <footer className="relative z-10 w-full mt-8">
        <div className="mc-grass-strip h-3 w-full" />
        <div className="mc-dirt-strip py-3.5 px-6 text-center text-xs font-pixel text-[#FFD038]">
          ARENA X 2.0 REALM • OFFICIAL RULEBOOK
        </div>
      </footer>
    </div>
  );
}
