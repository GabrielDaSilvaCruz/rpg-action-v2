import * as THREE from 'three';
import { GATHER, rockStage } from '../utils/gathering';
import type { AdventureStationData } from '../types/vtt';

const scales = [1, 0.88, 0.74, 0.59, 0.43, 0];

// Projeta os ramos na própria malha uma vez, inclusive no topo e na face oposta.
function makeCracks(root: THREE.Object3D, material: THREE.Material) {
  const cracks = new THREE.Group();
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(root, true);
  if (box.isEmpty()) return cracks;
  const center = box.getCenter(new THREE.Vector3());
  const radius = box.getSize(new THREE.Vector3()).length();
  const ray = new THREE.Raycaster();
  const offset = new THREE.Vector3();
  const source = new THREE.Vector3();
  const inverse = root.matrixWorld.clone().invert();
  const paths = [
    [[0, 1.46], [0.12, 1.05], [-0.13, 0.68], [0.03, 0.35], [-0.09, 0.1]],
    [[-0.13, 0.68], [0.25, 0.57], [0.47, 0.27], [0.68, 0.35]],
    [[0.03, 0.35], [-0.27, 0.2], [-0.46, 0.24], [-0.69, -0.12]],
    [[-0.09, 0.1], [0.07, -0.12], [-0.11, -0.42], [0.07, -0.74]],
  ];
  for (let side = 0; side < 4; side++) {
    paths.forEach((path, index) => {
      const points: THREE.Vector3[] = [];
      for (let j = 0; j < path.length - 1; j++) {
        const [az, el] = path[j];
        const [nextAz, nextEl] = path[j + 1];
        for (let step = j ? 1 : 0; step <= 3; step++) {
          const angle = Math.PI * side / 2 + THREE.MathUtils.lerp(az, nextAz, step / 3) * (side % 2 ? 1 : -1);
          const height = THREE.MathUtils.lerp(el, nextEl, step / 3);
          offset.setFromSphericalCoords(1, Math.PI / 2 - height, angle);
          source.copy(center).addScaledVector(offset, radius);
          ray.set(source, offset.negate());
          const hit = ray.intersectObject(root, true)[0];
          if (hit) points.push(hit.point.addScaledVector(offset, -radius * 0.002).applyMatrix4(inverse));
        }
      }
      if (points.length < 2) return;
      const path3d = new THREE.CatmullRomCurve3(points);
      const width = (index === 0 ? 0.006 : 0.004) * radius / root.scale.x;
      const crack = new THREE.Mesh(new THREE.TubeGeometry(path3d, points.length * 2, width, 4), material);
      crack.userData.crackStage = index + 1;
      crack.raycast = () => {};
      cracks.add(crack);
    });
  }
  return cracks;
}

export function disposeRockCracks(root: THREE.Object3D | undefined) {
  const cracks = root?.userData.__miningCracks as THREE.Group | undefined;
  if (!root || !cracks) return;
  for (const crack of cracks.children) (crack as THREE.Mesh).geometry.dispose();
  cracks.removeFromParent();
  delete root.userData.__miningCracks;
}

export function syncMiningRock(root: THREE.Object3D, station: AdventureStationData, material: THREE.Material, dt: number) {
  const stage = rockStage(station, Date.now());
  const state = root.userData;
  const base = state.__miningBaseScale ??= root.scale.clone();
  const changed = stage !== state.__miningStage;
  const intact = stage === 0;
  const broken = stage === GATHER.hits;
  if (changed) {
    root.visible = !broken;
    if (!intact && !broken && !state.__miningCracks) {
      state.__miningCracks = makeCracks(root, material);
      root.add(state.__miningCracks);
    }
    for (const branch of state.__miningCracks?.children ?? []) {
      branch.visible = branch.userData.crackStage <= stage;
    }
    state.__miningStage = stage;
  }
  const desired = broken ? 1 : scales[stage];
  const fraction = broken || intact ? 1 : THREE.MathUtils.damp(root.scale.x / base.x, desired, 16, dt);
  root.scale.copy(base).multiplyScalar(fraction);
  for (const child of root.parent?.children ?? []) {
    if (!child.userData.isShadow && !child.userData.isHitbox) continue;
    const original = child.userData.__miningBaseScale ??= child.scale.clone();
    child.scale.copy(original).multiplyScalar(fraction);
    child.visible = !broken;
  }
  return changed;
}
