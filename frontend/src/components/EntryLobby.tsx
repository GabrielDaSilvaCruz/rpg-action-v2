import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { Crown, Shield, ArrowRight, Cloud, LogOut, FolderOpen } from 'lucide-react';
import { Role } from '../types/vtt';
import { getSavedPlayerProfile, savePlayerProfile } from '../utils/cookieStorage';

interface EntryLobbyProps {
  initialRoomId: string;
  firebaseUser: User | null;
  savedRooms: { roomId: string; presetName: string; gmName: string }[];
  onGoogleSignOut: () => void;
  onRoleChange?: (role: Role) => void;
  onEnter: (config: {
    name: string;
    roomId: string;
    role: Role;
    color: string;
    loadFromCloud?: boolean;
  }) => void;
}

const USER_COLORS = ['#d97706', '#0ea5e9', '#10b981', '#e11d48', '#8b5cf6'];

export const EntryLobby: React.FC<EntryLobbyProps> = ({
  initialRoomId,
  firebaseUser,
  savedRooms,
  onGoogleSignOut,
  onRoleChange,
  onEnter,
}) => {
  const [savedProfile] = useState(() => (typeof window !== 'undefined' ? getSavedPlayerProfile() : null));
  const [name, setName] = useState(() => savedProfile?.name || 'Mestre Eldrin');
  const [roomId, setRoomId] = useState(() => initialRoomId || savedProfile?.roomId || 'MESA-01');
  const [role, setRole] = useState<Role>(() => savedProfile?.role || 'gm');
  const [color, setColor] = useState(() => savedProfile?.color || USER_COLORS[0]);

  React.useEffect(() => {
    if (savedProfile) {
      onRoleChange?.(savedProfile.role);
    }
  }, []);

  const handleRoleSelect = (nextRole: Role) => {
    setRole(nextRole);
    onRoleChange?.(nextRole);
    if (nextRole === 'gm' && name === 'Aventureiro') {
      setName('Mestre Eldrin');
    } else if (nextRole === 'player' && name === 'Mestre Eldrin') {
      setName(savedProfile?.role === 'player' && savedProfile?.name ? savedProfile.name : 'Aventureiro');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = name.trim() || (role === 'gm' ? 'Mestre Eldrin' : 'Aventureiro');
    const finalRoom = roomId.trim().toUpperCase() || 'MESA-01';

    // Salva perfil em cookies e storage
    savePlayerProfile({
      name: finalName,
      role,
      color,
      roomId: finalRoom,
    });

    onEnter({
      name: finalName,
      roomId: finalRoom,
      role,
      color,
      loadFromCloud: role === 'gm' && Boolean(firebaseUser?.emailVerified),
    });
  };

  return (
    <div className="fixed inset-0 z-30 flex flex-col justify-between gap-4 overflow-y-auto p-4 sm:p-6 md:p-10 pointer-events-none">
      {/* Subtle dark warm vignette matching Rafael's atmospheric castelo overlay */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(16,23,22,0.92) 0%, rgba(18,26,27,0.62) 45%, rgba(11,18,23,0.16) 100%), radial-gradient(ellipse at 24% 48%, rgba(138,112,67,0.14), transparent 56%)',
        }}
      />

      {/* Top Brand Lockup */}
      <div className="relative z-10 flex items-center gap-3.5 pointer-events-auto max-w-fit pb-3 border-b border-[#c4a363]/30">
        <div className="rafael-seal w-12 h-12 md:w-14 md:h-14 p-1 shrink-0">
          <img
            src="/logo.png"
            alt="RPG Ação Logo"
            className="w-full h-full object-cover rounded-full"
          />
        </div>
        <div>
          <p className="text-[10px] tracking-[0.23em] uppercase text-[#bda36c] mb-1">
            ✧ Crônicas &amp; Tabuleiro 3D
          </p>
          <h1
            className="font-display text-2xl md:text-3xl font-medium tracking-[0.06em] text-[#e8d7ad] leading-none"
            style={{ textShadow: '0 2px 16px rgba(5,8,8,0.7)' }}
          >
            RPG Ação
          </h1>
          <p className="text-xs text-[#c1b9a6] mt-1 tracking-[0.025em]">
            Mapas 3D · Dados físicos · Fichas &amp; Memórias na Nuvem
          </p>
        </div>
      </div>

      {/* Left-aligned Dragonwilds Smoked-Glass Panel leaving live 3D world visible */}
      <form
        onSubmit={handleSubmit}
        className="dw-modal relative z-10 w-full max-w-md p-5 sm:p-6 md:p-7 pointer-events-auto"
      >
        <div className="flex items-center gap-3.5 mb-5 pb-3.5 border-b border-[#d9be83]/25">
          <div className="dw-seal w-11 h-11 p-0.5 shrink-0">
            <img
              src="/logo.png"
              alt="RPG Logo"
              className="w-full h-full rounded-full object-cover"
            />
          </div>
          <div>
            <p className="text-[10px] tracking-[0.22em] uppercase text-[#c8b282] mb-0.5">
              PORTÃO DA JORNADA
            </p>
            <h2 className="font-display text-xl font-semibold uppercase tracking-[0.08em] text-[#f5e5be] leading-tight">
              Entrar na Mesa
            </h2>
          </div>
        </div>

        {/* Role Selector (estilo abas Dragonwilds) */}
        <div className="grid grid-cols-2 gap-2.5 mb-4">
          <button
            type="button"
            onClick={() => handleRoleSelect('gm')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded border font-display text-xs uppercase tracking-[0.1em] transition-all whitespace-nowrap cursor-pointer ${
              role === 'gm'
                ? 'dw-row-active text-[#fff3d2] font-semibold'
                : 'border-[#d9be83]/22 bg-white/[0.025] text-[#c5b99c] hover:border-[#d9be83]/55 hover:text-[#f5e5be]'
            }`}
          >
            <Crown className="w-3.5 h-3.5 shrink-0 text-[#e8cf94]" />
            <span>Mestre</span>
          </button>
          <button
            type="button"
            onClick={() => handleRoleSelect('player')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded border font-display text-xs uppercase tracking-[0.1em] transition-all whitespace-nowrap cursor-pointer ${
              role === 'player'
                ? 'dw-row-active text-[#fff3d2] font-semibold'
                : 'border-[#d9be83]/22 bg-white/[0.025] text-[#c5b99c] hover:border-[#d9be83]/55 hover:text-[#f5e5be]'
            }`}
          >
            <Shield className="w-3.5 h-3.5 shrink-0 text-[#e8cf94]" />
            <span>Jogador</span>
          </button>
        </div>

        <p className="text-xs text-[#c0b49a] mb-4 leading-relaxed">
          {role === 'gm'
            ? 'Modo Mestre: construa o cenário do zero ou escolha modelos prontos, adicione monstros, personagens extras e controle a trilha sonora.'
            : 'Modo Jogador: adicione seu personagem, preencha sua ficha, role dados 3D e explore os reinos em tempo real.'}
        </p>

        <div className="space-y-3 mb-5">
          <div>
            <label className="block text-[10px] uppercase tracking-[0.18em] text-[#bda36c] mb-1.5">
              Seu Nome
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={28}
              placeholder="Ex: Mestre Eldrin"
              className="rafael-input w-full px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] uppercase tracking-[0.18em] text-[#bda36c] mb-1.5">
                Código da Sala
              </label>
              <input
                type="text"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value.toUpperCase())}
                maxLength={16}
                placeholder="MESA-01"
                className="rafael-input w-full px-3 py-2 text-sm font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-[0.18em] text-[#bda36c] mb-1.5">
                Cor do Selo
              </label>
              <div className="flex items-center gap-2 h-[38px]">
                {USER_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    aria-label={`Cor ${c}`}
                    className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                      color === c ? 'border-[#f0cf82] scale-110 shadow-[0_0_10px_rgba(240,207,130,0.5)]' : 'border-[#92794e]/50 opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        <button
          type="submit"
          className="dw-btn-primary w-full flex items-center justify-center gap-2 py-3 px-4 text-xs cursor-pointer"
        >
          <span>Entrar na Mesa</span>
          <ArrowRight className="w-4 h-4" />
        </button>

        {/* Cloud DB (Firebase Firestore) Account & Saved Campaigns */}
        {firebaseUser && (
          <div className="mt-4 pt-3.5 border-t border-stone-800/80">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 text-emerald-300 truncate">
                  <Cloud className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    Nuvem: {firebaseUser.displayName || firebaseUser.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onGoogleSignOut}
                  className="flex items-center gap-1 px-2 py-0.5 text-[11px] bg-[#191f2a] hover:bg-stone-800 border border-stone-700 rounded text-stone-300 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Sair</span>
                </button>
              </div>
              {savedRooms.length > 0 && (
                <div className="space-y-1">
                  <span className="text-[11px] text-stone-400">
                    Suas mesas salvas no banco:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {savedRooms.slice(0, 4).map((sr) => (
                      <button
                        key={sr.roomId}
                        type="button"
                        onClick={() =>
                          onEnter({
                            name: name.trim() || 'Mestre Eldrin',
                            roomId: sr.roomId,
                            role: 'gm',
                            color,
                            loadFromCloud: true,
                          })
                        }
                        className="flex items-center gap-1 px-2 py-1 text-[11px] font-mono-tabular bg-[#191f2a] hover:bg-amber-600/20 border border-stone-700 hover:border-amber-500/60 rounded text-amber-300 cursor-pointer"
                      >
                        <FolderOpen className="w-3 h-3" />
                        <span>{sr.roomId}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </form>

      {/* Barra inferior de atalhos estilo Dragonwilds */}
      <div className="relative z-10 flex flex-wrap items-center gap-3 text-[11px] text-[#cfc3aa]/85 pointer-events-none">
        <span className="inline-flex items-center gap-1.5"><span className="dw-kbd">WASD</span> Mover</span>
        <span className="inline-flex items-center gap-1.5"><span className="dw-kbd">R</span> Girar</span>
        <span className="inline-flex items-center gap-1.5"><span className="dw-kbd">Scroll</span> Zoom</span>
        <span className="opacity-75">Arraste para orbitar a câmera</span>
      </div>
    </div>
  );
};

