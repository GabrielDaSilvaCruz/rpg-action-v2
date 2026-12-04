import React, { useMemo } from 'react';
import type { RoomState, TerrainKind } from '../types/vtt';
import {
  AiScenarioPlan,
  LEGACY_PROP_TO_CATALOG_ID,
  normalizeAiTerrain,
} from '../utils/aiScenario';
import { getEffectiveCatalog, getEffectiveCatalogItem } from '../utils/assetCatalog';

interface AiScenarioPreviewProps {
  plan: AiScenarioPlan;
  roomState: RoomState | null;
}

const TERRAIN_PALETTE: Record<TerrainKind, { base: string; alt: string; accent: string }> = {
  void: { base: '#121621', alt: '#161b28', accent: '#1e2536' },
  grass: { base: '#587842', alt: '#4e6c39', accent: '#6b8e4e' },
  cobble: { base: '#a69a86', alt: '#988b76', accent: '#bfb39e' },
  stone: { base: '#c6baa3', alt: '#b8ab93', accent: '#d6cbb6' },
  wood: { base: '#9e7448', alt: '#8f663c', accent: '#b38859' },
  sand: { base: '#d9c08c', alt: '#ccb17b', accent: '#e6d2a4' },
  snow: { base: '#dce7f2', alt: '#cddbe9', accent: '#eef5fc' },
  water: { base: '#2b6cb0', alt: '#245b96', accent: '#63b3ed' },
  lava: { base: '#c53030', alt: '#9b2c2c', accent: '#f6ad55' },
};

const ENV_LABELS: Record<string, string> = {
  sunny: '☀️ Dia Ensolarado',
  sunset: '🌅 Pôr do Sol',
  starry: '🌌 Noite Estrelada',
  sinister: '🌑 Noite Sinistra',
  fog: '🌫️ Neblina',
  snow: '❄️ Nevasca',
  volcano: '🌋 Vulcão',
  hurricane: '🌀 Furacão',
  'interior-wood': '🏠 Interior Madeira',
  'interior-mansion': '🏛️ Mansão',
  'interior-castle': '🏰 Interior Castelo',
};

