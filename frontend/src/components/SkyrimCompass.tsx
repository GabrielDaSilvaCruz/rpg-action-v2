import React, { useEffect, useMemo, useRef } from 'react';
import type { MapAnnotation, MiniatureData } from '../types/vtt';
import { inferAdventureStationKind } from '../utils/interactTargets';

export interface CompassTelemetry {
  x: number;
  z: number;
  /** Ângulo horizontal para onde a câmera olha em radianos (atan2(dirX, dirZ): 0 = +Z/Sul, PI = -Z/Norte). */
  lookYaw: number;
}

export type CompassMarkerKind =
  | 'portal'
  | 'merchant'
  | 'blacksmith'
  | 'campfire'
  | 'fishing'
  | 'mining'
  | 'enemy'
  | 'ally';

export interface CompassMarker {
  id: string;
  kind: CompassMarkerKind;
  label: string;
  x: number;
  z: number;
  maxRange: number;
}

const CARDINALS: ReadonlyArray<{ label: string; angle: number; major: boolean }> = [
  { label: 'N', angle: Math.PI, major: true },
  { label: 'NE', angle: (3 * Math.PI) / 4, major: false },
  { label: 'L', angle: Math.PI / 2, major: true },
  { label: 'SE', angle: Math.PI / 4, major: false },
  { label: 'S', angle: 0, major: true },
  { label: 'SO', angle: -Math.PI / 4, major: false },
  { label: 'O', angle: -Math.PI / 2, major: true },
  { label: 'NO', angle: -(3 * Math.PI) / 4, major: false },
];

/** Normaliza diferença angular em [-PI, PI]. */
export function normalizeAngleDiff(targetAngle: number, referenceAngle: number): number {
  let diff = targetAngle - referenceAngle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Calcula a posição horizontal normalizada [-1, 1] na bússola para um ponto do mundo.
 * No Three.js: lookDir = (sin(lookYaw), cos(lookYaw)); vetor direita = (-cos(lookYaw), sin(lookYaw)).
 * Retorna `null` quando fora do campo de visão da bússola (±halfFovRad).
 */
export function projectCompassOffset(
  playerX: number,
  playerZ: number,
  lookYaw: number,
  targetX: number,
  targetZ: number,
  halfFovRad = (Math.PI * 62) / 180
): { offset: number; dist: number } | null {
  const dx = targetX - playerX;
  const dz = targetZ - playerZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.35) return null;
  const targetYaw = Math.atan2(dx, dz);
  // Diferença positiva = à esquerda em atan2(x,z) quando olhando +Z; inverte para +1 = direita da tela!
  const rel = -normalizeAngleDiff(targetYaw, lookYaw);
  if (Math.abs(rel) > halfFovRad) return null;
  return { offset: rel / halfFovRad, dist };
}

