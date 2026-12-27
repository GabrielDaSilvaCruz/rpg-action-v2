import * as THREE from 'three';
import type { MiniatureData } from '../types/vtt';
import { getSeatCapacity, getSeatOffset, isBenchProp, isStoolProp } from '../utils/interactTargets';

type Support = { group: THREE.Group; animVisual?: THREE.Object3D };
type Surface = { height: number; length: number; width: number; pillow: number };
const surfaces = new WeakMap<THREE.Object3D, Map<number, Surface>>();

// Só o modelo carregado define o apoio. A hitbox e o marcador de carregamento
// também são filhos do grupo, mas podem ser muito mais altos que o móvel.
export function restSurface({ group, animVisual }: Support, lateral = 0) {
  if (!animVisual || animVisual.parent !== group) return;
  let slots = surfaces.get(animVisual);
  if (!slots) surfaces.set(animVisual, slots = new Map());
  const cached = slots.get(lateral);
  if (cached) return cached;

  animVisual.updateWorldMatrix(true, true);
  const inverse = group.matrixWorld.clone().invert();
  const transform = new THREE.Matrix4();
  const bounds = new THREE.Box3();
  const part = new THREE.Box3();
  animVisual.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    transform.multiplyMatrices(inverse, node.matrixWorld);
    bounds.union(part.copy(node.geometry.boundingBox!).applyMatrix4(transform));
  });
  if (bounds.isEmpty()) return;

  // O centro evita encosto, cabeceira e travesseiro. As medidas ficam no
  // espaço do móvel para continuarem válidas ao girar ou mover a peça.
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const heightAt = (x: number, z: number) => {
    group.localToWorld(ray.ray.origin.set(x, bounds.max.y + 1, z));
    const hit = ray.intersectObject(animVisual, true)[0];
    return hit ? group.worldToLocal(hit.point).y : undefined;
  };
  const length = bounds.max.z - bounds.min.z;
  const height = heightAt(lateral, 0) ?? heightAt(0, 0) ?? 0.42;
  const surface = {
    height, length,
    pillow: heightAt(lateral, -length * 0.31) ?? height,
    width: bounds.max.x - bounds.min.x,
  };
  slots.set(lateral, surface);
  return surface;
}

type Pose = 'Sit_Idle' | 'Bed_Rest';
type Leg = {
  thigh: THREE.Object3D;
  calf: THREE.Object3D;
  ankle: THREE.Object3D;
  forearm?: THREE.Object3D;
  reach: number;
};
type Fit = { depth: number; headY?: number; sole?: number; legs?: Leg[]; seatHeight?: number };
const fits = new WeakMap<THREE.Object3D, Partial<Record<Pose, Fit>>>();
const liftAngle = (lift: number, reach: number) =>
  Math.asin(THREE.MathUtils.clamp(lift / Math.max(0.01, reach), 0, 0.72));

// Mede uma vez a distância da pelve até a parte do corpo/roupa que encosta
// no móvel. O mixer temporário restaura os ossos sem avançar a animação em curso.
export function restFit(visual: THREE.Object3D, pelvis: THREE.Object3D, pose: Pose, seatHeight?: number): Fit {
  let fit = fits.get(visual);
  if (!fit) fits.set(visual, fit = {});
  if (fit[pose] && fit[pose].seatHeight === seatHeight) return fit[pose];
  const root = visual.userData.animControl?.mixer?.getRoot?.();
  const clip = root?.userData.animations?.find((c: THREE.AnimationClip) => c.name === pose);
  const size = (visual.userData.normalizedHeight || 1.38) / 1.38;
  const seated = pose === 'Sit_Idle';
  const fallback = (seated ? 0.075 : 0.12) * size;
  if (!clip) {
    fit[pose] = { depth: fallback, seatHeight };
    return fit[pose];
  }
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip).play();
  action.time = seated ? 0 : clip.duration - 0.00001;
  try {
    mixer.update(0);
    const contact = measureContact(visual, pelvis, seated, size, root.scale.y / root.scale.z, seatHeight);
    fit[pose] = { ...contact, seatHeight, depth: contact.depth || fallback };
    return fit[pose];
  } finally {
    mixer.stopAllAction();
    visual.updateMatrixWorld(true);
  }
}

