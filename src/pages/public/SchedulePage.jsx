import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Clock, CheckCircle2, Calendar } from 'lucide-react';
import AuthArcadeBackground from '../../components/backgrounds/AuthArcadeBackground';
import Card from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';

export default function SchedulePage() {
  const events = [
    {
      time: '10:00 AM - 11:30 AM',
      title: 'Opening Spawn & Realm Briefing',
      module: 'Main Stage',
      badge: 'cyan',
      status: 'completed',
      desc: 'Participant registration, coin wallet allocation, rules briefing, and check-in.',
    },
    {
      time: '12:00 PM - 02:30 PM',
      title: 'Tournament Heat Qualifiers',
      module: 'Arena Events',
      badge: 'green',
      status: 'active',
      desc: 'Active physical and tournament circuit rounds with real-time score updates on the realm board.',
    },
    {
      time: '03:00 PM - 04:30 PM',
      title: 'Championship Challenge Rounds',
      module: 'Leaderboard Circuit',
      badge: 'gold',
      status: 'upcoming',
      desc: 'High-stakes scoring matches across active championship events.',
    },
    {
      time: '05:00 PM - 06:30 PM',
      title: 'Grand Finals & Crown Ceremony',
      module: 'Championship',
      badge: 'pink',
      status: 'upcoming',
      desc: 'Top-ranked realm contenders claim the Golden Crown on the championship podium.',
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
            <div className="flex items-center gap-2 font-pixel text-xs text-[#FFD038]">
              <Calendar className="w-4 h-4" />
              <span>REALM TIMELINE</span>
            </div>
          </div>
        </header>

        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
          <div className="text-center space-y-3">
            <Badge variant="gold" size="md">
              TOURNAMENT TIMELINE
            </Badge>
            <h1 className="text-3xl sm:text-5xl font-mc font-bold text-[#FFD038] mc-title-gold">
              EVENT SCHEDULE
            </h1>
            <p className="text-sm sm:text-base text-[#EFE9D8] font-mono max-w-xl mx-auto bg-[#141210]/70 px-4 py-2 border-2 border-[#141210]">
              Track tournament heats, leaderboard updates, and championship finals throughout the day.
            </p>
          </div>

          <div className="space-y-4">
            {events.map((evt, idx) => (
              <Card key={idx} variant={evt.status === 'active' ? 'gold' : 'default'}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#FFD038]" />
                    <span className="font-mono text-xs text-[#EFE9D8] font-semibold">{evt.time}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={evt.badge} size="sm">
                      {evt.module}
                    </Badge>
                    {evt.status === 'active' && (
                      <Badge variant="green" size="sm" pulse={true}>
                        LIVE NOW
                      </Badge>
                    )}
                    {evt.status === 'completed' && (
                      <span className="text-[10px] font-mono text-[#6CC349] flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Done
                      </span>
                    )}
                  </div>
                </div>

                <h3 className="font-mc font-bold text-base sm:text-lg text-white mb-2">
                  {evt.title}
                </h3>
                <p className="text-xs text-[#D6CFC2] leading-relaxed font-sans">
                  {evt.desc}
                </p>
              </Card>
            ))}
          </div>
        </div>
      </div>

      <footer className="relative z-10 w-full mt-8">
        <div className="mc-grass-strip h-3 w-full" />
        <div className="mc-dirt-strip py-3.5 px-6 text-center text-xs font-pixel text-[#FFD038]">
          ARENA X 2.0 REALM • EVENT SCHEDULE
        </div>
      </footer>
    </div>
  );
}
