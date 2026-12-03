import React, { useState } from 'react';
import { Lock, ArrowLeft, AlertTriangle, KeyRound } from 'lucide-react';
import { soundFx } from '../../utilities/soundFx';
import { verifyAdminPasskey } from '../../services/api/authService';
import AuthArcadeBackground from '../backgrounds/AuthArcadeBackground';
import MinecraftBlockIcon from '../minecraft/MinecraftBlockIcon';

export default function AdminLogin({ onLoginSuccess, onReturnToPortals }) {
  const [operatorEmail, setOperatorEmail] = useState('');
  const [passkey, setPasskey] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isAuthorizing, setIsAuthorizing] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsAuthorizing(true);
    setErrorMsg('');
    soundFx.play('click');

    try {
      const res = await verifyAdminPasskey({
        passkey,
        operatorEmail: operatorEmail.trim() || 'operator@arenax.realm',
      });

      if (res.success && res.session) {
        soundFx.play('fanfare');
        setIsAuthorizing(false);
        onLoginSuccess(res.session);
      } else {
        soundFx.play('scoreDown');
        setIsAuthorizing(false);
        setErrorMsg(res.error || 'ACCESS DENIED: Invalid passkey.');
      }
    } catch (err) {
      soundFx.play('scoreDown');
      setIsAuthorizing(false);
      setErrorMsg('Authentication service error. Verification failed.');
    }
  };

  return (
    <div className="relative min-h-screen bg-transparent text-white flex flex-col justify-between p-4 sm:p-8 select-none font-sans overflow-hidden">
      {/* 3D Minecraft Shaders World Backdrop */}
      <AuthArcadeBackground />

      <div className="relative z-10 max-w-md mx-auto w-full flex items-center justify-between">
        <button
          onClick={onReturnToPortals}
          className="mc-btn-stone text-[11px] py-2 px-3 flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>PORTALS</span>
        </button>

        <span className="font-pixel text-[10px] text-[#FFD038] font-bold bg-[#141210]/80 px-2.5 py-1 border-2 border-[#3A3530]">
          OP GATEWAY
        </span>
      </div>

      {/* Minecraft Command Block Dialogue Panel */}
      <div className="relative z-10 max-w-md mx-auto w-full my-auto py-6">
        <div className="mc-panel-inventory overflow-hidden">
          <div className="mc-texture-deepslate text-[#FFD038] font-pixel font-bold text-xs py-2.5 px-4 flex items-center justify-between border-b-4 border-[#141210]">
            <div className="flex items-center gap-2">
              <Lock className="w-3.5 h-3.5" />
              <span>COMMAND_AUTH_GATEWAY</span>
            </div>
            <span className="text-[10px] text-[#B8B0A0]">[OP]</span>
          </div>

          <div className="p-6">
            <div className="mc-panel-obsidian p-4 text-center mb-5">
              <div className="flex items-center justify-center gap-3 mb-1.5">
                <MinecraftBlockIcon type="command" className="w-7 h-7" />
                <span className="font-mc text-sm text-[#FFD038] font-bold">
                  OPERATOR VERIFICATION
                </span>
                <MinecraftBlockIcon type="command" className="w-7 h-7" />
              </div>
              <p className="text-[11px] font-mono text-[#D6CFC2] font-bold">
                ENTER AUTHORIZED ADMIN PASSKEY
              </p>
            </div>

            {errorMsg && (
              <div className="mb-4 p-3 bg-[#FADBD8] border-2 border-[#8F1916] text-[#8F1916] text-xs font-mono flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="font-bold">{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4 text-xs font-mono text-[#141210]">
              <div>
                <label className="block text-[#141210] mb-1 font-bold uppercase">
                  ADMIN PASSKEY *
                </label>
                <div className="relative">
                  <input
                    type="password"
                    required
                    value={passkey}
                    onChange={(e) => setPasskey(e.target.value)}
                    placeholder="••••••••••••••••"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck="false"
                    className="w-full px-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-mono font-bold focus:outline-none focus:bg-white focus:border-[#3C8527]"
                  />
                  <KeyRound className="w-4 h-4 text-[#555555] absolute right-3 top-3.5 pointer-events-none" />
                </div>
              </div>

              <div>
                <label className="block text-[#141210] mb-1 font-bold uppercase">
                  OPERATOR EMAIL / IDENTITY
                </label>
                <input
                  type="text"
                  value={operatorEmail}
                  onChange={(e) => setOperatorEmail(e.target.value)}
                  placeholder="operator@arenax.realm"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck="false"
                  className="w-full px-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold focus:outline-none focus:bg-white focus:border-[#3C8527]"
                />
              </div>

              <div className="pt-2 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={onReturnToPortals}
                  className="mc-btn-stone text-center justify-center text-xs py-3"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={isAuthorizing}
                  className="mc-btn-green text-center justify-center text-xs py-3 font-bold"
                >
                  {isAuthorizing ? 'VERIFYING...' : 'AUTHORIZE'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* Footer Platform */}
      <footer className="relative z-10 w-full select-none -mx-4 sm:-mx-8 -mb-4 sm:-mb-8 mt-6">
        <div className="mc-grass-strip h-3 w-full" />
        <div className="mc-dirt-strip py-3 px-6 text-center text-xs font-pixel text-[#FFD038]">
          SECURE COMMAND TERMINAL • CRYPTO-HASH VERIFICATION
        </div>
      </footer>
    </div>
  );
}
