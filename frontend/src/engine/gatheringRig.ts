import * as THREE from 'three';

const v = () => new THREE.Vector3();
type Joint = THREE.Object3D;
type Arm = { upper: Joint; lower: Joint; hand: Joint; palm?: Joint };

/** Camada sobre a pose do mixer. Todas as metas e eixos de rotação são mundiais. */
export function createGatheringRig(model: Joint) {
  const bones = new Map<string, Joint>();
  model.traverse(node => {
    if (!(node as THREE.Bone).isBone) return;
    const key = node.name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^mixamorig\d*/, '');
    bones.set(key, node);
  });
  const getArm = (side: 'r' | 'l'): Arm | undefined => {
    const word = side === 'r' ? 'right' : 'left';
    const hand = bones.get('hand' + side) ?? bones.get(word + 'hand') ?? bones.get(side + 'hand');
    const lower = bones.get('lowerarm' + side) ?? bones.get(word + 'forearm') ?? bones.get('forearm' + side);
    const upper = bones.get('upperarm' + side) ?? bones.get(word + 'arm') ?? bones.get('arm' + side);
    if (hand && lower && upper) return { upper, lower, hand };
    // O esqueleto criado por autoRig.ts tem um osso para o centro de cada palma.
    const i = side === 'r' ? 10 : 5;
    const autoUpper = bones.get('rig' + i);
    const autoLower = bones.get('rig' + (i + 1));
    const autoHand = bones.get('rig' + (i + 2));
    if (autoUpper && autoLower && autoHand) {
      return { upper: autoUpper, lower: autoLower, hand: autoHand, palm: bones.get('rig' + (i + 3)) };
    }
  };
  const right = getArm('r');
  const left = getArm('l');
  const fingers: { bone: Joint; angle: number; left: boolean }[] = [];
  for (const [name, bone] of bones) {
    const finger = /^(index|middle|ring|pinky)0([123])([rl])$/.exec(name);
    if (finger) fingers.push({ bone, angle: [0, 0.88, 1.18, 0.78][Number(finger[2])], left: finger[3] === 'l' });
  }
  // Quaternius: a palma esquerda aponta para +X, dedos para +Y e polegar para +Z.
  const openHand: { bone: Joint; target: THREE.Quaternion }[] = [];
  if (left?.hand.name === 'hand_l') {
    for (const [digit, spread] of Object.entries({ index: .21, middle: .05, ring: -.11, pinky: -.29, thumb: 0 })) {
      for (let i = 1; i <= 3; i++) {
        const bone = bones.get(digit + '0' + i + 'l');
        if (!bone) continue;
        const target = new THREE.Quaternion();
        if (i === 1) {
          // Base do polegar em repouso no esqueleto Quaternius.
          if (digit === 'thumb') target.set(-.2445, -.9436, -.2161, .0569).normalize();
          else target.setFromEuler(new THREE.Euler(spread, Math.PI / 2, 0, 'XYZ'));
        }
        openHand.push({ bone, target });
      }
    }
  }
  const palmBasis = new THREE.Quaternion().setFromAxisAngle(v().set(0, 1, 0), -Math.PI / 2);
  const spine = bones.get('spine02') ?? bones.get('spine1') ?? bones.get('spine') ?? bones.get('rig2');
  const head = bones.get('head') ?? bones.get('rig4');
  const saved = [spine, head, right?.upper, right?.lower, left?.upper, left?.lower, left?.hand, ...openHand.filter(f => f.bone.name.startsWith('thumb')).map(f => f.bone),
    ...fingers.map(f => f.bone)]
    .filter((joint): joint is Joint => !!joint)
    .map(joint => ({ joint, q: joint.quaternion.clone() }));
  const parentQ = new THREE.Quaternion();
  const turnQ = new THREE.Quaternion();
  const startUpper = new THREE.Quaternion(), startLower = new THREE.Quaternion();
  const fingerAngles = new THREE.Euler(0, 0, 0, 'YXZ');
  const shaft = v(), forwardAxis = v().set(0, 0, 1);
  const shoulder = v(), elbow = v(), wrist = v(), axis = v(), pole = v(), hinge = v();
  const from = v(), to = v(), lateral = v(), up = v().set(0, 1, 0);
  let applied = false;

  function rotateWorld(joint: Joint, delta: THREE.Quaternion) {
    if (!joint.parent) return;
    joint.parent.getWorldQuaternion(parentQ);
    joint.quaternion.premultiply(parentQ).premultiply(delta).premultiply(parentQ.invert());
    joint.updateWorldMatrix(false, false);
  }

  function grip(arm: Arm, out: THREE.Vector3) {
    if (arm.palm) return arm.palm.getWorldPosition(out);
    // Centro da palma, adiante do punho. Usa a escala real do esqueleto.
    return arm.hand.localToWorld(out.set(0, 0.085, 0.015));
  }

  function solve(arm: Arm | undefined, goal: THREE.Vector3, side: number, blend: number, elbowLift = 0) {
    if (!arm) return;
    if (blend <= 0) { grip(arm, goal); return; }
    if (blend < 1) {
      startUpper.copy(arm.upper.quaternion);
      startLower.copy(arm.lower.quaternion);
      goal.lerp(grip(arm, wrist), 1 - blend);
    }
    arm.upper.getWorldPosition(shoulder);
    arm.lower.getWorldPosition(elbow);
    grip(arm, wrist);
    const a = shoulder.distanceTo(elbow);
    const b = elbow.distanceTo(wrist);
    if (a < 0.001 || b < 0.001) return;
    axis.subVectors(goal, shoulder);
    const distance = THREE.MathUtils.clamp(axis.length(), Math.abs(a - b) + 0.001, a + b - 0.001);
    axis.normalize();
    // Lei dos cossenos para posicionar o cotovelo, sem esticar os ossos.
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    pole.copy(lateral).multiplyScalar(side * 0.78).addScaledVector(up, -1 + elbowLift * 1.25);
    if (elbowLift) {
      pole.x += lateral.z * elbowLift * 0.72;
      pole.z -= lateral.x * elbowLift * 0.72;
    }
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    hinge.copy(shoulder).addScaledVector(axis, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
    from.subVectors(elbow, shoulder).normalize();
    to.subVectors(hinge, shoulder).normalize();
    rotateWorld(arm.upper, turnQ.setFromUnitVectors(from, to));
    grip(arm, wrist);
    from.subVectors(wrist, hinge).normalize();
    to.copy(shoulder).addScaledVector(axis, distance).sub(hinge).normalize();
    rotateWorld(arm.lower, turnQ.setFromUnitVectors(from, to));
    if (blend < 1) {
      // Suaviza também a orientação do cotovelo quando a mão começa a alcançar o objeto.
      const weight = 1 - THREE.MathUtils.smoothstep(blend, 0, 0.35);
      arm.upper.quaternion.slerp(startUpper, weight);
      arm.lower.quaternion.slerp(startLower, weight);
    }
    grip(arm, goal);
  }

  // O polegar do rig Quaternius aponta para +Z. Gira o antebraço no eixo
  // cotovelo-palma para acompanhar o cabo sem deslocar a mão já posicionada.
  function alignThumb(arm: Arm | undefined, weight: number) {
    if (!arm || !/^hand_[lr]$/i.test(arm.hand.name) || weight <= 0) return;
    arm.lower.getWorldPosition(elbow);
    axis.subVectors(grip(arm, wrist), elbow).normalize();
    arm.hand.getWorldQuaternion(parentQ);
    from.set(0, 0, 1).applyQuaternion(parentQ);
    from.addScaledVector(axis, -from.dot(axis)).normalize();
    to.copy(shaft).addScaledVector(axis, -shaft.dot(axis));
    const strength = THREE.MathUtils.smoothstep(to.length(), 0.05, 0.45);
    to.normalize();
    const angle = Math.atan2(pole.crossVectors(from, to).dot(axis), from.dot(to));
    rotateWorld(arm.lower, turnQ.setFromAxisAngle(axis, THREE.MathUtils.clamp(angle, -1.25, 1.25) * weight * strength));
  }

  return {
    model,
    restore() {
      if (!applied) return;
      for (const { joint, q } of saved) joint.quaternion.copy(q);
      applied = false;
    },
    begin(yaw: number, lean: number, twist: number, gaze: number) {
      for (const { joint, q } of saved) q.copy(joint.quaternion);
      applied = true;
      lateral.set(Math.cos(yaw), 0, -Math.sin(yaw));
      if (spine) {
        rotateWorld(spine, turnQ.setFromAxisAngle(lateral, lean));
        rotateWorld(spine, turnQ.setFromAxisAngle(up, twist));
      }
      if (head) {
        rotateWorld(head, turnQ.setFromAxisAngle(up, -twist * 0.8));
        rotateWorld(head, turnQ.setFromAxisAngle(lateral, gaze - lean * 0.8));
      }
    },
    headPosition(out: THREE.Vector3) {
      return head?.getWorldPosition(out);
    },
    right(goal: THREE.Vector3, blend: number, elbowLift = 0) {
      solve(right, goal, -1, blend, elbowLift);
    },
    left(goal: THREE.Vector3, blend: number) {
      solve(left, goal, 1, blend);
    },
    castLeft(aim: THREE.Quaternion, out: THREE.Vector3, lift: number, release: number) {
      if (!left || !openHand.length || lift <= 0) return;
      shaft.copy(lateral).negate();
      alignThumb(left, lift);
      // Um pouco de flexão enquanto carrega. Ao lançar, a palma fica de frente para o alvo.
      left.hand.parent!.getWorldQuaternion(parentQ);
      turnQ.copy(parentQ).invert().multiply(aim).multiply(palmBasis);
      turnQ.multiply(parentQ.setFromAxisAngle(forwardAxis, -.38 * (1 - release)));
      left.hand.quaternion.slerp(turnQ, lift);
      for (const { bone, target } of openHand) {
        bone.quaternion.slerp(target, lift * (.76 + .24 * release));
      }
      grip(left, out);
    },
    holdTool(rotation: THREE.Quaternion, main: number, support: number) {
      shaft.set(0, 1, 0).applyQuaternion(rotation);
      alignThumb(right, main);
      alignThumb(left, support);
      for (const finger of fingers) {
        const weight = finger.left ? support : main;
        fingerAngles.setFromQuaternion(finger.bone.quaternion, 'YXZ');
        fingerAngles.x = THREE.MathUtils.lerp(fingerAngles.x, finger.angle, weight);
        finger.bone.quaternion.setFromEuler(fingerAngles);
      }
    },
  };
}
