import * as T from 'three';
import { Ornament } from './heroOrnaments';

// Local +Z points out of the face. Reuse this relief on the helm, bow and arrow.
export function skullRelief() {
  const bone = 0xf4dbac,
    shadow = 0x231a26,
    glow = 0x50ffc2;
  const item = new Ornament();
  item.add(new T.SphereGeometry(0.46, 12, 9).scale(1, 1.04, 0.7), bone, [0, 0.085, 0]);
  item.add(new T.DodecahedronGeometry(0.35).scale(0.88, 1, 0.72), bone, [0, -0.138, 0.055]);
  for (const s of [-1, 1]) {
    item.add(
      new T.SphereGeometry(0.167, 9, 6).scale(1, 0.79, 0.33),
      shadow,
      [0.183 * s, -0.027, 0.28],
      [0, s * 0.32, s * 0.31],
    );
    item.add(
      new T.OctahedronGeometry(0.074).scale(1, 0.56, 0.4),
      glow,
      [0.167 * s, -0.029, 0.335],
      [0, s * 0.32, s * 0.31],
    );
    item.add(
      new T.OctahedronGeometry(0.23).scale(1, 0.34, 0.33),
      bone,
      [0.195 * s, 0.119, 0.28],
      [0, s * 0.26, s * 0.31],
    );
    item.add(
      new T.OctahedronGeometry(0.135).scale(1, 0.65, 0.62),
      bone,
      [0.287 * s, -0.167, 0.186],
      [0, s * 0.26, s * 0.52],
    );
  }
  item.add(new T.ConeGeometry(0.078, 0.132, 3), shadow, [0, -0.186, 0.303]);
  for (let i = -2; i <= 2; i++) {
    item.add(new T.CylinderGeometry(0.05, 0.037, i % 2 ? 0.16 : 0.19, 6), bone, [
      i * 0.091,
      -0.356,
      0.22 - i * i * 0.014,
    ]);
  }
  return item.finish('Caveira', false)!;
}