export function extractCompassMarkers(
  miniatures: Record<string, MiniatureData> | undefined,
  annotations: Record<string, MapAnnotation> | undefined,
  activeSceneId: string,
  playerMiniId: string | null
): CompassMarker[] {
  const out: CompassMarker[] = [];
  const sceneOf = (sid?: string) => sid || 'scene-default';

  if (annotations) {
    for (const ann of Object.values(annotations)) {
      if (ann.kind !== 'portal') continue;
      out.push({
        id: `ann:${ann.id}`,
        kind: 'portal',
        label: ann.label || 'Portal',
        x: ann.x,
        z: ann.z,
        maxRange: 40,
      });
    }
  }

  if (miniatures) {
    for (const m of Object.values(miniatures)) {
      if (!m || m.id === playerMiniId) continue;
      if (sceneOf(m.sceneId) !== activeSceneId) continue;

      if (!m.isPropOnly) {
        if (m.dead || (typeof m.hp === 'number' && m.hp <= 0)) continue;
        if (m.sheet?.isMonster) {
          out.push({
            id: `m:${m.id}`,
            kind: 'enemy',
            label: m.name,
            x: m.x,
            z: m.z,
            maxRange: 14,
          });
          continue;
        }
        const vendorKind = inferAdventureStationKind(m);
        if (vendorKind === 'merchant' || vendorKind === 'blacksmith') {
          out.push({
            id: `v:${m.id}`,
            kind: vendorKind,
            label: m.name,
            x: m.x,
            z: m.z,
            maxRange: 28,
          });
        } else if (!m.aiControlled && m.ownerName !== '__GM__') {
          out.push({
            id: `a:${m.id}`,
            kind: 'ally',
            label: m.name,
            x: m.x,
            z: m.z,
            maxRange: 30,
          });
        }
        continue;
      }

      const st = inferAdventureStationKind(m);
      if (st === 'campfire' || st === 'fishing' || st === 'mining' || st === 'merchant' || st === 'blacksmith') {
        if (st === 'mining' && (m.adventureStation?.respawnsAt ?? 0) > Date.now()) continue;
        out.push({
          id: `p:${m.id}`,
          kind: st,
          label: m.name,
          x: m.x,
          z: m.z,
          maxRange: st === 'mining' ? 16 : 26,
        });
      }
    }
  }

  return out;
}

const MARKER_GLYPH: Record<CompassMarkerKind, { symbol: string; color: string }> = {
  portal: { symbol: '◈', color: '#7dd3fc' },
  merchant: { symbol: '◉', color: '#fbbf24' },
  blacksmith: { symbol: '⚒', color: '#fb923c' },
  campfire: { symbol: '▲', color: '#f97316' },
  fishing: { symbol: '≈', color: '#38bdf8' },
  mining: { symbol: '◆', color: '#cbd5e1' },
  enemy: { symbol: '●', color: '#f43f5e' },
  ally: { symbol: '★', color: '#34d399' },
};

interface SkyrimCompassProps {
  telemetryRef: React.MutableRefObject<CompassTelemetry>;
  miniatures?: Record<string, MiniatureData>;
  annotations?: Record<string, MapAnnotation>;
  activeSceneId: string;
  sceneName?: string;
  playerMiniId: string | null;
}

/**
 * Bússola horizontal estilo Skyrim / RuneScape: Dragonwilds.
 * Atualiza os nós DOM via requestAnimationFrame direto a partir de `telemetryRef`
 * (zero re-renderizações React durante corrida ou giro de câmera!).
 */
