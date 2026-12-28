import * as T from 'three';
import type { Ornament } from './heroOrnaments';
type Point = [number, number, number];
export type Palette = { cloth: number; lining: number; metal: number; stone: number };
// A grid with explicit edge rows keeps the piping and folds on the same surface.
export function surface(cols: number, rows: number, point: (u: number, row: number) => [Point, number, number]) {
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const rgb = new T.Color();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const [p, color, shade] = point(i / cols, j);
      vertices.push(...p);
      rgb.setHex(color).multiplyScalar(shade);
      colors.push(rgb.r, rgb.g, rgb.b);
      const k = j * (cols + 1) + i;
      if (i && j) indices.push(k - cols - 2, k - 1, k, k, k - cols - 1, k - cols - 2);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function jewel(item: Ornament, pos: Point, size: number, { metal, stone }: Palette) {
  const [x, y, z] = pos;
  item.add(new T.OctahedronGeometry(size).scale(0.78, 1.2, 0.45), metal, pos);
  item.add(new T.OctahedronGeometry(size).scale(0.55, 0.88, 0.4), stone, [x, y, z + size * 0.23]);
  item.add(new T.OctahedronGeometry(size).scale(0.11, 0.32, 0.08), 0xfffdea, [
    x - size * 0.12,
    y + size * 0.15,
    z + size * 0.52,
  ]);
}
