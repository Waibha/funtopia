import React, { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  UserPlus,
  LogIn,
  ShieldCheck,
  KeyRound,
  User,
  Ticket,
  Eye,
  EyeOff,
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  Gamepad2,
  Sparkles,
} from 'lucide-react';
import { soundFx } from '../../utilities/soundFx';
import {
  loginParticipantByName,
  createSignedParticipantSession,
} from '../../services/api/authService';
import { generateIdempotencyKey } from '../../services/api/concurrencyEngine';
import { WELCOME_BONUS_COINS } from '../../services/api/registrationCodeService';
import AuthArcadeBackground from '../backgrounds/AuthArcadeBackground';
import MinecraftBlockIcon from '../minecraft/MinecraftBlockIcon';
import MinecraftEmblem, {
  getEmblemMeta,
  selectRandomAvailableEmblem,
} from '../minecraft/MinecraftEmblem';

export default function ParticipantAuthScreen({
  onAuthSuccess,
  onRegisterWithCode,
  startingCoins = WELCOME_BONUS_COINS,
  registeredParticipants = [],
  triggerCelebration,
}) {
  const navigate = useNavigate();
  const [authMode, setAuthMode] = useState('register'); // 'register' | 'login'

  // Register form state (First Name, Last Name, Password, Admin Registration Code)
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [registrationCode, setRegistrationCode] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [registerConfirmPassword, setRegisterConfirmPassword] = useState('');
  const [showRegisterPin, setShowRegisterPin] = useState(false);

  // Guard against double-clicks / duplicate concurrent submissions
  const inFlightRef = useRef(false);
  const attemptKeyRef = useRef(generateIdempotencyKey('reg'));

  // Issued participant confirmation after registration
  const [issuedPass, setIssuedPass] = useState(null);

  // Login form state (Full Name + Password ONLY — no registration code or extra PIN/ID required)
  const [loginName, setLoginName] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Status feedback
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleTabSwitch = (mode) => {
    soundFx.play('switch');
    setAuthMode(mode);
    setErrorMsg('');
    setSuccessMsg('');
  };

  // 1. Handle Registration with First Name, Last Name, Password & Admin Registration Code
  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting || inFlightRef.current) return;
    setErrorMsg('');
    setSuccessMsg('');

    if (!firstName.trim() || !lastName.trim()) {
      soundFx.play('scoreDown');
      setErrorMsg('Both First Name and Last Name are required.');
      return;
    }

    if (!registrationCode.trim()) {
      soundFx.play('scoreDown');
      setErrorMsg('An admin-issued registration code is required to register.');
      return;
    }

    if (registerPassword.length < 4) {
      soundFx.play('scoreDown');
      setErrorMsg('Password must be at least 4 characters long.');
      return;
    }

    if (registerPassword !== registerConfirmPassword) {
      soundFx.play('scoreDown');
      setErrorMsg('Passwords do not match! Please verify your password.');
      return;
    }

    if (typeof onRegisterWithCode !== 'function') {
      setErrorMsg('Registration service unavailable. Please reload the page.');
      return;
    }

    inFlightRef.current = true;
    setIsSubmitting(true);
    soundFx.play('click');

    try {
      const assignedEmblem = selectRandomAvailableEmblem(registeredParticipants);
      const res = await onRegisterWithCode({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        password: registerPassword,
        registrationCode: registrationCode.trim(),
        avatar: assignedEmblem,
        idempotencyKey: attemptKeyRef.current,
      });

      if (!res?.success || !res?.participant) {
        soundFx.play('scoreDown');
        attemptKeyRef.current = generateIdempotencyKey('reg');
        setErrorMsg(res?.error || 'Registration failed.');
        return;
      }

      const session = await createSignedParticipantSession(res.participant, {
        token: res.token,
        expiresAt: res.expiresAt,
      });
      soundFx.play('fanfare');
      if (triggerCelebration) triggerCelebration();

      setSuccessMsg(
        `Welcome to ARENA X 2.0, ${res.participant.name}! ${WELCOME_BONUS_COINS} Welcome Coins credited.`
      );
      setIssuedPass({
        participant: res.participant,
        session,
      });
    } catch (err) {
      soundFx.play('scoreDown');
      attemptKeyRef.current = generateIdempotencyKey('reg');
      setErrorMsg(err.message || 'An error occurred during registration.');
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  // 2. Handle Login with Full Name and Password ONLY
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmitting(true);
    soundFx.play('click');

    try {
      const res = await loginParticipantByName({
        name: loginName,
        password: loginPassword,
        participants: registeredParticipants,
      });

      if (!res.success) {
        soundFx.play('scoreDown');
        setIsSubmitting(false);
        setErrorMsg(res.error || 'Sign in failed. Please check your credentials.');
        return;
      }

      soundFx.play('fanfare');
      setSuccessMsg(`Welcome back, ${res.participant.name}!`);

      setTimeout(() => {
        if (onAuthSuccess) {
          onAuthSuccess(res.participant, res.session, false);
        }
      }, 600);
    } catch (err) {
      soundFx.play('scoreDown');
      setIsSubmitting(false);
      setErrorMsg(err.message || 'An error occurred during sign in.');
    }
  };

  return (
    <div className="relative min-h-screen text-white flex flex-col justify-between selection:bg-[#55FF55] selection:text-[#141210] font-sans overflow-x-hidden">
      <AuthArcadeBackground />

      {/* Top Header Bar */}
      <header className="relative z-10 p-4 sm:p-6 flex items-center justify-between max-w-6xl mx-auto w-full select-none">
        <button
          onClick={() => {
            soundFx.play('click');
            navigate('/select-portal');
          }}
          className="mc-btn-stone p-2.5 flex items-center gap-2 text-xs font-pixel font-bold"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="hidden sm:inline">RETURN TO PORTALS</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="font-mc font-bold text-2xl tracking-wider text-[#FFD038] mc-title-gold">
            ARENA X 2.0
          </span>
          <span className="px-2.5 py-0.5 bg-[#3C8527] text-white font-pixel text-[9px] font-bold uppercase border-2 border-[#141210]">
            SPAWN GATE
          </span>
        </div>
      </header>

      {/* Main Crafting / Inventory Auth Frame */}
      <main className="relative z-10 flex-grow flex items-center justify-center p-3 sm:p-6 py-4 sm:py-6">
        <div className="w-full max-w-xl">
          <div className="mc-panel-obsidian p-3 sm:p-4">
            {/* Title Plaque */}
            <div className="mc-panel-wood p-4 mb-3 text-center">
              <div className="flex items-center justify-between mb-2 text-[9px] font-pixel font-bold select-none">
                <span className="flex items-center gap-1.5 text-[#55FF55] bg-[#141210] px-2.5 py-0.5 border border-[#3C8527]">
                  <span className="w-1.5 h-1.5 bg-[#55FF55] animate-ping" />
                  SERVER ONLINE
                </span>
                <span className="text-[#FFD038] bg-[#141210] px-2 py-0.5 border border-[#C98A10] font-mono">
                  SURVIVAL ENTRY
                </span>
              </div>

              <div className="flex items-center justify-center gap-3">
                <div className="w-11 h-11 mc-slot p-1.5 flex items-center justify-center shrink-0">
                  <MinecraftBlockIcon type="grass" className="w-full h-full" />
                </div>
                <div className="text-left">
                  <h1 className="font-mc font-bold text-2xl sm:text-3xl text-[#FFD038] mc-title-gold leading-tight">
                    PARTICIPANT PORTAL
                  </h1>
                  <p className="text-[10px] font-mono text-[#FFF7E2] font-bold uppercase tracking-wider">
                    Player Identity, Emblem &amp; Realm Pass Access
                  </p>
                </div>
              </div>
            </div>

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 p-1.5 bg-[#12100E] border-3 border-[#3A3530] gap-2 mb-3 select-none">
              <button
                type="button"
                onClick={() => handleTabSwitch('register')}
                className={`flex items-center justify-center gap-2 py-2.5 sm:py-3 font-pixel text-xs font-bold tracking-wider transition-all border-2 ${
                  authMode === 'register'
                    ? 'bg-[#3C8527] text-white border-[#8DF065] shadow-pixel-sm'
                    : 'bg-[#26221E] text-[#D6CFC2] border-[#141210] hover:text-white'
                }`}
              >
                <UserPlus className="w-4 h-4 text-[#FFD038]" />
                <span>SIGN UP</span>
              </button>

              <button
                type="button"
                onClick={() => handleTabSwitch('login')}
                className={`flex items-center justify-center gap-2 py-2.5 sm:py-3 font-pixel text-xs font-bold tracking-wider transition-all border-2 ${
                  authMode === 'login'
                    ? 'bg-[#FFD038] text-[#141210] border-[#FFF3A8] shadow-pixel-sm'
                    : 'bg-[#26221E] text-[#D6CFC2] border-[#141210] hover:text-white'
                }`}
              >
                <LogIn className="w-4 h-4" />
                <span>SIGN IN</span>
              </button>
            </div>

            {/* Inner Inventory Form Container */}
            <div className="mc-panel-inventory overflow-hidden">
              {errorMsg && (
                <div className="mx-4 sm:mx-6 mt-4 p-3 bg-[#FADBD8] border-2 border-[#8F1916] text-[#8F1916] text-xs font-mono font-bold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div className="mx-4 sm:mx-6 mt-4 p-3 bg-[#E2F3D9] border-2 border-[#2D681B] text-[#1E4D12] text-xs font-mono font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {/* 0. REGISTRATION ISSUED PASS CARD (Displays Permanent Participant ID after signup) */}
              {authMode === 'register' && issuedPass && (
                <div className="p-4 sm:p-6 space-y-4 text-xs font-mono">
                  <div className="p-4 bg-[#E2F3D9] border-3 border-[#2D681B] space-y-3">
                    <div className="flex items-center gap-2 text-[#1E4D12] font-pixel font-bold text-xs">
                      <CheckCircle2 className="w-5 h-5 shrink-0" />
                      <span>PLAYER ACCOUNT CREATED!</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 mc-slot p-1 flex items-center justify-center shrink-0">
                        <MinecraftEmblem value={issuedPass.participant.avatar} className="w-full h-full" />
                      </div>
                      <div className="text-[#141210] font-bold">
                        <span className="font-mc text-sm block">{issuedPass.participant.name}</span>
                        <span className="text-[10px] text-[#1E4D12]">
                          Assigned Emblem:{' '}
                          <strong>{getEmblemMeta(issuedPass.participant.avatar)?.label || issuedPass.participant.avatar}</strong>
                        </span>
                      </div>
                    </div>

                    <p className="text-[11px] text-[#1E4D12] font-bold">
                      +{WELCOME_BONUS_COINS} Welcome Coins added to your pouch! Next time, simply Sign In using your Full Name (<strong>{issuedPass.participant.name}</strong>) and Password — no code needed.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (onAuthSuccess) {
                        onAuthSuccess(issuedPass.participant, issuedPass.session, false);
                      }
                    }}
                    className="mc-btn-green w-full py-3.5 flex items-center justify-center gap-2 text-xs font-pixel font-bold tracking-wider"
                  >
                    <Gamepad2 className="w-4 h-4 text-[#FFD038]" />
                    <span>ENTER ARENA PORTAL</span>
                  </button>
                </div>
              )}

              {/* 1. SIGN UP FORM */}
              {authMode === 'register' && !issuedPass && (
                <form onSubmit={handleRegisterSubmit} className="p-4 sm:p-6 space-y-4 text-xs font-mono">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[#141210] font-bold text-xs uppercase mb-1">
                        FIRST NAME *
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          required
                          value={firstName}
                          onChange={(e) => setFirstName(e.target.value)}
                          placeholder="e.g. Rahul"
                          className="w-full pl-9 pr-3 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold text-sm focus:outline-none focus:border-[#3C8527] focus:bg-white transition-colors"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[#141210] font-bold text-xs uppercase mb-1">
                        LAST NAME *
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          required
                          value={lastName}
                          onChange={(e) => setLastName(e.target.value)}
                          placeholder="e.g. Mehta"
                          className="w-full pl-9 pr-3 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold text-sm focus:outline-none focus:border-[#3C8527] focus:bg-white transition-colors"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Admin-Issued Single-Use Registration Code */}
                  <div>
                    <label className="block text-[#141210] font-bold text-xs uppercase mb-1">
                      ADMIN REGISTRATION CODE *
                    </label>
                    <div className="relative">
                      <Ticket className="w-4 h-4 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        required
                        maxLength={16}
                        value={registrationCode}
                        onChange={(e) => setRegistrationCode(e.target.value.toUpperCase())}
                        placeholder="e.g. K7P2"
                        className="w-full pl-9 pr-3 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-mono font-bold text-sm uppercase tracking-widest focus:outline-none focus:border-[#3C8527] focus:bg-white transition-colors"
                      />
                    </div>
                    <p className="text-[10px] text-[#373737] font-bold mt-1">
                      4-character single-use pass (A–Z, 0–9, e.g. K7P2) issued by a coordinator after payment confirmation.
                    </p>
                  </div>

                  {/* AUTOMATIC RANDOM ARENA EMBLEM NOTICE */}
                  <div className="bg-[#B4B4B4] p-3 border-2 border-[#373737] flex items-center gap-3">
                    <div className="w-9 h-9 mc-slot-dark p-1.5 flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5 text-[#FFD038]" />
                    </div>
                    <div className="text-[11px] leading-tight">
                      <span className="font-pixel text-[10px] text-[#141210] font-bold block">
                        AUTOMATIC RANDOM EMBLEM ALLOCATION
                      </span>
                      <span className="text-[#212121] font-bold">
                        A unique Minecraft character emblem is automatically assigned &amp; permanently locked to your player ID on signup.
                      </span>
                    </div>
                  </div>

                  {/* Secure Password */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[#141210] font-bold text-xs uppercase mb-1">
                        CREATE PASSWORD *
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type={showRegisterPin ? 'text' : 'password'}
                          required
                          minLength={4}
                          value={registerPassword}
                          onChange={(e) => setRegisterPassword(e.target.value)}
                          placeholder="Min 4 characters"
                          className="w-full pl-9 pr-8 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold text-sm focus:outline-none focus:border-[#3C8527] focus:bg-white transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => setShowRegisterPin(!showRegisterPin)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#555555] hover:text-black"
                        >
                          {showRegisterPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[#141210] font-bold text-xs uppercase mb-1">
                        CONFIRM PASSWORD *
                      </label>
                      <input
                        type={showRegisterPin ? 'text' : 'password'}
                        required
                        minLength={4}
                        value={registerConfirmPassword}
                        onChange={(e) => setRegisterConfirmPassword(e.target.value)}
                        placeholder="Repeat password"
                        className="w-full px-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold text-sm focus:outline-none focus:border-[#3C8527] focus:bg-white transition-colors"
                      />
                    </div>
                  </div>

                  {/* Starting Coins Notice */}
                  <div className="p-3 bg-[#E2F3D9] border-2 border-[#2D681B] flex items-center gap-3">
                    <div className="w-9 h-9 mc-slot p-1.5 flex items-center justify-center shrink-0">
                      <MinecraftBlockIcon type="gold" className="w-full h-full" />
                    </div>
                    <div className="text-[11px] leading-tight">
                      <span className="font-bold text-[#141210] block">
                        WELCOME BONUS: {WELCOME_BONUS_COINS} COINS
                      </span>
                      <span className="text-[#1E4D12]">
                        Credited automatically once upon valid code redemption.
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="mc-btn-green w-full py-3.5 flex items-center justify-center gap-2 text-xs font-pixel font-bold tracking-wider disabled:opacity-50 mt-2"
                  >
                    {isSubmitting ? (
                      <span>SPAWNING PLAYER...</span>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 text-[#FFD038]" />
                        <span>SIGN UP &amp; ENTER REALM</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* 2. SIGN IN FORM */}
              {authMode === 'login' && (
                <form onSubmit={handleLoginSubmit} className="p-4 sm:p-6 space-y-4 text-xs font-mono">
                  <div>
                    <label className="block text-[#141210] font-bold text-xs uppercase mb-1">
                      FULL NAME *
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        required
                        value={loginName}
                        onChange={(e) => setLoginName(e.target.value)}
                        placeholder="e.g. Rahul Mehta"
                        className="w-full pl-9 pr-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold text-sm focus:outline-none focus:border-[#3C8527] focus:bg-white transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[#141210] font-bold text-xs uppercase mb-1">
                      PASSWORD *
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type={showLoginPassword ? 'text' : 'password'}
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full pl-9 pr-8 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold text-sm focus:outline-none focus:border-[#3C8527] focus:bg-white transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword(!showLoginPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#555555] hover:text-black"
                      >
                        {showLoginPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="p-3 bg-[#E2F3D9] border-2 border-[#3C8527] text-[#1E4D12] flex items-center gap-2.5 text-[11px] font-bold">
                    <ShieldCheck className="w-4 h-4 text-[#2D681B] shrink-0" />
                    <span>Sign in normally with your Name and Password — registration codes are single-use on signup only.</span>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="mc-btn-gold w-full py-3.5 flex items-center justify-center gap-2 text-xs font-pixel font-bold tracking-wider disabled:opacity-50 mt-2"
                  >
                    {isSubmitting ? (
                      <span>AUTHENTICATING...</span>
                    ) : (
                      <>
                        <Gamepad2 className="w-4 h-4" />
                        <span>SIGN IN &amp; ENTER REALM</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>

            <div className="mt-3 bg-[#12100E] border-2 border-[#3A3530] p-2.5 flex items-center justify-between text-[#D6CFC2] text-[10px] font-mono select-none">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 bg-[#FFD038]" />
                <span className="font-bold">NAME &amp; PASSWORD LOGIN</span>
              </div>
              <div className="flex items-center gap-1 text-[#6CC349] font-bold">
                <ShieldCheck className="w-3 h-3" />
                <span>SALTED HASH AUTH</span>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 py-3 px-6 text-center text-xs font-mono text-[#EFE9D8] select-none">
        ARENA X 2.0 BLOCK REALM CHAMPIONSHIP
      </footer>
    </div>
  );
}
