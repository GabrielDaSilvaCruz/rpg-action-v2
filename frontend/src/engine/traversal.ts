import { BASE_THICKNESS, ELEVATION_STEP, getTileSurfaceY, type TileCell, tileKey, type RoomState } from '../types/vtt';

export function openWater(state: Pick<RoomState,'tiles'> | null | undefined, x:number, z:number) {
  const cell = state?.tiles?.[tileKey(Math.round(x),Math.round(z))];
  return cell?.terrain === 'water' && cell.prop !== 'bridge';
}

export interface JumpState {
  jumpOffsetY?: number;
  jumpVelY?: number;
  jumpSupport?: number;
}

export function beginJump(body:JumpState) {
  if (body.jumpVelY || (body.jumpOffsetY ?? 0) > (body.jumpSupport ?? 0) + .001) return false;
  body.jumpVelY = 5.6;
  return true;
}

// The support is measured at the new horizontal position, so a short jump
// can end on the obstacle and walking off its edge starts a fall.
export function stepJump(body:JumpState, support:number, dt:number) {
  const y = body.jumpOffsetY ?? 0;
  const vel = body.jumpVelY ?? 0;
  body.jumpSupport = support;
  const t = Math.min(.08,dt);
  const next = y + vel*t - 7.5*t*t;
  if (next <= support && vel <= 0) {
    body.jumpVelY = 0;
    body.jumpOffsetY = support;
    return vel < 0;
  }
  body.jumpVelY = vel - 15*t;
  body.jumpOffsetY = Math.max(support,next);
  return false;
}

// Altura contínua exata para personagens (acompanha as rampas de areia/grama/neve
// criadas em rebuildTerrainSlopes em vez de pular em degrau no Math.round).
export const getCharacterGroundY = (state: Pick<RoomState,"tiles"> | null, gx: number, gz: number) => {
  if (!state) return BASE_THICKNESS;
  const rx = Math.round(gx);
  const rz = Math.round(gz);
  const tiles = state.tiles;
  const baseCell = tiles?.[tileKey(rx, rz)];
  const waterSink =
    baseCell?.terrain === 'water' && baseCell.prop !== 'bridge' ? -0.62 : 0;
  const baseY = getTileSurfaceY(baseCell) + waterSink;
  if (baseCell?.prop === 'bridge') return baseY;

  const h = 0.501;
  const landRun = 0.78;
  const waterRun = 0.88;
  let bestY = baseY;

  const getLowerSlope = (
    cell: TileCell,
    nx: number,
    nz: number
  ): { y: number; run: number } | null => {
    const nc = tiles?.[tileKey(nx, nz)];
    if (!nc || nc.terrain === 'void') return null;
    if (
      nc.terrain === 'water' &&
      nc.elevation <= cell.elevation &&
      cell.elevation - nc.elevation <= 1
    ) {
      return { y: nc.elevation * ELEVATION_STEP - 0.56, run: waterRun };
    }
    if (cell.elevation > 0 && nc.elevation === cell.elevation - 1) {
      return { y: nc.elevation * ELEVATION_STEP + BASE_THICKNESS, run: landRun };
    }
    return null;
  };

  for (let ox = -1; ox <= 1; ox += 1) {
    for (let oz = -1; oz <= 1; oz += 1) {
      const cell = tiles?.[tileKey(rx + ox, rz + oz)];
      if (!cell) continue;
      if (cell.terrain !== 'grass' && cell.terrain !== 'sand' && cell.terrain !== 'snow') {
        continue;
      }
      const yTop = cell.elevation * ELEVATION_STEP + BASE_THICKNESS;
      if (yTop <= bestY) continue;

      const dx = gx - cell.x;
      const dz = gz - cell.z;
      if (Math.abs(dx) <= h && Math.abs(dz) <= h) {
        if (yTop > bestY) bestY = yTop;
        continue;
      }

      const sE = dx > h ? getLowerSlope(cell, cell.x + 1, cell.z) : null;
      const sW = dx < -h ? getLowerSlope(cell, cell.x - 1, cell.z) : null;
      const sS = dz > h ? getLowerSlope(cell, cell.x, cell.z + 1) : null;
      const sN = dz < -h ? getLowerSlope(cell, cell.x, cell.z - 1) : null;

      // Rampas laterais (quads)
      if (sE && Math.abs(dz) <= h && dx <= h + sE.run) {
        const t = (dx - h) / sE.run;
        const sy = yTop + (sE.y - yTop) * t;
        if (sy > bestY) bestY = sy;
      } else if (sW && Math.abs(dz) <= h && dx >= -(h + sW.run)) {
        const t = (-h - dx) / sW.run;
        const sy = yTop + (sW.y - yTop) * t;
        if (sy > bestY) bestY = sy;
      } else if (sS && Math.abs(dx) <= h && dz <= h + sS.run) {
        const t = (dz - h) / sS.run;
        const sy = yTop + (sS.y - yTop) * t;
        if (sy > bestY) bestY = sy;
      } else if (sN && Math.abs(dx) <= h && dz >= -(h + sN.run)) {
        const t = (-h - dz) / sN.run;
        const sy = yTop + (sN.y - yTop) * t;
        if (sy > bestY) bestY = sy;
      }

      // Cantos externos (triângulos arredondados)
      if (sE && sS) {
        const u = (dx - h) / sE.run;
        const v = (dz - h) / sS.run;
        if (u >= 0 && v >= 0 && u + v <= 1) {
          const yc = Math.min(sE.y, sS.y);
          const sy = yTop + (yc - yTop) * (u + v);
          if (sy > bestY) bestY = sy;
        }
      }
      if (sS && sW) {
        const u = (-h - dx) / sW.run;
        const v = (dz - h) / sS.run;
        if (u >= 0 && v >= 0 && u + v <= 1) {
          const yc = Math.min(sS.y, sW.y);
          const sy = yTop + (yc - yTop) * (u + v);
          if (sy > bestY) bestY = sy;
        }
      }
      if (sW && sN) {
        const u = (-h - dx) / sW.run;
        const v = (-h - dz) / sN.run;
        if (u >= 0 && v >= 0 && u + v <= 1) {
          const yc = Math.min(sW.y, sN.y);
          const sy = yTop + (yc - yTop) * (u + v);
          if (sy > bestY) bestY = sy;
        }
      }
      if (sN && sE) {
        const u = (dx - h) / sE.run;
        const v = (-h - dz) / sN.run;
        if (u >= 0 && v >= 0 && u + v <= 1) {
          const yc = Math.min(sN.y, sE.y);
          const sy = yTop + (yc - yTop) * (u + v);
          if (sy > bestY) bestY = sy;
        }
      }
    }
  }

  return bestY;
};

// A casa de água também contém a parte seca da rampa. Só mergulhe
// depois de entrar na água, chegando ao nado completo perto do fundo.
export function swimWeight(state: Pick<RoomState,'tiles'> | null, x:number, z:number, waterY:number) {
  if (!openWater(state,x,z)) return 0;
  const depth = waterY - getCharacterGroundY(state,x,z);
  const t = Math.max(0, Math.min(1, (depth - .24) / .38));
  return t*t*(3-2*t);
}

// Reserva espaço para o corpo, a oscilação e o mergulho de fuga.
export function fishHasDepth(state: Pick<RoomState,'tiles'>, x:number, z:number, waterY:number) {
  return waterY - getCharacterGroundY(state,x,z) >= .42;
}
