import React, { useEffect, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Trophy, TrendingUp, Sparkles, X, Zap } from 'lucide-react';
import MinecraftEmblem from './MinecraftEmblem';
import MinecraftXpBar from './MinecraftXpBar';
import { calculateXpTransition } from '../../utilities/xpEngine';
import { soundFx } from '../../utilities/soundFx';

/**
 * ARENA X 2.0 — Synchronized High Striker XP Reward Modal
 * Animation sequence:
 * 1. windup  (0ms)   -> Steve raises the mallet high overhead
 * 2. swing   (520ms) -> Mallet arcs downward toward the redstone strike pad
 * 3. impact  (760ms) -> Physical contact on pad + sparks + shake + hammerHit SFX
 * 4. rise    (820ms) -> Meter shoots upward up the textured stone/wood/redstone tower
 * 5. bell    (1340ms)-> Puck rings the golden Crown Bell + XP orb / Level-Up + confetti
 * 6. summary (1620ms)-> Final rank & XP total locked in
 *
 * Strictly displays ONE authoritative progression metric (XP) from an already-committed award.
 */
export default function HighStrikerModal({
  isOpen,
  awardEvent,
  onAcknowledge,
  triggerCelebration,
}) {
  const [phase, setPhase] = useState('windup');
  const [meterPct, setMeterPct] = useState(0);
  const [displayXpTotal, setDisplayXpTotal] = useState(0);

  const xpInfo = useMemo(() => {
    if (!awardEvent) return calculateXpTransition(0, 0);
    return calculateXpTransition(awardEvent.oldScore || 0, awardEvent.newScore || 0);
  }, [awardEvent]);

  useEffect(() => {
    if (!isOpen || !awardEvent) return;

    setPhase('windup');
    setMeterPct(0);
    setDisplayXpTotal(Number(awardEvent.oldScore || 0));

    const tSwing = setTimeout(() => {
      setPhase('swing');
    }, 520);

    const tImpact = setTimeout(() => {
      setPhase('impact');
      soundFx.play('hammerHit');
    }, 760);

    const tRise = setTimeout(() => {
      setPhase('rise');
      setMeterPct(100);
    }, 830);

    const tBell = setTimeout(() => {
      setPhase('bell');
      soundFx.play('highStrikerBell');
      soundFx.play('xpOrb');
      if (xpInfo.leveledUp) {
        setTimeout(() => soundFx.play('levelUp'), 180);
      }
      if (triggerCelebration) triggerCelebration();
    }, 1340);

    const tSummary = setTimeout(() => {
      setPhase('summary');
    }, 1620);

    const oldVal = Number(awardEvent.oldScore || 0);
    const newVal = Number(awardEvent.newScore || 0);
    let rafId = 0;
    const countStart = performance.now() + 860;
    const duration = 880;

    const tickXp = (now) => {
      if (now < countStart) {
        rafId = requestAnimationFrame(tickXp);
        return;
      }
      const p = Math.min(1, (now - countStart) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplayXpTotal(Math.round(oldVal + (newVal - oldVal) * eased));
      if (p < 1) {
        rafId = requestAnimationFrame(tickXp);
      }
    };
    rafId = requestAnimationFrame(tickXp);

    return () => {
      clearTimeout(tSwing);
      clearTimeout(tImpact);
      clearTimeout(tRise);
      clearTimeout(tBell);
      clearTimeout(tSummary);
      cancelAnimationFrame(rafId);
    };
  }, [isOpen, awardEvent, xpInfo.leveledUp]);

  if (!isOpen || !awardEvent) return null;

  const {
    participantName,
    participantAvatar,
    gameName,
    pointsEarned,
    oldScore,
    newScore,
    oldRank,
    newRank,
  } = awardEvent;

  const climbed = typeof oldRank === 'number' && typeof newRank === 'number' && newRank < oldRank;
  const isFirst = newRank === 1;

  let rankHeadline = 'XP AWARD LOCKED IN!';
  let rankSubtext = `Ranked #${newRank || '-'} in ARENA X 2.0. Keep competing to level up and climb!`;

  if (climbed) {
    rankHeadline = 'YOU CLIMBED THE LEADERBOARD!';
    rankSubtext = `Ranked #${newRank} overall! Keep earning XP to capture the #1 Champion Crown.`;
  } else if (isFirst) {
    rankHeadline = 'DEFENDING THE #1 CROWN!';
    rankSubtext = `You hold #1 at the top of ARENA X 2.0! Extend your XP lead on the next challenge.`;
  }

  const isHammerRaised = phase === 'windup';
  const isHammerHit = phase !== 'windup';
  const isImpact = phase === 'impact';
  const isBellLit = phase === 'bell' || phase === 'summary';
  const puckY = 170 - (meterPct / 100) * 124; // Travels cleanly from 170 (base) up to 46 (bell underside!)

  const modalContent = (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#12100E]/82 backdrop-blur-sm select-none">
      <div
        className={`relative w-full max-w-3xl max-h-[92vh] overflow-y-auto mc-panel-obsidian transition-transform duration-100 ${
          isImpact ? 'translate-y-2 -translate-x-1 scale-[1.015]' : ''
        }`}
      >
        {/* Top Oak Timber & Redstone Titlebar */}
        <div className="mc-panel-wood border-b-4 border-[#141210] px-5 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-[#FFD038]" />
            <span className="font-pixel text-xs sm:text-sm text-[#FFD038] font-bold tracking-wider">
              ARENA X 2.0 • HIGH STRIKER XP AWARD
            </span>
          </div>
          <button
            onClick={onAcknowledge}
            className="mc-btn-stone p-1.5"
            aria-label="Close reward popup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Synchronized Single-Stage High Striker Physics Machine + XP Summary */}
        <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
          {/* LEFT: COORDINATED STEVE HAMMER SWING + REDSTONE STRIKE PAD + TOWER */}
          <div className="md:col-span-5 flex flex-col items-center justify-center bg-[#100E0C] border-3 border-[#3A3530] p-2.5 relative overflow-hidden min-h-[268px] shadow-inner">
            <div
              className="absolute inset-0 pointer-events-none transition-opacity duration-250"
              style={{
                background: isBellLit
                  ? 'radial-gradient(circle at 68% 18%, rgba(255, 208, 56, 0.42) 0%, rgba(85, 255, 85, 0.16) 42%, transparent 72%)'
                  : isImpact || phase === 'rise'
                  ? 'radial-gradient(circle at 52% 82%, rgba(255, 119, 40, 0.45) 0%, rgba(223, 48, 43, 0.18) 45%, transparent 72%)'
                  : 'none',
              }}
            />

            {/* Bell Ring Banner */}
            {isBellLit && (
              <div className="absolute top-2.5 left-1/2 -translate-x-1/2 pointer-events-none z-20 flex items-center gap-1 animate-bounce">
                <Sparkles className="w-5 h-5 text-[#FFD038]" />
                <span className="font-pixel text-[11px] bg-[#FFD038] text-[#141210] px-2.5 py-0.5 border-2 border-[#141210] font-bold shadow-pixel-sm whitespace-nowrap">
                  DING!! +{pointsEarned} XP
                </span>
                <Sparkles className="w-5 h-5 text-[#55FF55]" />
              </div>
            )}

            <svg viewBox="0 0 240 218" className="w-full max-w-[260px] h-auto relative z-10 overflow-visible" shapeRendering="crispEdges">
              {/* Ground Turf & Stone Foundation */}
              <rect x="10" y="192" width="220" height="8" fill="#3C8527" />
              <rect x="10" y="200" width="220" height="12" fill="#5D3E1C" />

              {/* High Striker Oak Base Platform (right half) */}
              <rect x="108" y="182" width="112" height="12" fill="#946D3B" stroke="#141210" strokeWidth="2" />

              {/* Tower Stone Pillars + Redstone Channel Backing */}
              <rect x="164" y="42" width="38" height="140" fill="#25211D" stroke="#141210" strokeWidth="2" />
              <rect x="158" y="42" width="7" height="140" fill="#7D7D7D" stroke="#141210" strokeWidth="2" />
              <rect x="201" y="42" width="7" height="140" fill="#636363" stroke="#141210" strokeWidth="2" />

              {/* Redstone Wire linking Strike Pad to Tower Bottom */}
              <rect
                x="148"
                y="180"
                width="18"
                height="4"
                fill={isHammerHit ? '#FF3B30' : '#6E1412'}
              />

              {/* Redstone Ladder Rung Lamps */}
              {[156, 132, 108, 84, 60].map((ry) => {
                const rungThreshold = ((170 - ry) / 124) * 100;
                const lit = meterPct >= rungThreshold;
                return (
                  <rect
                    key={ry}
                    x="169"
                    y={ry}
                    width="28"
                    height="8"
                    fill={lit ? '#FFD038' : '#4D1C1A'}
                    stroke="#141210"
                    strokeWidth="1.5"
                  />
                );
              })}

              {/* Rising Strength Gauge Glow */}
              <rect
                x="176"
                y={puckY + 6}
                width="14"
                height={Math.max(0, 178 - (puckY + 6))}
                fill={isBellLit ? '#55FF55' : '#FF7728'}
                style={{ transition: 'all 0.52s cubic-bezier(0.2, 0.85, 0.3, 1)' }}
              />

              {/* Sliding Iron Striker Puck */}
              <g style={{ transform: `translateY(${puckY - 170}px)`, transition: 'transform 0.52s cubic-bezier(0.2, 0.85, 0.3, 1)' }}>
                <rect x="168" y="166" width="30" height="10" fill="#E6E6E6" stroke="#141210" strokeWidth="2" />
                <rect x="172" y="168" width="22" height="3" fill="#FFFFFF" />
              </g>

              {/* Top Golden Brass Bell Dome */}
              <g
                style={{
                  transformOrigin: '183px 32px',
                  transform: isBellLit ? 'scale(1.14) rotate(-5deg)' : 'scale(1)',
                  transition: 'transform 0.16s ease-out',
                }}
              >
                <rect x="163" y="36" width="40" height="6" fill="#946D3B" stroke="#141210" strokeWidth="2" />
                <rect x="169" y="14" width="28" height="22" fill={isBellLit ? '#FFE359' : '#D49A1A'} stroke="#141210" strokeWidth="2" />
                <rect x="175" y="18" width="10" height="12" fill="#FFF8BE" />
                {isBellLit && (
                  <>
                    <line x1="154" y1="18" x2="162" y2="22" stroke="#FFD038" strokeWidth="3" />
                    <line x1="212" y1="18" x2="204" y2="22" stroke="#FFD038" strokeWidth="3" />
                  </>
                )}
              </g>

              {/* REDSTONE ANVIL STRIKE PAD (compresses squarely upon hammer impact!) */}
              <g
                style={{
                  transform: isHammerHit ? 'translateY(4px)' : 'translateY(0px)',
                  transition: 'transform 0.1s ease-out',
                }}
              >
                <rect
                  x="114"
                  y="170"
                  width="36"
                  height="10"
                  fill={isImpact || phase === 'rise' || isBellLit ? '#FFD038' : '#DF302B'}
                  stroke="#141210"
                  strokeWidth="2"
                />
                <rect x="120" y="172" width="24" height="3" fill="#FFF3A8" opacity={isHammerHit ? 0.9 : 0.3} />
              </g>

              {/* Impact Sparks Burst right at Mallet Contact Point (132, 174) */}
              {(isImpact || phase === 'rise') && (
                <g>
                  <polygon points="118,166 110,152 124,160" fill="#FFD038" />
                  <polygon points="146,166 156,150 140,158" fill="#55FF55" />
                  <polygon points="132,162 132,146 138,160" fill="#FF7728" />
                  <rect x="106" y="168" width="5" height="5" fill="#4EE2EC" />
                  <rect x="150" y="166" width="5" height="5" fill="#FFD038" />
                </g>
              )}

              {/* HERO STEVE WITH HEAVY ENCHANTED MALLET (Aligned to hit (132, 174) squarely!) */}
              <g
                style={{
                  transformOrigin: '48px 186px',
                  transform: isHammerRaised ? 'rotate(-7deg)' : 'rotate(3deg)',
                  transition: 'transform 0.22s ease-out',
                }}
              >
                {/* Steve Legs & Boots */}
                <rect x="36" y="144" width="11" height="40" fill="#3B4899" stroke="#141210" strokeWidth="1.5" />
                <rect x="50" y="144" width="11" height="40" fill="#3B4899" stroke="#141210" strokeWidth="1.5" />
                <rect x="36" y="176" width="11" height="8" fill="#4A4643" stroke="#141210" strokeWidth="1.5" />
                <rect x="50" y="176" width="11" height="8" fill="#4A4643" stroke="#141210" strokeWidth="1.5" />

                {/* Back Arm */}
                <rect x="26" y="102" width="10" height="38" fill="#BA8865" stroke="#141210" strokeWidth="1.5" />
                <rect x="26" y="102" width="10" height="12" fill="#0F7785" stroke="#141210" strokeWidth="1.5" />

                {/* Torso */}
                <rect x="36" y="100" width="25" height="44" fill="#18A7BA" stroke="#141210" strokeWidth="1.5" />

                {/* Head */}
                <rect x="36" y="72" width="26" height="26" fill="#E3B08C" stroke="#141210" strokeWidth="1.5" />
                <rect x="36" y="72" width="26" height="8" fill="#3C2617" />
                <rect x="44" y="84" width="4" height="3" fill="#4B5BD7" />
                <rect x="54" y="84" width="4" height="3" fill="#4B5BD7" />
                <rect x="47" y="91" width="8" height="4" fill="#5D3620" />

                {/* Swinging Arm + Long Mallet:
                    At rotate(-122deg) mallet is raised high above Steve's head;
                    At rotate(0deg) mallet head rests flush at x=122..142, y=156..176 right on the strike pad! */}
                <g
                  style={{
                    transformOrigin: '58px 110px',
                    transform: isHammerRaised ? 'rotate(-122deg)' : 'rotate(0deg)',
                    transition: isHammerRaised
                      ? 'transform 0.35s ease-out'
                      : 'transform 0.22s cubic-bezier(0.6, 0.04, 0.98, 0.335)',
                  }}
                >
                  {/* Shoulder & Forearm reaching down-right toward pad */}
                  <polygon points="54,104 66,104 82,144 70,148" fill="#E3B08C" stroke="#141210" strokeWidth="1.5" />
                  <polygon points="54,104 66,104 72,118 60,120" fill="#18A7BA" />
                  {/* Oak Handle angled straight into strike pad center */}
                  <polygon points="73,140 79,135 129,165 124,171" fill="#946D3B" stroke="#141210" strokeWidth="1.5" />
                  {/* Heavy Iron & Diamond-Edged Mallet Head landing flat on Strike Pad top (y=174) */}
                  <rect x="119" y="152" width="24" height="22" fill="#9B9B9B" stroke="#141210" strokeWidth="2" />
                  <rect x="119" y="152" width="7" height="22" fill="#D4D4D4" />
                  <rect x="137" y="152" width="6" height="22" fill="#4EE2EC" />
                </g>
              </g>
            </svg>
          </div>

          {/* RIGHT: SINGLE AUTHORITATIVE XP & LEVEL REWARD SUMMARY */}
          <div className="md:col-span-7 space-y-3.5 text-center md:text-left">
            <div className="flex items-center justify-center md:justify-start gap-3">
              <div className="w-12 h-12 mc-slot flex items-center justify-center p-1.5 shrink-0">
                <MinecraftEmblem value={participantAvatar} className="w-full h-full text-2xl" />
              </div>
              <div>
                <span className="font-pixel text-[10px] text-[#6CC349] font-bold block">
                  {gameName || 'ARENA X 2.0 EVENT'}
                </span>
                <h2 className="font-mc font-bold text-xl text-white">
                  {participantName || 'Contender'}
                </h2>
              </div>
            </div>

            {/* +XP Earned & Authoritative Total XP */}
            <div className="bg-[#141210] border-3 border-[#FFD038] p-4 text-center">
              <div className="font-mc font-bold text-3xl sm:text-4xl text-[#80FF20] drop-shadow-[2px_2px_0_#141210] flex items-center justify-center gap-2">
                <Zap className="w-7 h-7 text-[#FFD038]" />
                <span>+{pointsEarned} XP AWARDED!</span>
              </div>
              <div className="mt-2 font-mono text-xs sm:text-sm text-[#EFE9D8] font-bold">
                Authoritative XP:{' '}
                <span className="text-[#B8B0A0]">{Number(oldScore || 0).toLocaleString()} XP</span>
                <span className="mx-2 text-[#6CC349]">→</span>
                <span className="text-[#55FF55] text-lg">{displayXpTotal.toLocaleString()} XP</span>
              </div>
            </div>

            {/* Minecraft Level & Progress Bar */}
            <div className="bg-[#181512] border-2 border-[#3A3530] p-3 text-left space-y-2">
              {xpInfo.leveledUp && (
                <div className="bg-[#3C8527] border-2 border-[#55FF55] px-2.5 py-1 flex items-center justify-between text-white">
                  <span className="font-pixel text-[10px] font-bold text-[#FFD038]">
                    ★ LEVEL UP! LV {xpInfo.oldLevel} → LV {xpInfo.newLevel}
                  </span>
                  <span className="font-mono text-[10px] font-bold">{xpInfo.after.title}</span>
                </div>
              )}
              <MinecraftXpBar totalPoints={Number(newScore || 0)} compact />
            </div>

            {/* Leaderboard Position Callout */}
            <div
              className={`p-3.5 border-3 border-[#141210] ${
                climbed ? 'bg-[#3C8527] text-white' : 'mc-panel-inventory text-[#141210]'
              }`}
            >
              <div className="flex items-center justify-center md:justify-between gap-2 flex-wrap mb-1">
                <span className="font-pixel text-[11px] font-bold flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4" />
                  {rankHeadline}
                </span>
                {typeof oldRank === 'number' && typeof newRank === 'number' && (
                  <span
                    className={`font-mono text-xs font-bold px-2.5 py-0.5 border border-[#141210] ${
                      climbed ? 'bg-[#FFD038] text-[#141210]' : 'bg-[#E8E8E8] text-[#141210]'
                    }`}
                  >
                    Rank #{oldRank} → #{newRank}
                  </span>
                )}
              </div>
              <p className={`text-xs font-mono leading-relaxed ${climbed ? 'text-[#EFE9D8]' : 'text-[#373737]'}`}>
                {rankSubtext}
              </p>
            </div>

            <button
              onClick={onAcknowledge}
              className="mc-btn-green w-full py-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4 text-[#FFD038]" />
              <span>COLLECT &amp; CONTINUE</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
