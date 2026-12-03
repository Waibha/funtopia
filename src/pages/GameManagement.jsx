import React, { useState } from 'react';
import { Gamepad2, Plus, Edit2, Trash2, Power, Coins, Trophy } from 'lucide-react';
import { soundFx } from '../utilities/soundFx';
import MinecraftBlockIcon from '../components/minecraft/MinecraftBlockIcon';

export default function GameManagement({ games = [], onSaveGame, onDeleteGame, onToggleGameActive }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGame, setEditingGame] = useState(null);

  const [formData, setFormData] = useState({
    name: '',
    cost: 50,
    defaultPoints: 10,
    defaultCoinRefund: 0,
    isActive: true,
  });

  const handleOpenCreate = () => {
    soundFx.play('click');
    setEditingGame(null);
    setFormData({
      name: '',
      cost: 50,
      defaultPoints: 10,
      defaultCoinRefund: 0,
      isActive: true,
    });
    setModalOpen(true);
  };

  const handleOpenEdit = (game) => {
    soundFx.play('click');
    setEditingGame(game);
    setFormData({
      name: game.name || '',
      cost: game.cost !== undefined ? game.cost : 50,
      defaultPoints: game.defaultPoints !== undefined && game.defaultPoints !== null ? game.defaultPoints : 10,
      defaultCoinRefund:
        game.defaultCoinRefund !== undefined && game.defaultCoinRefund !== null
          ? game.defaultCoinRefund
          : 0,
      isActive: game.isActive !== undefined ? game.isActive : true,
    });
    setModalOpen(true);
  };

  const handleDelete = (gameId, name) => {
    soundFx.play('scoreDown');
    if (window.confirm(`Delete game "${name}"?`)) {
      onDeleteGame(gameId);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    soundFx.play('coin');

    const updated = {
      id: editingGame ? editingGame.id : `game-${Date.now()}`,
      name: formData.name.trim(),
      cost: Math.max(0, Math.floor(Number(formData.cost || 0))),
      defaultPoints: formData.defaultPoints !== '' && formData.defaultPoints !== null ? Number(formData.defaultPoints) : 10,
      defaultCoinRefund: Math.max(0, Math.floor(Number(formData.defaultCoinRefund || 0))),
      isActive: Boolean(formData.isActive),
    };

    onSaveGame(updated);
    setModalOpen(false);
  };

  return (
    <div className="py-4 space-y-8 max-w-7xl mx-auto font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mc-panel-obsidian p-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Gamepad2 className="w-6 h-6 text-[#FFD038]" />
            <h1 className="font-mc font-bold text-2xl sm:text-4xl text-[#FFD038] mc-title-gold">
              GAMES CATALOG
            </h1>
          </div>
          <p className="text-[#E6DFCE] font-mono text-xs sm:text-sm font-medium">
            Add tournament games, rename, set coin entry costs, and toggle activation.
          </p>
        </div>

        <button onClick={handleOpenCreate} className="mc-btn-green flex items-center gap-2">
          <Plus className="w-4 h-4" />
          <span>ADD GAME</span>
        </button>
      </div>

      {/* Game Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {games.map((game) => (
          <div
            key={game.id}
            className={`group mc-panel-inventory p-6 flex flex-col justify-between transition-all duration-200 ${
              game.isActive ? 'hover:-translate-y-1' : 'opacity-65'
            }`}
          >
            <div>
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 mc-slot flex items-center justify-center p-2 shrink-0">
                    <MinecraftBlockIcon type="emerald" className="w-full h-full" />
                  </div>
                  <div>
                    <h3 className="font-mc font-bold text-xl text-[#141210] leading-tight">
                      {game.name}
                    </h3>
                    <span
                      className={`inline-block mt-1 text-[9px] font-pixel font-bold px-2 py-0.5 border-2 border-[#141210] ${
                        game.isActive
                          ? 'bg-[#3C8527] text-white'
                          : 'bg-[#8B8B8B] text-[#212121]'
                      }`}
                    >
                      {game.isActive ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </div>
                </div>

                <button
                  onClick={() => {
                    soundFx.play('click');
                    onToggleGameActive(game.id);
                  }}
                  className={`p-2 border-2 border-[#141210] font-mono text-xs font-bold transition-all ${
                    game.isActive
                      ? 'bg-[#3C8527] text-white'
                      : 'bg-[#8B8B8B] text-[#212121]'
                  }`}
                  title={game.isActive ? 'Deactivate Game' : 'Activate Game'}
                >
                  <Power className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 mb-4">
                <div className="bg-[#E8E8E8] p-2.5 border-2 border-[#373737] text-center font-mono">
                  <span className="text-[9px] text-[#4A4A4A] block font-bold uppercase tracking-wider">
                    ENTRY COST
                  </span>
                  <span className="text-sm sm:text-base font-bold text-[#9E6806] flex items-center justify-center gap-1 mt-0.5">
                    <Coins className="w-3.5 h-3.5 text-[#C98A10] shrink-0" />
                    {Number(game.cost || 0).toLocaleString()}
                  </span>
                </div>

                <div className="bg-[#E8E8E8] p-2.5 border-2 border-[#373737] text-center font-mono">
                  <span className="text-[9px] text-[#4A4A4A] block font-bold uppercase tracking-wider">
                    DEFAULT XP
                  </span>
                  <span className="text-sm sm:text-base font-bold text-[#2D681B] flex items-center justify-center gap-1 mt-0.5">
                    <Trophy className="w-3.5 h-3.5 text-[#2D681B] shrink-0" />
                    {game.defaultPoints !== undefined && game.defaultPoints !== null ? game.defaultPoints : '—'} XP
                  </span>
                </div>

                <div className="bg-[#FFF7D6] p-2.5 border-2 border-[#C98A10] text-center font-mono">
                  <span className="text-[9px] text-[#7D4E00] block font-bold uppercase tracking-wider">
                    WIN REFUND
                  </span>
                  <span className="text-sm sm:text-base font-bold text-[#1E4D12] flex items-center justify-center gap-1 mt-0.5">
                    <Coins className="w-3.5 h-3.5 text-[#3C8527] shrink-0" />
                    +{Math.max(0, Number(game.defaultCoinRefund || 0)).toLocaleString()}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-4 border-t-2 border-[#555555]">
              <span className="text-[11px] font-mono font-bold text-[#4A4A4A]">
                ID: {game.id}
              </span>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleOpenEdit(game)}
                  className="mc-btn-stone py-1.5 px-2.5 text-xs flex items-center gap-1"
                  title="Rename / Change Coin Cost"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span className="font-bold text-[11px]">Edit</span>
                </button>
                <button
                  onClick={() => handleDelete(game.id, game.name)}
                  className="mc-btn-red py-1.5 px-2.5 text-xs"
                  title="Delete Game"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {games.length === 0 && (
        <div className="text-center py-20 mc-panel-inventory p-8">
          <div className="w-16 h-16 mc-slot mx-auto flex items-center justify-center p-3 mb-3">
            <MinecraftBlockIcon type="torch" className="w-full h-full" />
          </div>
          <h2 className="font-mc font-bold text-2xl text-[#141210] mb-1">NO GAMES IN CATALOG YET</h2>
          <p className="font-mono text-xs text-[#373737] max-w-md mx-auto mb-6 font-bold">
            Create your first game with its coin entry cost and default XP reward.
          </p>
          <button onClick={handleOpenCreate} className="mc-btn-green text-sm py-3 px-6">
            + ADD YOUR FIRST GAME
          </button>
        </div>
      )}

      {/* CREATE / EDIT GAME MODAL */}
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
              {editingGame ? 'EDIT GAME' : 'ADD NEW GAME'}
            </h2>
            <p className="text-xs text-[#373737] font-mono mb-5 font-bold">
              Configure game name, coin entry fee, and default XP reward.
            </p>

            <form onSubmit={handleSubmit} className="space-y-4 text-xs font-mono">
              <div>
                <label className="block text-[#141210] mb-1 font-bold text-sm">GAME NAME *</label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g. Parkour Dash"
                  className="w-full px-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-bold focus:outline-none focus:bg-white focus:border-[#3C8527] text-sm"
                />
              </div>

              <div>
                <label className="block text-[#141210] mb-1 font-bold text-sm flex items-center justify-between">
                  <span>COIN ENTRY COST *</span>
                  <span className="text-[10px] text-[#8F1916] font-bold uppercase">Required</span>
                </label>
                <div className="relative">
                  <Coins className="w-5 h-5 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="number"
                    min={0}
                    step={1}
                    required
                    value={formData.cost}
                    onChange={(e) => setFormData({ ...formData, cost: e.target.value })}
                    placeholder="e.g. 5"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-mono font-bold text-base focus:outline-none focus:bg-white focus:border-[#3C8527]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[#141210] mb-1 font-bold text-sm flex items-center justify-between">
                  <span>DEFAULT XP REWARD</span>
                  <span className="text-[10px] text-[#2D681B] font-bold uppercase">Suggested in Scoring</span>
                </label>
                <div className="relative">
                  <Trophy className="w-5 h-5 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={formData.defaultPoints}
                    onChange={(e) => setFormData({ ...formData, defaultPoints: e.target.value })}
                    placeholder="e.g. 10"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-mono font-bold text-base focus:outline-none focus:bg-white focus:border-[#3C8527]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[#141210] mb-1 font-bold text-sm flex items-center justify-between">
                  <span>DEFAULT COIN REFUND</span>
                  <span className="text-[10px] text-[#9E6806] font-bold uppercase">Auto-Credited On Win (0 = None)</span>
                </label>
                <div className="relative">
                  <Coins className="w-5 h-5 text-[#C98A10] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={formData.defaultCoinRefund}
                    onChange={(e) => setFormData({ ...formData, defaultCoinRefund: e.target.value })}
                    placeholder="e.g. 5 (0 for no refund)"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-[#E8E8E8] border-3 border-[#373737] text-[#141210] font-mono font-bold text-base focus:outline-none focus:bg-white focus:border-[#3C8527]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3 py-2">
                <input
                  type="checkbox"
                  id="gameActive"
                  checked={formData.isActive}
                  onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                  className="w-4 h-4 cursor-pointer accent-[#3C8527]"
                />
                <label htmlFor="gameActive" className="text-xs font-bold text-[#141210] cursor-pointer">
                  Activate game immediately in competition rotation
                </label>
              </div>

              <div className="pt-2 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="mc-btn-stone text-center justify-center text-xs py-3"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  className="mc-btn-green text-center justify-center text-xs py-3 font-bold"
                >
                  {editingGame ? 'SAVE CHANGES' : 'CREATE GAME'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
