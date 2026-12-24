import type { MiniatureData, RoomState } from '../types/vtt';
import { getStackedSurfaceOffsetY } from './surfaceStacking';

interface PropGeometryProfile {
  /** Meia-largura real em X local (unidades de tile). */
  halfW: number;
  /** Meia-profundidade real em Z local (unidades de tile). */
  halfD: number;
  /** Se true, este móvel/adorno gruda automaticamente e gira de costas para a parede. */
  autoSnap: boolean;
  /** Se true, o objeto é um estandarte lateral (poste vertical no -X local, monta perpendicular). */
  isSideBracket?: boolean;
}

export function isWallOrStructureMini(mini: MiniatureData): boolean {
  if (!mini.isPropOnly) return false;
  const sig = `${mini.assetId || ''} ${mini.remoteUrl || ''}`.toLowerCase();
  return (
    /(wall_|wall-|house_|house-|door_round|chandelier|stairs|floor_|balcony|fence|arch)/.test(sig)
  );
}

function isModularWallMini(mini: MiniatureData): boolean {
  if (!mini.isPropOnly) return false;
  const sig = `${mini.assetId || ''} ${mini.remoteUrl || ''}`.toLowerCase();
  return (
    sig.includes('wall_plaster') ||
    sig.includes('wall_brick') ||
    sig.includes('q-home-wall-') ||
    sig.includes('q-dungeon-wall')
  );
}

/**
 * Dimensões reais (meia-largura X e meia-profundidade Z) para encostar rente à parede
 * sem folga e sem nunca atravessar a parede (nem nos cantos).
 */
function getPropGeometryProfile(mini: MiniatureData): PropGeometryProfile | null {
  if (!mini.isPropOnly || isWallOrStructureMini(mini)) return null;
  const sig = `${mini.assetId || ''} ${mini.remoteUrl || ''} ${mini.name || ''}`.toLowerCase();

  if (/(fireplace|lareira)/.test(sig)) {
    return { halfW: 0.66, halfD: 0.42, autoSnap: true };
  }
  if (/(brazier|braseiro)/.test(sig)) {
    return { halfW: 0.36, halfD: 0.36, autoSnap: false };
  }
  if (/(banner|estandarte)/.test(sig)) {
    return { halfW: 0.45, halfD: 0.08, autoSnap: true, isSideBracket: true };
  }
  if (/(bookcase|estante)/.test(sig)) {
    return { halfW: 0.40, halfD: 0.14, autoSnap: true };
  }
  if (/(cabinet|armário|armario|guarda-roupa)/.test(sig)) {
    return { halfW: 0.62, halfD: 0.18, autoSnap: true };
  }
  if (/(shelf_bottles|prateleira)/.test(sig)) {
    return { halfW: 0.56, halfD: 0.16, autoSnap: true };
  }
  if (/(bed|cama)/.test(sig)) {
    return { halfW: 0.79, halfD: 1.02, autoSnap: true };
  }
  if (/(weapon_stand|suporte de armas)/.test(sig)) {
    return { halfW: 0.56, halfD: 0.41, autoSnap: true };
  }
  if (/(barrel_holder|suporte de barril)/.test(sig)) {
    return { halfW: 0.56, halfD: 0.32, autoSnap: true };
  }
  if (/(workbench|bancada)/.test(sig)) {
    return { halfW: 1.01, halfD: 0.52, autoSnap: true };
  }
  if (/(chest|baú|bau)/.test(sig)) {
    return { halfW: 0.42, halfD: 0.34, autoSnap: true };
  }
  if (/(barrel|barril)/.test(sig)) {
    return { halfW: 0.37, halfD: 0.37, autoSnap: true };
  }
  if (/(crate|caixote)/.test(sig)) {
    return { halfW: 0.41, halfD: 0.43, autoSnap: true };
  }
  if (/(lantern_wall|sword_mount|lanterna de parede|espadas na parede)/.test(sig)) {
    return { halfW: 0.30, halfD: 0.14, autoSnap: true };
  }
  if (/(table|mesa)/.test(sig)) {
    return { halfW: 0.96, halfD: 0.48, autoSnap: false };
  }
  if (/(bench|banco)/.test(sig)) {
    return { halfW: 0.64, halfD: 0.28, autoSnap: false };
  }
  if (/(chair|cadeira)/.test(sig)) {
    return { halfW: 0.34, halfD: 0.34, autoSnap: false };
  }
  if (/(stool|banqueta|candlestick|candelabro)/.test(sig)) {
    return { halfW: 0.26, halfD: 0.26, autoSnap: false };
  }

  // Fallback seguro para qualquer outro objeto de cenário (nunca atravessa paredes!)
  const w = Math.max(0.5, mini.collisionWidth || mini.footprint || 1);
  const d = Math.max(0.5, mini.collisionDepth || mini.footprint || 1);
  return { halfW: w * 0.46, halfD: d * 0.46, autoSnap: false };
}