export const SkyrimCompass: React.FC<SkyrimCompassProps> = React.memo(function SkyrimCompass({
  telemetryRef,
  miniatures,
  annotations,
  activeSceneId,
  sceneName,
  playerMiniId,
}) {
  const markers = useMemo(
    () => extractCompassMarkers(miniatures, annotations, activeSceneId, playerMiniId),
    [miniatures, annotations, activeSceneId, playerMiniId]
  );

  const cardinalRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const markerRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const compassRootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const syncBottom = () => {
      const rect = compassRootRef.current?.getBoundingClientRect();
      if (rect && rect.height > 0) {
        root.style.setProperty('--hud-compass-bottom', `${Math.ceil(rect.bottom)}px`);
      }
    };
    syncBottom();
    const rafId = window.requestAnimationFrame(syncBottom);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncBottom) : null;
    if (ro && compassRootRef.current) ro.observe(compassRootRef.current);
    window.addEventListener('resize', syncBottom);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', syncBottom);
      root.style.removeProperty('--hud-compass-bottom');
    };
  }, [sceneName]);

  useEffect(() => {
    let rafId = 0;
    const HALF_FOV = (Math.PI * 62) / 180;
    const HALF_WIDTH_PX = 148;

    const update = () => {
      const { x, z, lookYaw } = telemetryRef.current;

      for (let i = 0; i < CARDINALS.length; i += 1) {
        const el = cardinalRefs.current[i];
        if (!el) continue;
        const rel = -normalizeAngleDiff(CARDINALS[i].angle, lookYaw);
        if (Math.abs(rel) > HALF_FOV) {
          el.style.opacity = '0';
        } else {
          const norm = rel / HALF_FOV;
          const fade = Math.max(0, 1 - Math.pow(Math.abs(norm), 2.4));
          el.style.transform = `translate3d(${(norm * HALF_WIDTH_PX).toFixed(1)}px, -50%, 0)`;
          el.style.opacity = (fade * (CARDINALS[i].major ? 0.96 : 0.62)).toFixed(2);
        }
      }

      for (let i = 0; i < markers.length; i += 1) {
        const el = markerRefs.current[i];
        if (!el) continue;
        const m = markers[i];
        const proj = projectCompassOffset(x, z, lookYaw, m.x, m.z, HALF_FOV);
        if (!proj || proj.dist > m.maxRange) {
          el.style.opacity = '0';
        } else {
          const edgeFade = Math.max(0, 1 - Math.pow(Math.abs(proj.offset), 2.8));
          const distScale = 0.8 + 0.35 * Math.max(0, 1 - proj.dist / m.maxRange);
          el.style.transform = `translate3d(${(proj.offset * HALF_WIDTH_PX).toFixed(1)}px, -50%, 0) scale(${distScale.toFixed(2)})`;
          el.style.opacity = (edgeFade * 0.95).toFixed(2);
        }
      }

      rafId = window.requestAnimationFrame(update);
    };

    rafId = window.requestAnimationFrame(update);
    return () => window.cancelAnimationFrame(rafId);
  }, [markers, telemetryRef]);

  return (
    <div
      ref={compassRootRef}
      className="dw-compass pointer-events-none fixed left-1/2 z-[44] -translate-x-1/2 flex flex-col items-center gap-0.5 select-none"
      aria-hidden="true"
    >
      <div className="relative h-7 w-[312px] max-w-[66vw] overflow-hidden rounded-full border border-[#d9be83]/30 bg-[#12100d]/80 backdrop-blur-md shadow-[0_8px_24px_rgba(0,0,0,0.55)]">
        {/* Linha central dourada sutil + mira central no topo */}
        <div className="absolute inset-x-4 top-1/2 h-px -translate-y-1/2 bg-gradient-to-r from-transparent via-[#d9be83]/25 to-transparent" />
        <div className="absolute left-1/2 top-0 h-1.5 w-0.5 -translate-x-1/2 bg-[#f5e2b5]/90" />

        {/* Pontos cardeais */}
        {CARDINALS.map((c, idx) => (
          <span
            key={c.label}
            ref={(el) => {
              cardinalRefs.current[idx] = el;
            }}
            style={{ opacity: 0 }}
            className={`absolute left-1/2 top-1/2 -ml-3 w-6 text-center font-display leading-none will-change-transform ${
              c.major
                ? 'text-[11px] font-bold tracking-[0.08em] text-[#f5e2b5]'
                : 'text-[9px] font-medium tracking-[0.06em] text-[#b8ad97]'
            }`}
          >
            {c.label}
          </span>
        ))}

        {/* Marcadores de pontos de interesse e perigos próximos */}
        {markers.map((m, idx) => {
          const style = MARKER_GLYPH[m.kind];
          return (
            <span
              key={m.id}
              ref={(el) => {
                markerRefs.current[idx] = el;
              }}
              style={{ opacity: 0, color: style.color }}
              title={m.label}
              className={`absolute left-1/2 top-1/2 -ml-2.5 w-5 text-center text-[11px] leading-none drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] will-change-transform ${
                m.kind === 'enemy' ? 'animate-pulse' : ''
              }`}
            >
              {style.symbol}
            </span>
          );
        })}
      </div>

      {sceneName && (
        <span className="font-display text-[9px] uppercase tracking-[0.18em] text-[#e5d4ae]/75 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
          {sceneName}
        </span>
      )}
    </div>
  );
});