function normalizeLookup(value: string): string {
  return value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function hash2d(x: number, z: number): number {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

export function stripAiJsonBlocks(content: string): string {
  let cleaned = content.replace(/```(?:json)?[\s\S]*?```/gi, '').trim();
  const lastBrace = cleaned.lastIndexOf('{');
  if (lastBrace >= 0) {
    const tail = cleaned.slice(lastBrace);
    if (/"(fills|objects|props|type)"\s*:/.test(tail) && tail.trim().endsWith('}')) {
      cleaned = cleaned.slice(0, lastBrace).trim();
    }
  }
  return cleaned;
}

type DrawObj = {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  rot: number;
  cat: string;
  label: string;
};

function drawTopDownObject(ctx: CanvasRenderingContext2D, obj: DrawObj, cellPx: number) {
  const cx = (obj.x + 0.5) * cellPx;
  const cz = (obj.z + 0.5) * cellPx;
  const rw = Math.max(0.85, obj.w) * cellPx;
  const rd = Math.max(0.85, obj.d) * cellPx;
  const key = obj.id.toLowerCase();

  ctx.save();
  ctx.translate(cx, cz);
  ctx.rotate(((obj.rot || 0) % 4) * (Math.PI / 2));

  // Sombra suave estilo battlemap 2D
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = Math.max(4, cellPx * 0.28);
  ctx.shadowOffsetX = cellPx * 0.1;
  ctx.shadowOffsetY = cellPx * 0.14;

  if (obj.cat === 'home') {
    const isCastle = key.includes('castel');
    if (isCastle) {
      // Castelo visto de cima com 4 torreões nos cantos e pátio interno
      ctx.fillStyle = '#78716c';
      ctx.strokeStyle = '#292524';
      ctx.lineWidth = 2;
      ctx.fillRect(-rw / 2, -rd / 2, rw, rd);
      ctx.strokeRect(-rw / 2, -rd / 2, rw, rd);

      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#a8a29e';
      ctx.fillRect(-rw * 0.34, -rd * 0.34, rw * 0.68, rd * 0.68);
      ctx.strokeRect(-rw * 0.34, -rd * 0.34, rw * 0.68, rd * 0.68);

      const tr = Math.max(6, Math.min(rw, rd) * 0.17);
      const corners = [
        [-rw / 2, -rd / 2],
        [rw / 2, -rd / 2],
        [-rw / 2, rd / 2],
        [rw / 2, rd / 2],
      ];
      for (const [tx, ty] of corners) {
        ctx.fillStyle = '#991b1b';
        ctx.strokeStyle = '#450a0a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(tx, ty, tr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(tx - tr * 0.2, ty - tr * 0.2, tr * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Casa medieval simples vista de cima (telhado duas águas + cumeeira + chaminé)
      const isCabin = key.includes('cabin') || key.includes('wood');
      ctx.fillStyle = isCabin ? '#7c4d25' : '#9a3412';
      ctx.strokeStyle = '#29150b';
      ctx.lineWidth = 2;
      ctx.fillRect(-rw / 2, -rd / 2, rw, rd);
      ctx.strokeRect(-rw / 2, -rd / 2, rw, rd);

      // Lado iluminado do telhado
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = isCabin ? '#966134' : '#b8431b';
      ctx.fillRect(-rw / 2 + 1.5, -rd / 2 + 1.5, rw - 3, rd / 2 - 1.5);

      // Linhas sutis de telhas
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 1;
      const rows = Math.max(3, Math.floor(rd / 7));
      for (let i = 1; i < rows; i += 1) {
        const y = -rd / 2 + (rd * i) / rows;
        ctx.beginPath();
        ctx.moveTo(-rw / 2 + 2, y);
        ctx.lineTo(rw / 2 - 2, y);
        ctx.stroke();
      }

      // Cumeeira central
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-rw / 2 + 2, 0);
      ctx.lineTo(rw / 2 - 2, 0);
      ctx.stroke();

      // Pequena chaminé de pedra
      const ch = Math.max(4, Math.min(rw, rd) * 0.14);
      ctx.fillStyle = '#57534e';
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 1;
      ctx.fillRect(rw * 0.18, -rd * 0.34, ch, ch);
      ctx.strokeRect(rw * 0.18, -rd * 0.34, ch, ch);
    }
  } else if (obj.cat === 'nature') {
    if (key.includes('tree') || key.includes('wood') || key.includes('stump')) {
      const r = Math.max(cellPx * 0.42, Math.min(rw, rd) * 0.48);
      if (key.includes('stump')) {
        ctx.fillStyle = '#78502e';
        ctx.strokeStyle = '#3b2412';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.65, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        // Copa de árvore estilizada com múltiplos lóbulos folhosos
        const lobes = 7;
        ctx.fillStyle = '#2d5a27';
        ctx.strokeStyle = '#163013';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < lobes; i += 1) {
          const ang = (i / lobes) * Math.PI * 2;
          const lr = r * (0.78 + (i % 2) * 0.18);
          const lx = Math.cos(ang) * lr * 0.42;
          const ly = Math.sin(ang) * lr * 0.42;
          ctx.moveTo(lx + r * 0.52, ly);
          ctx.arc(lx, ly, r * 0.52, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.stroke();

        ctx.shadowColor = 'transparent';
        ctx.fillStyle = '#48823c';
        ctx.beginPath();
        ctx.arc(-r * 0.14, -r * 0.14, r * 0.44, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#6aa84f';
        ctx.beginPath();
        ctx.arc(-r * 0.22, -r * 0.22, r * 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Rocha/pedra facetada
      const r = Math.max(cellPx * 0.35, Math.min(rw, rd) * 0.45);
      ctx.fillStyle = '#71717a';
      ctx.strokeStyle = '#27272a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-r * 0.85, -r * 0.2);
      ctx.lineTo(-r * 0.3, -r * 0.85);
      ctx.lineTo(r * 0.6, -r * 0.65);
      ctx.lineTo(r * 0.9, r * 0.15);
      ctx.lineTo(r * 0.3, r * 0.8);
      ctx.lineTo(-r * 0.6, r * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#a1a1aa';
      ctx.beginPath();
      ctx.arc(-r * 0.2, -r * 0.2, r * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (obj.cat === 'character' || obj.cat === 'monster') {
    const isMonster = obj.cat === 'monster';
    const r = Math.max(cellPx * 0.36, Math.min(rw, rd) * 0.4);

    // Anel tático do token
    ctx.fillStyle = isMonster ? '#7f1d1d' : '#0c4a6e';
    ctx.strokeStyle = isMonster ? '#f87171' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Silhueta simples de ombros + cabeça vista de cima
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = isMonster ? '#dc2626' : '#0284c7';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.08, r * 0.62, r * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isMonster ? '#fca5a5' : '#fde68a';
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, -r * 0.06, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (key.includes('bonfire') || key.includes('brazier') || key.includes('torch') || key.includes('lantern') || key.includes('candle')) {
    // Luz / Fogueira com brilho quente radial
    ctx.shadowColor = 'transparent';
    const glowR = cellPx * 1.15;
    const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, glowR);
    grad.addColorStop(0, 'rgba(255, 237, 160, 0.95)');
    grad.addColorStop(0.35, 'rgba(249, 115, 22, 0.55)');
    grad.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, glowR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(3, cellPx * 0.22), 0, Math.PI * 2);
    ctx.fill();
  } else if (key.includes('bed')) {
    // Cama com travesseiro e coberta
    ctx.fillStyle = '#78350f';
    ctx.strokeStyle = '#29150b';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-rw * 0.42, -rd * 0.45, rw * 0.84, rd * 0.9);
    ctx.strokeRect(-rw * 0.42, -rd * 0.45, rw * 0.84, rd * 0.9);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#f5f5f4';
    ctx.fillRect(-rw * 0.32, -rd * 0.38, rw * 0.64, rd * 0.22);
    ctx.fillStyle = '#b45309';
    ctx.fillRect(-rw * 0.34, -rd * 0.1, rw * 0.68, rd * 0.48);
  } else if (key.includes('table') || key.includes('console')) {
    // Mesa de madeira vista de cima
    ctx.fillStyle = '#854d0e';
    ctx.strokeStyle = '#422006';
    ctx.lineWidth = 1.6;
    ctx.fillRect(-rw * 0.44, -rd * 0.44, rw * 0.88, rd * 0.88);
    ctx.strokeRect(-rw * 0.44, -rd * 0.44, rw * 0.88, rd * 0.88);
  } else if (key.includes('wall') || key.includes('ruin') || key.includes('gate') || key.includes('arch')) {
    // Parede / muro / arco de pedra
    ctx.fillStyle = '#44403c';
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 1.6;
    ctx.fillRect(-rw * 0.5, -Math.max(4, rd * 0.32), rw, Math.max(8, rd * 0.64));
    ctx.strokeRect(-rw * 0.5, -Math.max(4, rd * 0.32), rw, Math.max(8, rd * 0.64));
    if (key.includes('door') || key.includes('arch') || key.includes('gate')) {
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#d6cbb6';
      ctx.fillRect(-rw * 0.18, -Math.max(4, rd * 0.34), rw * 0.36, Math.max(8, rd * 0.68));
    }
  } else if (key.includes('bridge')) {
    // Ponte de madeira com tábuas
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-rw * 0.48, -rd * 0.42, rw * 0.96, rd * 0.84);
    ctx.strokeRect(-rw * 0.48, -rd * 0.42, rw * 0.96, rd * 0.84);
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    const planks = Math.max(4, Math.floor(rw / 6));
    for (let i = 1; i < planks; i += 1) {
      const px = -rw * 0.48 + (rw * 0.96 * i) / planks;
      ctx.beginPath();
      ctx.moveTo(px, -rd * 0.42);
      ctx.lineTo(px, rd * 0.42);
      ctx.stroke();
    }
  } else if (key.includes('barrel') || key.includes('keg')) {
    const r = Math.max(3.5, cellPx * 0.28);
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#292524';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (key.includes('chest')) {
    ctx.fillStyle = '#a16207';
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-cellPx * 0.34, -cellPx * 0.24, cellPx * 0.68, cellPx * 0.48);
    ctx.strokeRect(-cellPx * 0.34, -cellPx * 0.24, cellPx * 0.68, cellPx * 0.48);
  } else {
    // Outro objeto / carroça / pilar / mobília
    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-rw * 0.38, -rd * 0.38, rw * 0.76, rd * 0.76);
    ctx.strokeRect(-rw * 0.38, -rd * 0.38, rw * 0.76, rd * 0.76);
  }

  ctx.restore();
}

export const AiScenarioPreview: React.FC<AiScenarioPreviewProps> = ({ plan, roomState }) => {
  const preview = useMemo(() => {
    const isPartial = plan.clear === false;
    const baseCols = Math.max(4, Math.min(32, roomState?.cols || 20));
    const baseRows = Math.max(4, Math.min(32, roomState?.rows || 20));
    const cols =
      !isPartial && typeof plan.cols === 'number' && plan.cols >= 4 && plan.cols <= 32
        ? Math.round(plan.cols)
        : baseCols;
    const rows =
      !isPartial && typeof plan.rows === 'number' && plan.rows >= 4 && plan.rows <= 32
        ? Math.round(plan.rows)
        : baseRows;

    const catalogList = getEffectiveCatalog();
    const resolveAsset = (rawId: string) => {
      const cleanId = rawId.replace(/^cat:/, '').trim();
      const direct = getEffectiveCatalogItem(cleanId);
      if (direct) return direct;
      const kebab = normalizeLookup(cleanId);
      const byKebab = getEffectiveCatalogItem(kebab);
      if (byKebab) return byKebab;
      return catalogList.find(
        (c) => normalizeLookup(c.title) === kebab || normalizeLookup(c.name) === kebab
      );
    };

    const grid: TerrainKind[][] = Array.from({ length: rows }, (_, z) =>
      Array.from({ length: cols }, (_, x) => {
        if (isPartial && roomState?.tiles?.[`${x},${z}`]) {
          return roomState.tiles[`${x},${z}`].terrain;
        }
        return 'void';
      })
    );
    const changedCells = new Set<string>();

    for (const fill of plan.fills || []) {
      const terrain = normalizeAiTerrain(fill.terrain);
      if (!terrain) continue;
      const x1 = Math.max(0, Math.min(cols - 1, Math.round(Math.min(fill.x1, fill.x2))));
      const x2 = Math.max(0, Math.min(cols - 1, Math.round(Math.max(fill.x1, fill.x2))));
      const z1 = Math.max(0, Math.min(rows - 1, Math.round(Math.min(fill.z1, fill.z2))));
      const z2 = Math.max(0, Math.min(rows - 1, Math.round(Math.max(fill.z1, fill.z2))));
      for (let z = z1; z <= z2; z += 1) {
        for (let x = x1; x <= x2; x += 1) {
          grid[z][x] = terrain;
          if (isPartial) changedCells.add(`${x},${z}`);
        }
      }
    }

    const legacyTranslated = (plan.props || [])
      .map((p) => {
        const mapped = LEGACY_PROP_TO_CATALOG_ID[String(p.prop || '').trim().toLowerCase()];
        return mapped ? { asset: mapped, x: p.x, z: p.z, rotation: p.rotation, name: undefined } : null;
      })
      .filter((x): x is { asset: string; x: number; z: number; rotation: number | undefined; name: undefined } => Boolean(x));

    const plannedObjects: DrawObj[] = [...(plan.objects || []), ...legacyTranslated].map((item) => {
      const catItem = resolveAsset(String(item.asset || ''));
      return {
        id: catItem?.id || String(item.asset || ''),
        x: Math.max(0, Math.min(cols - 1, Number(item.x) || 0)),
        z: Math.max(0, Math.min(rows - 1, Number(item.z) || 0)),
        w: catItem?.collisionWidth || catItem?.footprint || 1,
        d: catItem?.collisionDepth || catItem?.footprint || 1,
        rot: Number(item.rotation) || 0,
        cat: catItem?.category || 'dungeon',
        label: String(item.name || catItem?.title || item.asset || '').slice(0, 16),
      };
    });

    const homeCount = plannedObjects.filter((o) => o.cat === 'home').length;
    const natureCount = plannedObjects.filter((o) => o.cat === 'nature').length;
    const actorCount = plannedObjects.filter(
      (o) => o.cat === 'character' || o.cat === 'monster'
    ).length;
    const propCount = plannedObjects.length - homeCount - natureCount - actorCount;

    let dataUrl = '';
    if (typeof document !== 'undefined') {
      const cellPx = Math.max(18, Math.min(28, Math.floor(560 / Math.max(cols, rows))));
      const pad = 8;
      const wPx = cols * cellPx + pad * 2;
      const hPx = rows * cellPx + pad * 2;
      const canvas = document.createElement('canvas');
      canvas.width = wPx;
      canvas.height = hPx;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        // Moldura escura de battlemap
        ctx.fillStyle = '#0c0f16';
        ctx.fillRect(0, 0, wPx, hPx);

        ctx.save();
        ctx.translate(pad, pad);

        // 1. Terrenos texturizados estilo mapa ilustrado de RPG
        for (let z = 0; z < rows; z += 1) {
          for (let x = 0; x < cols; x += 1) {
            const terrain = grid[z][x];
            const pal = TERRAIN_PALETTE[terrain] || TERRAIN_PALETTE.void;
            const n = hash2d(x, z);
            ctx.fillStyle = n > 0.5 ? pal.base : pal.alt;
            ctx.fillRect(x * cellPx, z * cellPx, cellPx, cellPx);

            // Detalhes sutis por tipo de terreno
            if (terrain === 'grass' && n > 0.65) {
              ctx.fillStyle = pal.accent;
              ctx.fillRect(x * cellPx + cellPx * 0.25, z * cellPx + cellPx * 0.3, 2, 2);
              ctx.fillRect(x * cellPx + cellPx * 0.65, z * cellPx + cellPx * 0.6, 2, 2);
            } else if (terrain === 'water') {
              ctx.strokeStyle = 'rgba(191, 219, 254, 0.3)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(x * cellPx + 3, z * cellPx + cellPx * 0.5);
              ctx.quadraticCurveTo(
                x * cellPx + cellPx * 0.5,
                z * cellPx + cellPx * 0.35,
                x * cellPx + cellPx - 3,
                z * cellPx + cellPx * 0.5
              );
              ctx.stroke();
            } else if (terrain === 'wood') {
              ctx.strokeStyle = 'rgba(60, 32, 12, 0.28)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(x * cellPx, z * cellPx + cellPx * 0.5);
              ctx.lineTo(x * cellPx + cellPx, z * cellPx + cellPx * 0.5);
              ctx.stroke();
            } else if (terrain === 'lava' && n > 0.45) {
              ctx.fillStyle = pal.accent;
              ctx.fillRect(x * cellPx + cellPx * 0.2, z * cellPx + cellPx * 0.4, cellPx * 0.5, 2);
            }

            if (changedCells.has(`${x},${z}`)) {
              ctx.fillStyle = 'rgba(52, 211, 153, 0.2)';
              ctx.fillRect(x * cellPx, z * cellPx, cellPx, cellPx);
            }
          }
        }

        // 2. Grade arquitetônica suave
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
        ctx.lineWidth = 0.8;
        for (let x = 0; x <= cols; x += 1) {
          ctx.beginPath();
          ctx.moveTo(x * cellPx, 0);
          ctx.lineTo(x * cellPx, rows * cellPx);
          ctx.stroke();
        }
        for (let z = 0; z <= rows; z += 1) {
          ctx.beginPath();
          ctx.moveTo(0, z * cellPx);
          ctx.lineTo(cols * cellPx, z * cellPx);
          ctx.stroke();
        }

        // 3. Objetos já existentes (em edições parciais, desenhados ao fundo)
        if (isPartial && roomState?.miniatures) {
          ctx.save();
          ctx.globalAlpha = 0.45;
          for (const mini of Object.values(roomState.miniatures)) {
            const existingCat = getEffectiveCatalogItem((mini.assetId || '').replace(/^cat:/, ''));
            drawTopDownObject(
              ctx,
              {
                id: existingCat?.id || mini.name,
                x: mini.x,
                z: mini.z,
                w: mini.collisionWidth || mini.footprint || 1,
                d: mini.collisionDepth || mini.footprint || 1,
                rot: Math.round((mini.rotationY || 0) / (Math.PI / 2)),
                cat: existingCat?.category || (mini.isPropOnly ? 'dungeon' : 'character'),
                label: mini.name,
              },
              cellPx
            );
          }
          ctx.restore();
        }

        // 4. Desenha primeiro construções/muros/móveis, depois árvores, depois personagens/monstros por cima
        const layerOrder = (cat: string) =>
          cat === 'home' ? 1 : cat === 'dungeon' || cat === 'tavern' ? 2 : cat === 'nature' ? 3 : 4;
        const sortedObjects = [...plannedObjects].sort(
          (a, b) => layerOrder(a.cat) - layerOrder(b.cat)
        );
        for (const obj of sortedObjects) {
          drawTopDownObject(ctx, obj, cellPx);
        }

        // 5. Portais (anel arcano roxo)
        for (const portal of plan.portals || []) {
          const px = (Math.max(0, Math.min(cols - 1, Number(portal.x) || 0)) + 0.5) * cellPx;
          const pz = (Math.max(0, Math.min(rows - 1, Number(portal.z) || 0)) + 0.5) * cellPx;
          ctx.strokeStyle = '#c084fc';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(px, pz, cellPx * 0.48, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(168, 85, 247, 0.35)';
          ctx.fill();
        }

        // Borda externa do mapa
        ctx.strokeStyle = '#292524';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(0, 0, cols * cellPx, rows * cellPx);
        ctx.restore();

        dataUrl = canvas.toDataURL('image/png');
      }
    }

    return {
      dataUrl,
      cols,
      rows,
      isPartial,
      homeCount,
      natureCount,
      propCount,
      actorCount,
      portalCount: (plan.portals || []).length,
      envLabel: plan.environment ? ENV_LABELS[plan.environment] || plan.environment : null,
    };
  }, [plan, roomState]);

  return (
    <div className="mt-2 rounded-xl border border-emerald-500/35 bg-[#0c1018] p-2.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-bold text-emerald-300">
          🗺️ Prévia: {plan.name || (preview.isPartial ? 'Alteração no Mapa' : 'Novo Cenário')} ({preview.cols}×{preview.rows})
        </div>
        <span className="rounded-full bg-stone-800 px-2 py-0.5 text-[10px] text-stone-300">
          {preview.isPartial ? 'Edição parcial' : 'Cenário completo'}
        </span>
      </div>

      {preview.dataUrl && (
        <div className="flex justify-center rounded-lg border border-stone-800 bg-[#080b10] p-2">
          <img
            src={preview.dataUrl}
            alt={`Prévia do mapa ${plan.name || ''}`}
            className="max-h-72 w-auto rounded shadow-lg object-contain"
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-stone-300">
        {preview.envLabel && (
          <span className="rounded bg-stone-800/90 px-1.5 py-0.5">{preview.envLabel}</span>
        )}
        {preview.homeCount > 0 && (
          <span className="rounded bg-amber-950/70 border border-amber-500/40 px-1.5 py-0.5 text-amber-200">
            🏠 {preview.homeCount} {preview.homeCount === 1 ? 'construção' : 'construções'}
          </span>
        )}
        {preview.natureCount > 0 && (
          <span className="rounded bg-emerald-950/70 border border-emerald-500/40 px-1.5 py-0.5 text-emerald-200">
            🌲 {preview.natureCount} natureza
          </span>
        )}
        {preview.propCount > 0 && (
          <span className="rounded bg-orange-950/70 border border-orange-500/40 px-1.5 py-0.5 text-orange-200">
            🪑 {preview.propCount} objetos
          </span>
        )}
        {preview.actorCount > 0 && (
          <span className="rounded bg-sky-950/70 border border-sky-500/40 px-1.5 py-0.5 text-sky-200">
            ⚔️ {preview.actorCount} NPCs/monstros
          </span>
        )}
        {preview.portalCount > 0 && (
          <span className="rounded bg-purple-950/70 border border-purple-500/40 px-1.5 py-0.5 text-purple-200">
            🚪 {preview.portalCount} {preview.portalCount === 1 ? 'portal' : 'portais'}
          </span>
        )}
      </div>
    </div>
  );
};
