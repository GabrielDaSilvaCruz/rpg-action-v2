import type { RoomState } from './npc-ai/npc-ai.types';
import type { WildlifeTarget } from './archery';

// Stable slots shared by everyone in a scene. Never take an item name or a
// respawn key directly from the client.
export const wildlifeNames = {
  bird: ['Arara Rubra', 'Falcão do Vale', 'Gaivota da Baía', 'Tucano Solar',
    'Faisão Dourado', 'Azulão Celeste', 'Beija-flor de Jade', 'Fênix do Poente'],
  fish: ['Peixe da Baía', 'Truta Dourada', 'Salmão Ancestral', 'Carpa Koi',
    'Peixe-Lua', 'Peixe-Mandarim', 'Peixe-Leão', 'Betta Celeste'],
};

export function resolveWildlife(board: RoomState, target: WildlifeTarget, magic: boolean): WildlifeTarget | undefined {
  const { id, kind, x, y, z } = target;
  let hitY = y;
  const slot = Number(id.split(':')[1]);
  if (!Number.isInteger(slot) || slot < 0 || id !== `${kind}:${slot}`) return;
  const { cols, rows, tiles } = board;
  if (kind === 'bird') {
    if (!['sunny','sunset','fog','snow'].includes(String(board.environment || 'sunny'))) return;
    const anchors = Object.values(board.miniatures).filter(m =>
      /pássaro|passaro|bird/i.test([m.assetId,m.remoteUrl,m.name].join(' ')));
    if (slot >= Math.min(10,8+anchors.length)) return;
    const anchor = anchors[slot-8];
    const cx = anchor ? anchor.x : (cols-1)*(.28+(slot*.37)%.48);
    const cz = anchor ? anchor.z : (rows-1)*(.28+(slot*.53)%.48);
    const rx = anchor ? 2.5+slot%3*.9 : Math.min(4.5+slot%4*2,cols*.26);
    const rz = anchor ? 2.2+slot%2*.8 : Math.min(4+(slot+2)%4*1.8,rows*.26);
    const elevation = Number(tiles[`${Math.round(cx)},${Math.round(cz)}`]?.elevation) || 0;
    const height = elevation*.45 + (anchor ? 7.2+slot%3*1.1 : 6.2+slot%5*1.15);
    if (Math.abs(Math.hypot((x-cx)/rx,(z-cz)/rz)-1)>.06 || Math.abs(y-height)>.85) return;
  } else {
    if (slot >= 12) return;
    const water = (a: number,b: number) => tiles[`${a},${b}`]?.terrain === 'water' && tiles[`${a},${b}`].prop !== 'bridge';
    const pool: string[] = [], shore: string[] = [];
    // One shared water plane, even where the painted cells have different elevations.
    let waterY = Infinity;
    for (let a=0;a<cols;a++) for (let b=0;b<rows;b++) {
      const tile = tiles[`${a},${b}`];
      if (tile?.terrain !== 'water') continue;
      waterY = Math.min(waterY, (Number(tile.elevation)||0)*.45+(tile.prop === 'bridge' ? .28 : .06)+.032);
      if (tile.prop === 'bridge') continue;
      const cell = `${a},${b}`;
      pool.push(cell);
      if (!water(a-1,b)||!water(a+1,b)||!water(a,b-1)||!water(a,b+1)) shore.push(cell);
    }
    const count = Math.min(12,Math.ceil(pool.length/4));
    if (slot >= count || Math.abs(y-(waterY-.16-slot%3*.023))>.04) return;
    // A straight spell strikes the surface over the fish. A ballistic arrow
    // can descend through the water, so it keeps the underwater endpoint.
    if (magic) hitY = waterY;
    const cells = shore.length ? shore : pool;
    const cell = cells[Math.floor((slot+.5)*cells.length/count)];
    // Fish leave their spawn tile. Validate the uninterrupted swimming area,
    // never accepting a position across a bank or on the other side of a bridge.
    const [cx,cz] = cell.split(',').map(Number);
    const gx=Math.round(x), gz=Math.round(z);
    if (Math.abs(gx-cx)>2 || Math.abs(gz-cz)>2) return;
    for (let a=Math.min(cx,gx); a<=Math.max(cx,gx); a++) {
      for (let b=Math.min(cz,gz); b<=Math.max(cz,gz); b++) if (!water(a,b)) return;
    }
  }
  return { id, kind, x, y: hitY, z, name: wildlifeNames[kind][slot % wildlifeNames[kind].length] };
}
