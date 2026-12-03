import React, { useState, useMemo } from 'react';
import { Users, Search, Trash2, Plus, AlertTriangle } from 'lucide-react';
import { soundFx } from '../../utilities/soundFx';
import MinecraftBlockIcon from '../minecraft/MinecraftBlockIcon';
import MinecraftEmblem, { MINECRAFT_EMBLEMS } from '../minecraft/MinecraftEmblem';
import {
  buildParticipantDisplayMap,
  matchesParticipantSearch,
} from '../../utilities/participantDisplay';

export default function ParticipantRosterManager({
  participants = [],
  activeEventId,
  onAddParticipant,
  onRemoveParticipant,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmDeleteParticipant, setConfirmDeleteParticipant] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [errorBanner, setErrorBanner] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    usn: '',
    avatar: 'steve',
  });

  const displayMap = useMemo(() => buildParticipantDisplayMap(participants), [participants]);

  const filtered = participants.filter((p) =>
    matchesParticipantSearch(p, searchQuery, displayMap)
  );

  const handleAddSubmit = (e) => {
    e.preventDefault();
    soundFx.play('coin');

    const cleanUsn = formData.usn.trim().toUpperCase();
    const newP = {
      id: `p-${cleanUsn.toLowerCase().replace(/[^a-z0-9]/g, '')}-${Date.now().toString(36)}`,
      eventId: activeEventId || 'evt-1',
      name: formData.name.trim(),
      usn: cleanUsn,
      avatar: formData.avatar,
      coins: 5,
      registeredAt: new Date().toISOString(),
    };

    if (onAddParticipant) onAddParticipant(newP);
    setFormData({ name: '', usn: '', avatar: 'steve' });
    setModalOpen(false);
  };

  return (
    <div className="py-4 space-y-6 max-w-7xl mx-auto select-none">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mc-panel-obsidian p-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Users className="w-5 h-5 text-[#6CC349]" />
            <h1 className="font-mc font-bold text-2xl sm:text-4xl text-[#FFD038] mc-title-gold">
              PARTICIPANTS ROSTER
            </h1>
          </div>
          <p className="text-[#E6DFCE] font-mono text-xs sm:text-sm font-medium">
            Manage registered players competing across the realm.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="font-pixel text-[10px] font-bold bg-[#FFD038] text-[#141210] px-4 py-2 border-2 border-[#141210]">
            {participants.length} REGISTERED
          </div>
          <button
            onClick={() => setModalOpen(true)}
            className="mc-btn-green flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>ADD PLAYER</span>
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="mc-panel-inventory p-4 flex items-center justify-between gap-4">
        <div className="relative w-full max-w-md">
          <Search className="w-4 h-4 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search participant name or #tag..."
            className="w-full pl-9 pr-3 py-2 bg-[#E8E8E8] border-2 border-[#373737] text-xs font-mono font-bold text-[#141210] focus:outline-none focus:bg-white"
          />
        </div>
      </div>

      {errorBanner && (
        <div className="p-4 bg-[#FADBD8] border-3 border-[#8F1916] text-[#8F1916] font-mono text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{errorBanner}</span>
        </div>
      )}

      {/* Roster Cards List */}
      <div className="mc-panel-inventory p-6">
        <div className="space-y-3">
          {filtered.map((p) => (
            <div
              key={p.id}
              className="p-4 bg-[#E8E8E8] border-2 border-[#373737] flex items-center justify-between gap-4 hover:bg-[#F5F2EB] transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 mc-slot p-1.5 flex items-center justify-center text-2xl">
                  <MinecraftEmblem value={p.avatar} className="w-full h-full" />
                </div>

                <div>
                  <h3 className="font-mc font-bold text-base text-[#141210]">
                    {displayMap.get(p.id)?.displayName || p.name}
                  </h3>
                  <div className="text-xs font-mono text-[#4A4A4A] font-medium mt-0.5">
                    Tag: {displayMap.get(p.id)?.uniqueCode || 'Active'} • Record: {p.id}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono font-bold text-xs text-[#141210] bg-[#FFD038] px-3 py-1.5 border-2 border-[#141210] flex items-center gap-1.5">
                  <MinecraftBlockIcon type="gold" className="w-4 h-4" />
                  {p.coins ?? 0} COINS
                </span>

                <button
                  onClick={() => {
                    soundFx.play('click');
                    setErrorBanner('');
                    setConfirmDeleteParticipant(p);
                  }}
                  disabled={deletingId === p.id}
                  className="mc-btn-red p-2.5 disabled:opacity-50"
                  title="Permanently Delete Participant & All Records"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}

          {filtered.length === 0 && (
            <div className="text-center py-16 text-[#4A4A4A] font-mono text-xs font-bold">
              {participants.length === 0
                ? 'No participants registered yet. Players who register in the Participant Portal will appear here automatically.'
                : `No participants found matching "${searchQuery}".`}
            </div>
          )}
        </div>
      </div>

      {/* CONFIRM COMPLETE PARTICIPANT DELETION MODAL */}
      {confirmDeleteParticipant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141210]/85 backdrop-blur-xs">
          <div className="relative w-full max-w-md mc-panel-inventory p-6 sm:p-8 space-y-4">
            <div className="flex items-center gap-2 text-[#8F1916]">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h2 className="font-mc font-bold text-xl text-[#141210]">
                DELETE PARTICIPANT?
              </h2>
            </div>

            <div className="p-3 bg-[#FADBD8] border-2 border-[#8F1916] text-[#8F1916] font-mono text-xs font-bold leading-relaxed">
              Permanently delete{' '}
              <span className="underline">
                {displayMap.get(confirmDeleteParticipant.id)?.displayName || confirmDeleteParticipant.name}
              </span>
              ? This atomically erases their account, game history, attempts, XP, score transactions, coin balance/transactions, active sessions, and participant audit logs. Unrelated participants and games remain untouched.
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t-2 border-[#555555] font-mono">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setConfirmDeleteParticipant(null)}
                className="mc-btn-stone text-xs py-2 px-4"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={async () => {
                  const target = confirmDeleteParticipant;
                  setDeletingId(target.id);
                  setErrorBanner('');
                  soundFx.play('scoreDown');
                  try {
                    const res = await onRemoveParticipant(target.id);
                    if (res && !res.success) {
                      setErrorBanner(res.error || 'Failed to delete participant.');
                    }
                    setConfirmDeleteParticipant(null);
                  } finally {
                    setDeletingId(null);
                  }
                }}
                className="mc-btn-red text-xs py-2 px-4 font-bold disabled:opacity-50"
              >
                {deletingId ? 'DELETING...' : 'DELETE PERMANENTLY'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD PARTICIPANT MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141210]/80 backdrop-blur-xs">
          <div className="relative w-full max-w-md mc-panel-inventory p-6 sm:p-8">
            <button
              onClick={() => setModalOpen(false)}
              className="absolute top-4 right-4 text-[#4A4A4A] hover:text-[#141210] font-mono text-lg font-bold"
            >
              ✕
            </button>

            <h2 className="font-mc font-bold text-2xl text-[#141210] mb-1">
              ADD PARTICIPANT
            </h2>
            <p className="text-xs text-[#373737] font-mono mb-4 font-bold">
              Add a new individual participant directly to the roster.
            </p>

            <form onSubmit={handleAddSubmit} className="space-y-4 text-xs font-mono">
              <div>
                <label className="block text-[#141210] mb-1 font-bold text-sm">FULL NAME *</label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g. Jordan Lee"
                  className="w-full px-3 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold focus:outline-none focus:bg-white focus:border-[#3C8527] text-sm"
                />
              </div>

              <div>
                <label className="block text-[#141210] mb-1 font-bold text-sm">UNIVERSITY SEAT NUMBER (USN) *</label>
                <input
                  type="text"
                  required
                  value={formData.usn}
                  onChange={(e) => setFormData({ ...formData, usn: e.target.value.toUpperCase() })}
                  placeholder="e.g. 1RV21CS001"
                  className="w-full px-3 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-mono font-bold uppercase focus:outline-none focus:bg-white focus:border-[#3C8527] text-sm"
                />
              </div>

              <div>
                <label className="block text-[#141210] mb-2 font-bold text-sm">CHOOSE MINECRAFT EMBLEM</label>
                <div className="grid grid-cols-5 gap-2">
                  {MINECRAFT_EMBLEMS.map((em) => (
                    <button
                      type="button"
                      key={em.id}
                      onClick={() => setFormData({ ...formData, avatar: em.id })}
                      className={`p-1.5 flex items-center justify-center transition-transform ${
                        formData.avatar === em.id
                          ? 'bg-[#3C8527] border-2 border-[#FFD038] scale-105'
                          : 'mc-slot'
                      }`}
                      title={em.label}
                    >
                      <MinecraftEmblem value={em.id} className="w-7 h-7" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t-2 border-[#555555]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="mc-btn-stone text-xs py-2 px-4"
                >
                  Cancel
                </button>
                <button type="submit" className="mc-btn-green text-xs py-2 px-4">
                  ADD PARTICIPANT
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