function measureContact(
  visual: THREE.Object3D, pelvis: THREE.Object3D, seated: boolean,
  size: number, aspect: number, seatHeight?: number
): Fit {
  visual.parent?.updateWorldMatrix(true, false);
  visual.updateMatrixWorld(true);
  const inverse = visual.matrixWorld.clone().invert();
  const hip = pelvis.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);
  const vertex = new THREE.Vector3();
  const transform = new THREE.Matrix4();
  let depth = 0, head = Infinity, feet = Infinity;
  visual.traverseVisible(node => {
    if (!(node instanceof THREE.SkinnedMesh)) return;
    const isHead = !seated && node.name === 'Base_Head';
    const isFoot = seatHeight !== undefined && (node.name === 'Base_Feet' || node.name === 'Part_Boots');
    if (!isHead && !isFoot && !/^(Base_(Torso|Legs)|Part_(Body|Legs|Belts))$/.test(node.name)) return;
    transform.multiplyMatrices(inverse, node.matrixWorld);
    const count = node.geometry.attributes.position.count;
    for (let i = 0; i < count; i++) {
      node.getVertexPosition(i, vertex).applyMatrix4(transform);
      if (isHead) head = Math.min(head, vertex.y);
      else if (isFoot) feet = Math.min(feet, vertex.y);
      // Sentado, as canelas e os joelhos passam à frente do assento.
      else if (!seated || Math.abs(vertex.z - hip.z) <= 0.12 * size) {
        depth = Math.max(depth, hip.y - vertex.y);
      }
    }
  });
  const result: Fit = { depth };
  if (Number.isFinite(head)) result.headY = head - hip.y + result.depth;
  const ankle = visual.getObjectByName('foot_l');
  if (ankle && seatHeight !== undefined && Number.isFinite(feet)) {
    result.sole = ankle.getWorldPosition(vertex).applyMatrix4(inverse).y - feet;
    result.legs = [];
    const lift = hip.y - depth - feet - seatHeight;
    for (const side of ['l', 'r']) {
      const thigh = visual.getObjectByName('thigh_' + side);
      const calf = visual.getObjectByName('calf_' + side);
      const foot = visual.getObjectByName('foot_' + side);
      if (!thigh || !calf || !foot) continue;
      // A coxa está horizontal. Usa a escala vertical do porte ao dobrá-la.
      const reach = thigh.getWorldPosition(vertex).distanceTo(calf.getWorldPosition(target)) * aspect;
      const forearm = visual.getObjectByName('lowerarm_' + side);
      result.legs.push({ thigh, calf, ankle: foot, reach, forearm });
      const angle = liftAngle(lift, reach);
      thigh.rotateX(-angle);
      calf.rotateX(angle);
    }
    // A flexão muda o ponto mais baixo da roupa. Mede a pose corrigida
    // ainda no mixer temporário, sem refazer o cálculo a cada quadro.
    if (lift > 0) {
      result.depth = measureContact(visual, pelvis, seated, size, aspect).depth;
    }
  }
  return result;
}

const hip = new THREE.Vector3();
const target = new THREE.Vector3();
const jointPos = new THREE.Vector3();
const axis = new THREE.Vector3();
const orientation = new THREE.Quaternion();
type Adjustment = { bone: THREE.Object3D; original: THREE.Quaternion; active: boolean };
const adjusted = new WeakMap<THREE.Object3D, Adjustment[]>();

// O mixer pode omitir a escrita de trilhas constantes. Desfaz a camada de
// ajuste antes do próximo quadro para a rotação nunca se acumular.
export function restoreRestPose(visual: THREE.Object3D) {
  const saved = adjusted.get(visual);
  if (!saved) return;
  for (const joint of saved) {
    if (!joint.active) continue;
    joint.bone.quaternion.copy(joint.original);
    joint.active = false;
  }
}

export function tiltJoint(visual: THREE.Object3D, bone: THREE.Object3D, angle: number, localAxis?: THREE.Vector3) {
  let saved = adjusted.get(visual);
  if (!saved) adjusted.set(visual, saved = []);
  let joint = saved.find(item => item.bone === bone);
  if (!joint) {
    joint = { bone, original: new THREE.Quaternion(), active: false };
    saved.push(joint);
  }
  joint.original.copy(bone.quaternion);
  joint.active = true;
  if (localAxis) bone.rotateOnAxis(localAxis, angle);
  else bone.rotateX(angle);
}

export function alignSeat(
  body: THREE.Group, visual: THREE.Object3D, support: Support, chair: MiniatureData,
  slot: number, baseY: number, progress: number
) {
  const lateral = getSeatOffset(slot, getSeatCapacity(chair));
  const seat = restSurface(support, lateral);
  const surfaceY = seat?.height ?? 0.42;
  const weight = THREE.MathUtils.smoothstep(progress, 0.32, 0.7);
  visual.rotation.set(0, 0, 0);
  visual.position.set(0, baseY, 0);
  const pelvis = visual.getObjectByName('pelvis');
  if (!pelvis || !visual.userData.animControl?.getSitEnterProgress) {
    const height = visual.userData.normalizedHeight || 1.38;
    visual.position.y += weight * (support.group.position.y + surfaceY - body.position.y - height * 0.25);
    return;
  }
  const { depth, sole, legs } = restFit(visual, pelvis, 'Sit_Idle', surfaceY);
  const forward = isBenchProp(chair) || isStoolProp(chair) ? 0 : 0.045;
  target.set(lateral, surfaceY + depth, forward);
  body.worldToLocal(support.group.localToWorld(target));
  body.worldToLocal(pelvis.getWorldPosition(hip));
  visual.position.addScaledVector(target.sub(hip), weight);
  if (sole === undefined || !legs || weight === 0) return;

  // Em bancos baixos os pés atingem o chão antes de a pelve chegar ao banco.
  // Levanta os joelhos e compensa nas canelas, mantendo as solas niveladas.
  for (const { thigh, calf, ankle, reach, forearm } of legs) {
    const lift = body.position.y + sole - ankle.getWorldPosition(jointPos).y;
    if (lift <= 0) continue;
    const angle = liftAngle(lift, reach);
    tiltJoint(visual, thigh, -angle);
    tiltJoint(visual, calf, angle);
    // Acompanha a subida da coxa apenas se a mão ainda repousa sobre ela.
    if (forearm && !visual.userData.animControl.isTalking &&
        !(forearm.name === 'lowerarm_l' && visual.getObjectByName('__modular_held_drink')?.children.length)) {
      axis.set(1, 0, 0).applyQuaternion(body.getWorldQuaternion(orientation));
      axis.applyQuaternion(forearm.getWorldQuaternion(orientation).invert());
      tiltJoint(visual, forearm, -angle, axis);
    }
  }
}
