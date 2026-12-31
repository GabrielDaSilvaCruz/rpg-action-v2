import * as THREE from 'three';
import { createGatheringRig } from './gatheringRig';
import { EQUIPMENT_MS, SIP_MS } from '../utils/characterTiming';

export interface WeaponAttachmentSlot {
  pivot: THREE.Group;
  handBone: THREE.Bone;
  backBone: THREE.Bone | null;
  handPos: THREE.Vector3;
  handRot: THREE.Euler;
  backPos: THREE.Vector3;
  backRot: THREE.Euler;
  side: number;
  shield: boolean;
  bow: boolean;
}

export function applySlotState(slot: WeaponAttachmentSlot, drawn: boolean) {
  const inHand = drawn || !slot.backBone;
  const parent = inHand ? slot.handBone : slot.backBone!;
  if (slot.pivot.parent !== parent) parent.add(slot.pivot);
  slot.pivot.position.copy(inHand ? slot.handPos : slot.backPos);
  slot.pivot.rotation.copy(inHand ? slot.handRot : slot.backRot);
}

const { smoothstep: ease, lerp, clamp } = THREE.MathUtils;
const vec = () => new THREE.Vector3();
const quat = () => new THREE.Quaternion();

// Mede a face na pose de repouso antes da normalização. O alvo permanece
// local ao osso da cabeça, inclusive ao falar, caminhar ou sentar.
function mouthAnchor(root: THREE.Object3D, head: THREE.Object3D) {
  const face = root.getObjectByName('Base_Head');
  if (!(face instanceof THREE.Mesh)) return vec().set(0, 0.035, 0.13);
  const vertex = vec();
  const position = face.geometry.getAttribute('position');
  if (!face.geometry.boundingBox) face.geometry.computeBoundingBox();
  const bounds = face.geometry.boundingBox!;
  const y = lerp(bounds.min.y, bounds.max.y, 0.27);
  let z = -Infinity;
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i);
    if (Math.abs(vertex.x) < 0.036 && Math.abs(vertex.y - y) < 0.018) z = Math.max(z, vertex.z);
  }
  if (!Number.isFinite(z)) z = bounds.max.z;
  return head.worldToLocal(face.localToWorld(vertex.set(0, y, z + 0.005)));
}

