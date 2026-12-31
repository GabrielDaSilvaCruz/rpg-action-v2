import * as T from 'three';
import { GATHER, rockStage } from '../utils/gathering';
import type { AdventureStationData } from '../types/vtt';
import { chipRock } from './rockFracture';
import type { createRockDebris } from './rockDebris';

type State = {
  original: Map<T.Mesh,T.BufferGeometry>;
  cracks?: T.Mesh;
  stage: number;
  angles: number[];
};
const rocks = new WeakMap<T.Object3D, State>();
const up = new T.Vector3(0,1,0);

// The tool and the fracture share one target, adjusted to the remaining face.
export function miningContact(root: T.Object3D, angle: number, step = rocks.get(root)?.stage ?? 0) {
  root.updateWorldMatrix(true,true);
  const box = new T.Box3().setFromObject(root,true);
  if (box.isEmpty()) return;
  const center = box.getCenter(new T.Vector3());
  const radius = box.getSize(new T.Vector3()).length() * .5;
  const azimuth = angle + ([0,-.63,.62,-.16,0][step] ?? 0);
  const normal = new T.Vector3(Math.sin(azimuth), [.89,.72,.86,1.52,.83][step] ?? .7, Math.cos(azimuth)).normalize();
  const from = center.clone().addScaledVector(normal, 2*radius);
  const ray = new T.Raycaster(from,normal.clone().negate());
  const impact = ray.intersectObject(root,true).find(hit => hit.object instanceof T.Mesh)?.point ?? center.clone();
  return { box, center, radius, normal, impact };
}
type Contact = NonNullable<ReturnType<typeof miningContact>>;

function fracture(state: State, face: Contact) {
  const { normal, impact, radius } = face;
  // A glancing strike must not slice away the foot on an asymmetric vein.
  const foot = face.center.clone().setY(face.box.min.y).dot(normal);
  const depth = radius * (.044 + state.stage*.024);
  const world = new T.Plane(normal, -Math.max(foot + radius*.085, normal.dot(impact)-depth));
  for (const [mesh, original] of state.original) {
    const local = world.clone().applyMatrix4(mesh.matrixWorld.clone().invert());
    const previous = mesh.geometry;
    mesh.geometry = chipRock(previous, local);
    if (previous !== original && previous !== mesh.geometry) previous.dispose();
  }
}

// Project fissures from the newest cut, so no old line floats above lost rock.
function makeCracks(root: T.Object3D, face: Contact, stage: number, material: T.Material) {
  const { center, radius, normal } = face;
  const across = new T.Vector3().crossVectors(up,normal).normalize();
  const along = new T.Vector3().crossVectors(normal,across);
  const inverse = root.matrixWorld.clone().invert();
  const ray = new T.Raycaster(new T.Vector3(), normal.clone().negate());
  const vertices: number[] = [];
  const direction = new T.Vector3(), lateral = new T.Vector3();
  // Angular, tapering ribbons instead of curves suspended above lost rock.
  const trace = (start: T.Vector3, heading: number, steps: number, width: number) => {
    const line: T.Vector3[] = [];
    for (let j = 0; j <= steps; j++) {
      const t = j * radius * .046;
      const bend = heading + .19*Math.sin(heading*17 + j*2.4);
      const from = start.clone().addScaledVector(normal,2*radius)
        .addScaledVector(across,Math.cos(bend)*t).addScaledVector(along,Math.sin(bend)*t);
      ray.ray.origin.copy(from);
      const hit = ray.intersectObject(root,true)[0];
      if (!hit) break;
      line.push(hit.point.addScaledVector(normal,radius*.004));
    }
    if (line.length < 2) return line;
    const left = new T.Vector3(), right = new T.Vector3();
    for (let j = 0; j < line.length; j++) {
      const point = line[j];
      direction.subVectors(line[Math.min(j+1,line.length-1)],line[Math.max(j-1,0)]);
      lateral.crossVectors(normal,direction).normalize().multiplyScalar(width*(1-j/(line.length-1)));
      const a = point.clone().add(lateral).applyMatrix4(inverse);
      const b = point.clone().sub(lateral).applyMatrix4(inverse);
      if (j) {
        for (const v of [left,right,a, a,right,b]) vertices.push(v.x,v.y,v.z);
      }
      left.copy(a);
      right.copy(b);
    }
    return line;
  };
  const width = radius * (.0045 + .0016*stage);
  for (let i = 0; i < stage + 2; i++) {
    const angle = i*2.4 + stage*.79;
    const line = trace(center,angle,8+i%4,width);
    if (line[4]) trace(line[4],angle+.96,4,width*.62);
  }
  if (!vertices.length) return;
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  const cracks = new T.Mesh(geometry,material);
  cracks.raycast = () => {};
  root.add(cracks);
  return cracks;
}

function reset(state: State) {
  for (const [mesh, original] of state.original) {
    if (mesh.geometry !== original) mesh.geometry.dispose();
    mesh.geometry = original;
  }
  state.stage = 0;
  state.angles.length = 0;
}

export function disposeMiningRock(root?: T.Object3D) {
  if (!root) return;
  const state = rocks.get(root);
  if (!state) return;
  state.cracks?.removeFromParent();
  state.cracks?.geometry.dispose();
  reset(state);
  rocks.delete(root);
}

export function syncMiningRock(
  root: T.Object3D,
  station: AdventureStationData,
  material: T.Material,
  debris: ReturnType<typeof createRockDebris>,
  onImpact?: (hit: { x: number; y: number; z: number; stage: number; broken: boolean }) => void
) {
  const stage = rockStage(station,Date.now());
  let state = rocks.get(root);
  const first = !state;
  if (state?.stage === stage && (stage === 0 || stage === GATHER.hits)) return false;
  if (!state) {
    state = { stage: 0, angles: [], original: new Map() };
    rocks.set(root,state);
  }
  const angleAt = (i: number) => {
    const angle = station.miningAngles?.[i];
    return Number.isFinite(angle) ? angle! : 0;
  };
  const changedSide = state.angles.some((a,i) => a !== angleAt(i));
  if (!first && stage === state.stage && !changedSide) return false;
  if (!state.original.size && stage > 0 && stage < GATHER.hits) {
    root.traverse(mesh => {
      if (mesh instanceof T.Mesh && !(mesh instanceof T.SkinnedMesh) && mesh.geometry.attributes.position) {
        state!.original.set(mesh,mesh.geometry);
      }
    });
  }
  state.cracks?.removeFromParent();
  state.cracks?.geometry.dispose();
  state.cracks = undefined;
  const broken = stage === GATHER.hits;
  const live = !first && stage > state.stage;
  if (stage < state.stage || changedSide) reset(state);
  let face: Contact | undefined;
  // Restore saved damage without replaying old particle bursts.
  if (!broken || live) {
    while (state.stage < stage) {
      const angle = angleAt(state.stage);
      face = miningContact(root,angle,state.stage);
      state.angles.push(angle);
      state.stage++;
      if (face && state.stage < GATHER.hits) fracture(state,face);
    }
  } else state.stage = stage;
  if (face && live) {
    debris.burst(face,stage);
    onImpact?.({ x: face.impact.x, y: face.impact.y, z: face.impact.z, stage, broken });
  }
  if (broken) {
    reset(state);
    state.stage = stage;
  } else if (face) state.cracks = makeCracks(root,face,stage,material);
  root.visible = !broken;
  for (const child of root.parent?.children ?? []) {
    if (child.userData.isShadow || child.userData.isHitbox) child.visible = !broken;
  }
  return true;
}