interface WallPlaneCandidate {
  axis: 'x' | 'z';
  wallCenter: number;
  faceCoord: number;
  normalSign: 1 | -1;
  spanMin: number;
  spanMax: number;
  isPerimeter: boolean;
}

/**
 * Gruda móveis/adornos de parede rente à face da parede mais próxima (virados para o lado certo)
 * e garante que NENHUM objeto atravesse paredes perimetrais, divisórias internas ou cantos.
 */
export function snapPropToNearestWall(
  state: Pick<RoomState, 'cols' | 'rows' | 'environment' | 'miniatures'>,
  mini: MiniatureData,
  x: number,
  z: number,
  currentRotationY?: number,
  opts?: { prevX?: number; prevZ?: number; onlyRotated?: boolean }
): { x: number; z: number; rotationY: number; snapped: boolean } {
  const baseRot = typeof currentRotationY === 'number' ? currentRotationY : mini.rotationY || 0;
  const profile = getPropGeometryProfile(mini);
  if (!profile) {
    return { x, z, rotationY: baseRot, snapped: false };
  }

  const refX = typeof opts?.prevX === 'number' ? opts.prevX : x;
  const refZ = typeof opts?.prevZ === 'number' ? opts.prevZ : z;
  const env = state.environment || '';
  const isInterior = env.startsWith('interior-');
  const cols = state.cols || 18;
  const rows = state.rows || 14;
  const wallHalfThick = 0.21;

  // Limites internos das 4 paredes perimetrais de uma casa
  const innerMinX = -0.08;
  const innerMaxX = cols - 0.92;
  const innerMinZ = -0.08;
  const innerMaxZ = rows - 0.92;

  const candidates: WallPlaneCandidate[] = [];

  if (isInterior) {
    candidates.push(
      {
        axis: 'z',
        wallCenter: -0.3,
        faceCoord: innerMinZ,
        normalSign: 1,
        spanMin: -0.5,
        spanMax: cols - 0.5,
        isPerimeter: true,
      },
      {
        axis: 'z',
        wallCenter: rows - 0.7,
        faceCoord: innerMaxZ,
        normalSign: -1,
        spanMin: -0.5,
        spanMax: cols - 0.5,
        isPerimeter: true,
      },
      {
        axis: 'x',
        wallCenter: -0.3,
        faceCoord: innerMinX,
        normalSign: 1,
        spanMin: -0.5,
        spanMax: rows - 0.5,
        isPerimeter: true,
      },
      {
        axis: 'x',
        wallCenter: cols - 0.7,
        faceCoord: innerMaxX,
        normalSign: -1,
        spanMin: -0.5,
        spanMax: rows - 0.5,
        isPerimeter: true,
      }
    );
  }

  // Paredes modulares 3D (divisórias internas e paredes avulsas)
  interface ModularWallBox {
    axis: 'x' | 'z';
    wallCoord: number;
    spanMin: number;
    spanMax: number;
  }
  const internalWalls: ModularWallBox[] = [];

  for (const other of Object.values(state.miniatures || {})) {
    if (other.id === mini.id || !isModularWallMini(other)) continue;
    const rot = Number.isFinite(other.rotationY) ? other.rotationY : 0;
    const isAlongZ = Math.abs(Math.sin(rot)) > 0.7;
    if (isAlongZ) {
      // Ignora paredes que já pertencem ao perímetro externo de um interior (evita colar do lado de fora!)
      const isOuter = isInterior && (other.x < 0.25 || other.x > cols - 1.25);
      if (isOuter) continue;
      const sideSign: 1 | -1 = refX >= other.x ? 1 : -1;
      candidates.push({
        axis: 'x',
        wallCenter: other.x,
        faceCoord: other.x + sideSign * wallHalfThick,
        normalSign: sideSign,
        spanMin: other.z - 1.02,
        spanMax: other.z + 1.02,
        isPerimeter: false,
      });
      internalWalls.push({
        axis: 'x',
        wallCoord: other.x,
        spanMin: other.z - 1.02,
        spanMax: other.z + 1.02,
      });
    } else {
      const isOuter = isInterior && (other.z < 0.25 || other.z > rows - 1.25);
      if (isOuter) continue;
      const sideSign: 1 | -1 = refZ >= other.z ? 1 : -1;
      candidates.push({
        axis: 'z',
        wallCenter: other.z,
        faceCoord: other.z + sideSign * wallHalfThick,
        normalSign: sideSign,
        spanMin: other.x - 1.02,
        spanMax: other.x + 1.02,
        isPerimeter: false,
      });
      internalWalls.push({
        axis: 'z',
        wallCoord: other.z,
        spanMin: other.x - 1.02,
        spanMax: other.x + 1.02,
      });
    }
  }

  let nextX = x;
  let nextZ = z;
  let nextRot = baseRot;
  let snapped = false;

  // Passo 1: Auto-snap para móveis/adornos de parede (somente ao mover/colocar no chão, não sobre mesas nem ao girar)
  const isRestingOnSurface = getStackedSurfaceOffsetY(state, mini, nextX, nextZ) > 0.05;
  if (profile.autoSnap && !opts?.onlyRotated && !isRestingOnSurface) {
    const snapDepth = profile.isSideBracket ? 0.34 : profile.halfD;
    const MAX_SNAP_DIST = 0.85;
    let best: WallPlaneCandidate | null = null;
    let bestDist = Infinity;

    for (const c of candidates) {
      const parallelCoord = c.axis === 'x' ? nextZ : nextX;
      if (parallelCoord < c.spanMin || parallelCoord > c.spanMax) continue;
      const perpCoord = c.axis === 'x' ? nextX : nextZ;
      const idealCoord = c.faceCoord + c.normalSign * snapDepth;
      // Também captura se o usuário tentou arrastar para DENTRO da parede
      const distToIdeal = Math.abs(perpCoord - idealCoord);
      const pushedIntoWall = (perpCoord - idealCoord) * c.normalSign < 0;
      const dist = pushedIntoWall ? 0 : distToIdeal;
      if (dist <= MAX_SNAP_DIST && dist < bestDist) {
        bestDist = dist;
        best = c;
      }
    }

    if (best) {
      const snappedCoord = best.faceCoord + best.normalSign * snapDepth;
      if (best.axis === 'x') nextX = snappedCoord;
      else nextZ = snappedCoord;

      if (profile.isSideBracket) {
        if (best.axis === 'z' && best.normalSign === 1) nextRot = -Math.PI / 2;
        else if (best.axis === 'z' && best.normalSign === -1) nextRot = Math.PI / 2;
        else if (best.axis === 'x' && best.normalSign === 1) nextRot = 0;
        else nextRot = Math.PI;
      } else {
        if (best.axis === 'z' && best.normalSign === 1) nextRot = 0;
        else if (best.axis === 'z' && best.normalSign === -1) nextRot = Math.PI;
        else if (best.axis === 'x' && best.normalSign === 1) nextRot = Math.PI / 2;
        else nextRot = -Math.PI / 2;
      }
      snapped = true;
    }
  }

  // Passo 2: Trava universal anti-atravessamento contra TODAS as paredes e cantos!
  // (exceto suporte lateral do estandarte, cujo poste propositalmente encaixa na parede)
  if (!profile.isSideBracket) {
    const absCos = Math.abs(Math.cos(nextRot));
    const absSin = Math.abs(Math.sin(nextRot));
    const rotHalfX = absCos * profile.halfW + absSin * profile.halfD;
    const rotHalfZ = absSin * profile.halfW + absCos * profile.halfD;

    // 2a) Trava rígida dentro das 4 paredes externas do interior (nunca vaza nem em cantos!)
    if (isInterior) {
      const clampedX = Math.max(innerMinX + rotHalfX, Math.min(innerMaxX - rotHalfX, nextX));
      const clampedZ = Math.max(innerMinZ + rotHalfZ, Math.min(innerMaxZ - rotHalfZ, nextZ));
      if (clampedX !== nextX || clampedZ !== nextZ) {
        nextX = clampedX;
        nextZ = clampedZ;
        snapped = true;
      }
    }

    // 2b) Empurra para fora de qualquer divisória interna / parede modular 3D sem atravessar
    for (const wall of internalWalls) {
      if (wall.axis === 'x') {
        // Verifica se a caixa do objeto sobrepõe o trecho Z da parede
        if (nextZ + rotHalfZ <= wall.spanMin || nextZ - rotHalfZ >= wall.spanMax) continue;
        const minClear = wallHalfThick + rotHalfX;
        const sideSign: 1 | -1 = refX >= wall.wallCoord ? 1 : -1;
        const signedDist = (nextX - wall.wallCoord) * sideSign;
        if (signedDist < minClear) {
          nextX = wall.wallCoord + sideSign * minClear;
          snapped = true;
        }
      } else {
        if (nextX + rotHalfX <= wall.spanMin || nextX - rotHalfX >= wall.spanMax) continue;
        const minClear = wallHalfThick + rotHalfZ;
        const sideSign: 1 | -1 = refZ >= wall.wallCoord ? 1 : -1;
        const signedDist = (nextZ - wall.wallCoord) * sideSign;
        if (signedDist < minClear) {
          nextZ = wall.wallCoord + sideSign * minClear;
          snapped = true;
        }
      }
    }

    // 2c) Re-valida perímetro externo após empurrar de divisória interna (canto T-junction)
    if (isInterior) {
      nextX = Math.max(innerMinX + rotHalfX, Math.min(innerMaxX - rotHalfX, nextX));
      nextZ = Math.max(innerMinZ + rotHalfZ, Math.min(innerMaxZ - rotHalfZ, nextZ));
    }
  }

  return {
    x: Number(nextX.toFixed(3)),
    z: Number(nextZ.toFixed(3)),
    rotationY: nextRot,
    snapped,
  };
}