export function createEquipmentMotion(
  root: THREE.Object3D, slots: WeaponAttachmentSlot[], cup: THREE.Group, initiallyDrawn: boolean
) {
  const rig = createGatheringRig(root);
  const head = root.getObjectByName('Head');
  const chest = root.getObjectByName('spine_03');
  const mouth = head && mouthAnchor(root, head);
  const goal = vec(), hand = vec(), lip = vec(), handle = vec(), offset = vec();
  const localQ = quat(), handQ = quat(), backQ = quat(), midQ = quat(), worldQ = quat();
  const arc = new THREE.Euler();
  const xAxis = vec().set(1, 0, 0);
  let draw = initiallyDrawn ? 1 : 0;
  let sip: { url: string; elapsed: number } | undefined;
  let carry = 0;

  function moveSlot(slot: WeaponAttachmentSlot) {
    const { backBone: back, handBone: arm, side, pivot, shield } = slot;
    if (!back) return;
    const t = shield ? ease(draw, 0.12, 1) : ease(draw, 0, 0.9);
    const reach = ease(t, 0, 0.28) * (1 - ease(t, 0.68, 1));
    const swing = ease(t, 0.28, 0.81);
    const high = Math.sin(swing * Math.PI);
    if (shield) {
      goal.set(side * (0.33 + high * 0.23), 0.13 - swing * 0.28, lerp(-0.19, 0.38, swing));
    } else {
      goal.copy(slot.backPos);
      goal.x += side * (0.22 * high + 0.11 * swing);
      goal.y += 0.24 * high - 0.19 * swing;
      goal.z += 0.54 * swing;
    }
    back.localToWorld(goal);
    if (side < 0) rig.right(goal, reach);
    else rig.left(goal, reach);

    // Expressa as duas fixações no mesmo espaço. No fim do arco a matriz é
    // exatamente a da mão, portanto a troca de pai não desloca a arma.
    back.worldToLocal(arm.localToWorld(hand.copy(slot.handPos)));
    back.getWorldQuaternion(backQ).invert();
    arm.getWorldQuaternion(handQ).premultiply(backQ).multiply(localQ.setFromEuler(slot.handRot));
    if (pivot.parent !== back) back.add(pivot);
    const transfer = shield ? ease(t, 0.23, 0.76) : ease(t, 0.26, 0.36);
    pivot.position.copy(slot.backPos).lerp(hand, transfer);
    if (shield) pivot.position.x += side * 0.22 * high;
    pivot.quaternion.setFromEuler(slot.backRot);
    if (shield) {
      pivot.quaternion.slerp(handQ, ease(t, 0.32, 0.87));
    } else {
      // A ponta da lâmina passa por fora do ombro antes de virar para frente.
      midQ.setFromEuler(arc.set(-1.56, -side * 0.42, -side * 0.28, 'YXZ'));
      pivot.quaternion.slerp(midQ, ease(t, 0.31, 0.58)).slerp(handQ, ease(t, 0.58, 0.97));
    }
  }

  function drink(url: string, yaw: number, t: number) {
    if (!mouth || !head || !chest) return;
    const lift = ease(t, 0, 0.37) * (1 - ease(t, 0.68, 1));
    const tilt = ease(t, 0.34, 0.53) * (1 - ease(t, 0.56, 0.72));
    const swallow = Math.sin(t * Math.PI * 12) * tilt;
    rig.begin(yaw, 0.021 * lift, 0.055 * lift, 0.09 * lift - 0.24 * tilt + 0.019 * swallow);
    const mug = url.includes('mug.glb');
    const wine = url.includes('chalice.glb');
    // Dimensões dos três modelos em metros. A caneca é segurada pela alça.
    handle.set(mug ? 0.096 : 0, mug ? 0.094 : wine ? 0.091 : 0.065, 0);
    lip.set(0, mug ? 0.177 : wine ? 0.256 : 0.14, mug ? -0.067 : wine ? -0.057 : -0.018);
    cup.quaternion.setFromAxisAngle(xAxis, -0.06 - tilt * (mug ? 0.77 : 0.96) - 0.025 * swallow);
    root.worldToLocal(head.localToWorld(goal.copy(mouth)));
    goal.add(offset.subVectors(handle, lip).applyQuaternion(cup.quaternion));
    // Aproxima primeiro pela frente para não atravessar o queixo.
    root.worldToLocal(chest.localToWorld(hand.set(0.31, -0.19, 0.31)));
    hand.lerp(goal, lift);
    hand.z += 0.11 * Math.sin(Math.PI * lift);
    root.localToWorld(hand);
    rig.left(hand, carry);
    root.getWorldQuaternion(worldQ).multiply(cup.quaternion);
    rig.holdTool(worldQ, 0, carry * (mug ? 0.76 : 0.91));
    cup.position.copy(root.worldToLocal(hand)).sub(handle.applyQuaternion(cup.quaternion));
  }

  return {
    restore: rig.restore,
    sip(url: string) {
      if (!sip) sip = { url, elapsed: 0 };
    },
    update(dt: number, yaw: number, drawn: boolean, animate: boolean, held: string | null,
           setDrink: (url: string | null) => void) {
      if (!animate || drawn) sip = undefined;
      const target = drawn ? 1 : 0;
      if (draw !== target) {
        draw = animate && slots.length
          ? clamp(draw + (drawn ? 1 : -1) * dt * 1000 / EQUIPMENT_MS, 0, 1) : target;
        if (draw === target) {
          for (const slot of slots) applySlotState(slot, drawn);
        } else {
          rig.begin(yaw, -0.04 * Math.sin(Math.PI * draw), -0.17 * Math.sin(Math.PI * draw), 0);
          for (const slot of slots) moveSlot(slot);
        }
      }
      const url = animate && draw === 0 ? sip?.url ?? held : null;
      setDrink(url);
      if (!url || !cup.children.length) {
        carry = 0;
        return;
      }
      carry = Math.min(1, carry + dt * 5);
      if (sip) sip.elapsed += dt * 1000;
      const t = sip ? clamp(sip.elapsed / SIP_MS, 0, 1) : 0;
      drink(url, yaw, t);
      if (t === 1) sip = undefined;
    },
  };
}
