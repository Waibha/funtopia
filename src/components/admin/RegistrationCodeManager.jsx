import React, { useState, useMemo } from 'react';
import {
  Ticket,
  CheckCircle2,
  XCircle,
  Copy,
  ShieldCheck,
  Search,
  AlertTriangle,
  Plus,
  Ban,
  Clock,
  Trash2,
} from 'lucide-react';
import { soundFx } from '../../utilities/soundFx';
import { buildParticipantDisplayMap } from '../../utilities/participantDisplay';

export default function RegistrationCodeManager({
  data,
  onGenerateRegistrationCode,
  onRevokeRegistrationCode,
  onDeleteRedeemedCode,
}) {
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [paymentReference, setPaymentReference] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [newlyGenerated, setNewlyGenerated] = useState(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'unused' | 'redeemed' | 'revoked'
  const [searchQuery, setSearchQuery] = useState('');
  const [revokingId, setRevokingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDeleteCode, setConfirmDeleteCode] = useState(null);

  const codes = data.registrationCodes || [];
  const participantDisplayMap = useMemo(
    () => buildParticipantDisplayMap(data.participants || []),
    [data.participants]
  );

  const counts = useMemo(() => {
    let unused = 0;
    let redeemed = 0;
    let revoked = 0;
    for (const c of codes) {
      if (c.status === 'unused') unused += 1;
      else if (c.status === 'redeemed') redeemed += 1;
      else if (c.status === 'revoked') revoked += 1;
    }
    return { total: codes.length, unused, redeemed, revoked };
  }, [codes]);

  const filteredCodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return codes.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      const pMeta = c.redeemedByParticipantId
        ? participantDisplayMap.get(c.redeemedByParticipantId)
        : null;
      const hay = [
        c.codeHint,
        c.paymentReference,
        c.issuedBy,
        c.redeemedByName,
        c.redeemedByParticipantId,
        pMeta?.displayName,
        pMeta?.uniqueCode,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [codes, statusFilter, searchQuery, participantDisplayMap]);

  const handleGenerate = async (e) => {
    e.preventDefault();
    if (isGenerating) return;
    setErrorBanner('');

    if (!paymentConfirmed) {
      soundFx.play('scoreDown');
      setErrorBanner('Confirm fee payment before generating a registration code.');
      return;
    }

    setIsGenerating(true);
    soundFx.play('click');
    try {
      const res = await onGenerateRegistrationCode({
        paymentConfirmed: true,
        paymentReference: paymentReference.trim(),
      });
      if (!res?.success) {
        soundFx.play('scoreDown');
        setErrorBanner(res?.error || 'Could not generate registration code.');
        return;
      }
      soundFx.play('coin');
      setNewlyGenerated({
        plaintextCode: res.plaintextCode,
        code: res.code,
      });
      setCopiedCode(false);
      setPaymentReference('');
      setPaymentConfirmed(false);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRevoke = async (codeId) => {
    if (revokingId) return;
    setErrorBanner('');
    setRevokingId(codeId);
    soundFx.play('click');
    try {
      const res = await onRevokeRegistrationCode(codeId);
      if (!res?.success) {
        soundFx.play('scoreDown');
        setErrorBanner(res?.error || 'Failed to revoke code.');
      } else {
        soundFx.play('scoreDown');
      }
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="py-4 space-y-8 max-w-7xl mx-auto select-none">
      {/* Header Panel */}
      <div className="mc-panel-obsidian p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Ticket className="w-5 h-5 text-[#FFD038]" />
            <h1 className="font-mc font-bold text-2xl sm:text-4xl text-[#FFD038] mc-title-gold">
              REGISTRATION CODES
            </h1>
          </div>
          <p className="text-[#E6DFCE] font-mono text-xs sm:text-sm font-medium">
            Issue single-use registration passes after confirming fee payment. Plaintext codes are displayed once on creation; only SHA-256 hashes are stored.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs shrink-0">
          <div className="bg-[#1B1815] border-2 border-[#3C8527] px-3 py-2">
            <span className="text-[10px] text-[#8DF065] font-bold block">UNUSED</span>
            <span className="font-pixel text-base text-white font-bold">{counts.unused}</span>
          </div>
          <div className="bg-[#1B1815] border-2 border-[#FFD038] px-3 py-2">
            <span className="text-[10px] text-[#FFD038] font-bold block">REDEEMED</span>
            <span className="font-pixel text-base text-white font-bold">{counts.redeemed}</span>
          </div>
          <div className="bg-[#1B1815] border-2 border-[#DF302B] px-3 py-2">
            <span className="text-[10px] text-[#FF8C87] font-bold block">REVOKED</span>
            <span className="font-pixel text-base text-white font-bold">{counts.revoked}</span>
          </div>
        </div>
      </div>

      {errorBanner && (
        <div className="p-4 bg-[#FADBD8] border-3 border-[#8F1916] text-[#8F1916] font-mono text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{errorBanner}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* LEFT COLUMN: ISSUE SINGLE-USE CODE */}
        <div className="lg:col-span-5 mc-panel-inventory p-6 space-y-5">
          <div className="border-b-3 border-[#373737] pb-3">
            <span className="font-pixel text-xs text-[#141210] font-bold uppercase tracking-wider">
              ISSUE SINGLE-USE PASS
            </span>
            <p className="text-[11px] font-mono text-[#4A4A4A] font-bold mt-0.5">
              Grants 1 participant account + 20 Welcome Coins once redeemed.
            </p>
          </div>

          <form onSubmit={handleGenerate} className="space-y-4 font-mono text-xs">
            <div className="p-3.5 bg-[#E8E8E8] border-3 border-[#373737]">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={paymentConfirmed}
                  onChange={(e) => setPaymentConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#3C8527] cursor-pointer"
                />
                <span className="text-[#141210] font-bold leading-snug">
                  I confirm this participant&apos;s registration payment has been manually received and verified. *
                </span>
              </label>
            </div>

            <div>
              <label className="block text-[#141210] font-bold text-[11px] uppercase mb-1">
                PAYMENT REFERENCE / NOTE (OPTIONAL)
              </label>
              <input
                type="text"
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="e.g. UPI Ref #9421 / Cash Desk 2"
                maxLength={80}
                className="w-full px-3 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold text-xs focus:outline-none focus:bg-white focus:border-[#3C8527]"
              />
            </div>

            <button
              type="submit"
              disabled={!paymentConfirmed || isGenerating}
              className="mc-btn-green w-full py-3.5 text-xs font-pixel font-bold tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Plus className="w-4 h-4 text-[#FFD038]" />
              <span>{isGenerating ? 'GENERATING CODE...' : 'GENERATE SINGLE-USE CODE'}</span>
            </button>
          </form>

          {/* One-Time Plaintext Display Box */}
          {newlyGenerated && (
            <div className="p-4 bg-[#141210] border-3 border-[#6CC349] text-white space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-pixel text-[10px] text-[#8DF065] font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  4-CHAR SINGLE-USE CODE READY
                </span>
                <span className="text-[10px] font-mono text-[#FFD038] font-bold">
                  SHOWN ONCE ONLY
                </span>
              </div>

              <div className="p-3 bg-[#1F1C18] border-2 border-[#FFD038] flex items-center justify-between gap-2">
                <span className="font-pixel text-base sm:text-lg text-[#FFD038] tracking-widest font-bold select-all">
                  {newlyGenerated.plaintextCode}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      navigator.clipboard?.writeText(newlyGenerated.plaintextCode);
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 2000);
                    } catch {}
                  }}
                  className="mc-btn-gold py-1.5 px-3 text-[10px] flex items-center gap-1 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedCode ? 'COPIED' : 'COPY'}</span>
                </button>
              </div>

              <p className="text-[11px] font-mono text-[#D6CFC2]">
                Hand this 4-character alphanumeric code to the paid participant now. Once dismissed or refreshed, plaintext is never stored or retrievable (hashed in database; valid 30 days until redeemed).
              </p>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: CODE STATUS LEDGER */}
        <div className="lg:col-span-7 mc-panel-inventory p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b-3 border-[#373737] pb-3 mb-4">
              <div>
                <span className="font-pixel text-xs text-[#141210] font-bold uppercase tracking-wider">
                  ISSUED PASS LEDGER ({filteredCodes.length})
                </span>
                <span className="text-[11px] font-mono text-[#4A4A4A] font-bold block">
                  Live unused, redeemed &amp; revoked code tracking
                </span>
              </div>

              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-[#555555] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search hint, player, ref..."
                  className="w-full pl-8 pr-3 py-1.5 bg-[#E8E8E8] border-2 border-[#373737] text-xs font-mono font-bold text-[#141210] focus:outline-none focus:bg-white"
                />
              </div>
            </div>

            {/* Filter Pills */}
            <div className="flex flex-wrap gap-2 mb-4 font-pixel text-[10px]">
              {[
                { id: 'all', label: `ALL (${counts.total})` },
                { id: 'unused', label: `UNUSED (${counts.unused})` },
                { id: 'redeemed', label: `REDEEMED (${counts.redeemed})` },
                { id: 'revoked', label: `REVOKED (${counts.revoked})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    soundFx.play('click');
                    setStatusFilter(tab.id);
                  }}
                  className={`px-3 py-1.5 border-2 font-bold transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-[#141210] text-[#FFD038] border-[#FFD038]'
                      : 'bg-[#E8E8E8] text-[#141210] border-[#373737] hover:bg-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1 font-mono text-xs">
              {filteredCodes.map((c) => {
                const pMeta = c.redeemedByParticipantId
                  ? participantDisplayMap.get(c.redeemedByParticipantId)
                  : null;
                const statusBadge =
                  c.status === 'unused'
                    ? 'bg-[#E2F3D9] text-[#1E4D12] border-[#2D681B]'
                    : c.status === 'redeemed'
                    ? 'bg-[#FFF3A8] text-[#7D4E00] border-[#C98A10]'
                    : 'bg-[#FADBD8] text-[#8F1916] border-[#8F1916]';

                return (
                  <div
                    key={c.id}
                    className="p-3.5 bg-[#E8E8E8] border-2 border-[#373737] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-pixel text-xs font-bold text-[#141210]">
                          {c.codeHint || '••••'}
                        </span>
                        <span className={`px-2 py-0.5 text-[10px] font-pixel font-bold border ${statusBadge}`}>
                          {String(c.status || 'unused').toUpperCase()}
                        </span>
                        {c.status === 'unused' && c.expiresAt && Date.parse(c.expiresAt) <= Date.now() && (
                          <span className="px-2 py-0.5 text-[10px] bg-[#FADBD8] border border-[#8F1916] text-[#8F1916] font-pixel font-bold">
                            EXPIRED
                          </span>
                        )}
                        <span className="px-2 py-0.5 text-[10px] bg-white border border-[#373737] text-[#1E4D12] font-bold">
                          PAYMENT CONFIRMED
                        </span>
                      </div>

                      <div className="text-[11px] text-[#373737] font-bold flex flex-wrap gap-x-3 gap-y-0.5">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          Issued {c.issuedAt ? new Date(c.issuedAt).toLocaleString() : 'N/A'} by {c.issuedBy || 'Coordinator'}
                        </span>
                        {c.expiresAt && c.status === 'unused' && (
                          <span>Expires {new Date(c.expiresAt).toLocaleDateString()}</span>
                        )}
                        {c.paymentReference && (
                          <span>Ref: {c.paymentReference}</span>
                        )}
                      </div>

                      {c.status === 'redeemed' && (
                        <div className="text-[11px] text-[#1E4D12] font-bold flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Redeemed by{' '}
                            <strong>
                              {pMeta?.displayName || c.redeemedByName || 'Participant'}
                            </strong>{' '}
                            ({pMeta?.uniqueCode || c.redeemedByParticipantId || 'ID'}) on{' '}
                            {c.redeemedAt ? new Date(c.redeemedAt).toLocaleString() : 'N/A'}
                          </span>
                        </div>
                      )}

                      {c.status === 'revoked' && (
                        <div className="text-[11px] text-[#8F1916] font-bold flex items-center gap-1.5">
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Revoked by {c.revokedBy || 'Coordinator'} on{' '}
                            {c.revokedAt ? new Date(c.revokedAt).toLocaleString() : 'N/A'}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {c.status === 'unused' && (
                        <button
                          type="button"
                          disabled={revokingId === c.id}
                          onClick={() => handleRevoke(c.id)}
                          className="mc-btn-red py-1.5 px-3 text-[10px] shrink-0 flex items-center gap-1"
                          title="Revoke this unused registration code"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>{revokingId === c.id ? 'REVOKING...' : 'REVOKE'}</span>
                        </button>
                      )}

                      {c.status === 'redeemed' && typeof onDeleteRedeemedCode === 'function' && (
                        confirmDeleteCode?.id === c.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingId === c.id}
                              onClick={async () => {
                                setDeletingId(c.id);
                                setErrorBanner('');
                                soundFx.play('scoreDown');
                                try {
                                  const res = await onDeleteRedeemedCode(c.id);
                                  if (!res?.success) {
                                    setErrorBanner(res?.error || 'Failed to delete redeemed code.');
                                  }
                                  setConfirmDeleteCode(null);
                                } finally {
                                  setDeletingId(null);
                                }
                              }}
                              className="mc-btn-red py-1.5 px-2.5 text-[10px] font-bold"
                            >
                              {deletingId === c.id ? '...' : 'CONFIRM'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === c.id}
                              onClick={() => setConfirmDeleteCode(null)}
                              className="mc-btn-stone py-1.5 px-2 text-[10px]"
                            >
                              CANCEL
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              soundFx.play('click');
                              setConfirmDeleteCode(c);
                            }}
                            className="mc-btn-red py-1.5 px-3 text-[10px] shrink-0 flex items-center gap-1"
                            title="Delete this redeemed registration code entry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>DELETE</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>
                );
              })}

              {filteredCodes.length === 0 && (
                <div className="text-center py-16 bg-[#E8E8E8] border-2 border-dashed border-[#555555] text-[#4A4A4A] font-mono text-xs font-bold">
                  <Ticket className="w-8 h-8 mx-auto text-[#555555] mb-2 opacity-60" />
                  {codes.length === 0
                    ? 'No registration codes issued yet. Confirm payment and issue the first code on the left.'
                    : 'No registration codes match your current search or filter.'}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
