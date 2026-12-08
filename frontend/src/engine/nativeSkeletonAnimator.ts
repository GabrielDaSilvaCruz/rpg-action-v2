import * as THREE from 'three';
import type { MiniAnimationControl } from './modelNormalizer';

/**
 * Animador procedural para modelos GLB que JA possuem esqueleto nativo e pesos de skinning
 * (gerados por UniRig, AccuRIG, Mixamo, Rigify, Unreal/Blender), mesmo quando o arquivo
 * nao traz clipes de animacao embutidos (`animations.length === 0`).
 *
 * - Suporta mapeamento por nome de osso (Mixamo, UE/Unreal, AccuRIG, VRM, Blender) E
 *   mapeamento automatico por topologia espacial 3D (para ossos genericos do UniRig como
 *   `bone_0`, `bone_1`, `joint_2`, etc.).
 * - Aplica rotacoes em espaco do modelo (independentes dos eixos locais de cada esqueleto),
 *   garantindo que os pesos neurais do UniRig/AccuRIG se movam sem rasgar malha nem armas.
 */

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const damp = (cur: number, target: number, rate: number, dt: number) =>
  target + (cur - target) * Math.exp(-rate * dt);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

interface MappedHumanoidBones {
  pelvis: THREE.Bone;
  spine?: THREE.Bone;
  chest?: THREE.Bone;
  neck?: THREE.Bone;
  head?: THREE.Bone;
  uarmL?: THREE.Bone;
  foreL?: THREE.Bone;
  handL?: THREE.Bone;
  uarmR?: THREE.Bone;
  foreR?: THREE.Bone;
  handR?: THREE.Bone;
  thighL: THREE.Bone;
  shinL?: THREE.Bone;
  footL?: THREE.Bone;
  thighR: THREE.Bone;
  shinR?: THREE.Bone;
  footR?: THREE.Bone;
}

type BoneRole = keyof MappedHumanoidBones;

function normalizeBoneName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^mixamorig\d*[:_.-]?/, '')
    .replace(/^bip0*\d*[\s_.-]?/, '')
    .replace(/^cc_base_/, '')
    .replace(/^valvebiped\./, '')
    .replace(/^(def|org|mch)[_.-]/, '')
    .replace(/[_.-]\d+$/, '')
    .trim();
}

function isTwistOrFinger(n: string): boolean {
  return /twist|roll|thumb|index|middle|ring|pinky|little|metacarpal|carpal|toe|ball|end$|_nub|leaf|eye|jaw|hair|cloth|cape|skirt|weapon|sword|shield|ik|pole/.test(
    n
  );
}

function sideOfName(n: string): 'L' | 'R' | null {
  if (/(^|[_\s.-])(left|l)([_\s.-]|$)|^l(?=[A-Z])|left/.test(n)) return 'L';
  if (/(^|[_\s.-])(right|r)([_\s.-]|$)|^r(?=[A-Z])|right/.test(n)) return 'R';
  return null;
}

function mapBonesByName(bones: THREE.Bone[]): Partial<MappedHumanoidBones> {
  const out: Partial<MappedHumanoidBones> = {};
  const used = new Set<THREE.Bone>();
  const assign = (role: BoneRole, bone: THREE.Bone | undefined) => {
    if (!bone || out[role] || used.has(bone)) return;
    out[role] = bone;
    used.add(bone);
  };

  const entries = bones.map((b) => ({
    bone: b,
    raw: b.name.toLowerCase(),
    norm: normalizeBoneName(b.name),
  }));

  // 1. Pelvis / Hips
  assign(
    'pelvis',
    entries.find((e) => /^(hips?|pelvis)$/.test(e.norm))?.bone ||
      entries.find((e) => /\b(hips?|pelvis)\b/.test(e.norm) && !isTwistOrFinger(e.norm))?.bone
  );

  // 2. Spine / Chest (em esqueletos UE5 com spine_01..05, pega spine_01 e spine_03/chest)
  const spines = entries.filter(
    (e) =>
      !used.has(e.bone) &&
      !isTwistOrFinger(e.norm) &&
      /^(spine\d*|spine_?\d+|chest|upperchest|upper_chest|torso)$/.test(e.norm)
  );
  const explicitChest = spines.find((e) => /chest|torso/.test(e.norm));
  if (spines.length >= 2) {
    assign('spine', spines[0].bone);
    assign('chest', explicitChest?.bone || spines[Math.min(spines.length - 1, Math.ceil(spines.length / 2))].bone);
  } else if (spines.length === 1) {
    assign('spine', spines[0].bone);
  }

  // 3. Neck & Head
  assign(
    'neck',
    entries.find((e) => !used.has(e.bone) && !isTwistOrFinger(e.norm) && /^neck(_?\d+)?$/.test(e.norm))?.bone
  );
  assign(
    'head',
    entries.find(
      (e) =>
        !used.has(e.bone) &&
        !isTwistOrFinger(e.norm) &&
        /^head(_?\d+)?$/.test(e.norm) &&
        !/top|end/.test(e.raw)
    )?.bone
  );

  // 4. Limbs (L / R)
  for (const side of ['L', 'R'] as const) {
    const sideEntries = entries.filter(
      (e) => !used.has(e.bone) && !isTwistOrFinger(e.norm) && sideOfName(e.norm) === side
    );

    const thigh =
      sideEntries.find((e) => /(upleg|up_leg|thigh|femur)/.test(e.norm))?.bone ||
      sideEntries.find((e) => /\bhip\b/.test(e.norm))?.bone;
    assign(side === 'L' ? 'thighL' : 'thighR', thigh);

    const shin = sideEntries.find(
      (e) =>
        !used.has(e.bone) &&
        /(shin|calf|lowerleg|lower_leg|knee|\bleg\b)/.test(e.norm) &&
        !/(upleg|up_leg|thigh)/.test(e.norm)
    )?.bone;
    assign(side === 'L' ? 'shinL' : 'shinR', shin);

    const foot = sideEntries.find((e) => !used.has(e.bone) && /(foot|ankle)/.test(e.norm))?.bone;
    assign(side === 'L' ? 'footL' : 'footR', foot);

    const uarm =
      sideEntries.find((e) => !used.has(e.bone) && /(upperarm|upper_arm|uarm)/.test(e.norm))?.bone ||
      sideEntries.find(
        (e) =>
          !used.has(e.bone) &&
          /\barm\b|arm/.test(e.norm) &&
          !/(forearm|lowerarm|lower_arm|clavicle|collar|shoulder)/.test(e.norm)
      )?.bone;
    assign(side === 'L' ? 'uarmL' : 'uarmR', uarm);

    const fore = sideEntries.find(
      (e) => !used.has(e.bone) && /(forearm|lowerarm|lower_arm|elbow)/.test(e.norm)
    )?.bone;
    assign(side === 'L' ? 'foreL' : 'foreR', fore);

    const hand = sideEntries.find((e) => !used.has(e.bone) && /(hand|wrist)/.test(e.norm))?.bone;
    assign(side === 'L' ? 'handL' : 'handR', hand);
  }

  return out;
}

interface BoneNodeInfo {
  bone: THREE.Bone;
  pos: THREE.Vector3;
  x: number; // lateral (+L = left, -L = right), normalized by H
  y: number; // height (0..1), normalized by H
  z: number; // forward (+F), normalized by H
  children: BoneNodeInfo[];
  parent: BoneNodeInfo | null;
}

/**
 * Fallback topologico para esqueletos sem nomes semanticos (ex.: UniRig `bone_0..bone_N`).
 * Analisa a arvore de ossos + posicoes 3D na bind-pose para identificar quadril, coluna,
 * cabeca, bracos e pernas automaticamente.
 */
function mapBonesByTopology(
  bones: THREE.Bone[],
  boneWorldPos: Map<THREE.Bone, THREE.Vector3>,
  L: THREE.Vector3,
  U: THREE.Vector3,
  F: THREE.Vector3,
  hMin: number,
  H: number,
  ac: number,
  cc: number
): Partial<MappedHumanoidBones> {
  const boneSet = new Set(bones);
  const infoMap = new Map<THREE.Bone, BoneNodeInfo>();

  for (const b of bones) {
    const pos = boneWorldPos.get(b) || new THREE.Vector3();
    infoMap.set(b, {
      bone: b,
      pos,
      x: (pos.dot(L) - ac) / H,
      y: (pos.dot(U) - hMin) / H,
      z: (pos.dot(F) - cc) / H,
      children: [],
      parent: null,
    });
  }

  for (const info of infoMap.values()) {
    let p: THREE.Object3D | null = info.bone.parent;
    while (p && !boneSet.has(p as THREE.Bone)) p = p.parent;
    if (p && infoMap.has(p as THREE.Bone)) {
      const pInfo = infoMap.get(p as THREE.Bone)!;
      info.parent = pInfo;
      pInfo.children.push(info);
    }
  }

  const subtreeBounds = (node: BoneNodeInfo): { minY: number; maxY: number; minX: number; maxX: number; count: number } => {
    let minY = node.y;
    let maxY = node.y;
    let minX = node.x;
    let maxX = node.x;
    let count = 1;
    const stack = [...node.children];
    while (stack.length) {
      const cur = stack.pop()!;
      minY = Math.min(minY, cur.y);
      maxY = Math.max(maxY, cur.y);
      minX = Math.min(minX, cur.x);
      maxX = Math.max(maxX, cur.x);
      count += 1;
      for (const ch of cur.children) stack.push(ch);
    }
    return { minY, maxY, minX, maxX, count };
  };

  // 1. Pelvis: osso central (|x| < 0.12, y em 0.32..0.62) cuja subarvore alcanca pernas e tronco
  let pelvis: BoneNodeInfo | null = null;
  let bestPelvisScore = -1e9;
  for (const node of infoMap.values()) {
    if (Math.abs(node.x) > 0.14 || node.y < 0.3 || node.y > 0.64) continue;
    const b = subtreeBounds(node);
    if (b.minY > 0.25 || b.maxY < 0.65) continue;
    const score =
      (node.children.length >= 3 ? 2 : node.children.length === 2 ? 1 : 0) -
      Math.abs(node.y - 0.48) * 3 -
      Math.abs(node.x) * 4;
    if (score > bestPelvisScore) {
      bestPelvisScore = score;
      pelvis = node;
    }
  }
  if (!pelvis) return {};

  const out: Partial<MappedHumanoidBones> = { pelvis: pelvis.bone };
  const used = new Set<THREE.Bone>([pelvis.bone]);

  // 2. Pernas: ramos descendentes a partir da pelvis (ou de um filho direto baixo)
  const legCandidates: BoneNodeInfo[] = [];
  const collectLegRoots = (node: BoneNodeInfo, depth: number) => {
    for (const ch of node.children) {
      const b = subtreeBounds(ch);
      if (b.minY < 0.22 && b.maxY < 0.64 && ch.y <= pelvis!.y + 0.06) {
        legCandidates.push(ch);
      } else if (depth < 1 && Math.abs(ch.x) < 0.12 && ch.y <= pelvis!.y + 0.05) {
        collectLegRoots(ch, depth + 1);
      }
    }
  };
  collectLegRoots(pelvis, 0);

  const followDownChain = (start: BoneNodeInfo): BoneNodeInfo[] => {
    const chain: BoneNodeInfo[] = [start];
    let cur = start;
    while (cur.children.length > 0 && chain.length < 8) {
      // Escolhe filho que desce mais (menor minY)
      const next = [...cur.children].sort((a, b) => subtreeBounds(a).minY - subtreeBounds(b).minY)[0];
      if (!next || next.y > cur.y + 0.04) break;
      chain.push(next);
      cur = next;
    }
    return chain;
  };

  const leftLegRoot = legCandidates
    .filter((c) => c.x > 0.015 || subtreeBounds(c).maxX > 0.04)
    .sort((a, b) => subtreeBounds(a).minY - subtreeBounds(b).minY)[0];
  const rightLegRoot = legCandidates
    .filter((c) => c !== leftLegRoot && (c.x < -0.015 || subtreeBounds(c).minX < -0.04))
    .sort((a, b) => subtreeBounds(a).minY - subtreeBounds(b).minY)[0];

  const assignLegChain = (root: BoneNodeInfo | undefined, isLeft: boolean) => {
    if (!root) return;
    const chain = followDownChain(root);
    const thigh = chain[0];
    if (!thigh) return;
    out[isLeft ? 'thighL' : 'thighR'] = thigh.bone;
    used.add(thigh.bone);
    const rest = chain.slice(1);
    if (rest.length >= 1) {
      const shin = [...rest].sort((a, b) => Math.abs(a.y - 0.26) - Math.abs(b.y - 0.26))[0];
      if (shin) {
        out[isLeft ? 'shinL' : 'shinR'] = shin.bone;
        used.add(shin.bone);
        const below = rest.filter((n) => n !== shin && n.y < shin.y - 0.04);
        if (below.length > 0) {
          const foot = [...below].sort((a, b) => Math.abs(a.y - 0.07) - Math.abs(b.y - 0.07))[0];
          if (foot) {
            out[isLeft ? 'footL' : 'footR'] = foot.bone;
            used.add(foot.bone);
          }
        }
      }
    }
  };
  assignLegChain(leftLegRoot, true);
  assignLegChain(rightLegRoot, false);

  // 3. Coluna -> Peito -> Pescoco -> Cabeca (ramo central ascendente a partir da pelvis)
  const torsoChain: BoneNodeInfo[] = [];
  let cur: BoneNodeInfo | null = pelvis;
  while (cur && torsoChain.length < 10) {
    const upKids = cur.children
      .filter((ch) => !used.has(ch.bone) && Math.abs(ch.x) < 0.12 && ch.y >= cur!.y - 0.02)
      .sort((a, b) => subtreeBounds(b).maxY - subtreeBounds(a).maxY);
    if (upKids.length === 0) break;
    const next = upKids[0];
    torsoChain.push(next);
    cur = next;
  }

  // Encontra o no da coluna/peito onde os bracos se ramificam lateralmente
  let armHub: BoneNodeInfo | null = null;
  for (let i = torsoChain.length - 1; i >= 0; i -= 1) {
    const node = torsoChain[i];
    const latKids = node.children.filter(
      (ch) => !torsoChain.includes(ch) && !used.has(ch.bone) && Math.abs(subtreeBounds(ch).maxX - subtreeBounds(ch).minX) > 0.06
    );
    if (latKids.length >= 2) {
      armHub = node;
      break;
    }
  }

  if (armHub) {
    out.chest = armHub.bone;
    used.add(armHub.bone);
    const hubIdx = torsoChain.indexOf(armHub);
    if (hubIdx > 0) {
      out.spine = torsoChain[0].bone;
      used.add(torsoChain[0].bone);
    }
    const above = torsoChain.slice(hubIdx + 1);
    if (above.length >= 2) {
      out.neck = above[0].bone;
      used.add(above[0].bone);
      // Evita um osso final minusculo no topo da cabeca se houver osso logo abaixo
      out.head = (above.length >= 3 ? above[above.length - 2] : above[above.length - 1]).bone;
      used.add(out.head);
    } else if (above.length === 1) {
      out.head = above[0].bone;
      used.add(above[0].bone);
    }
  } else if (torsoChain.length >= 2) {
    out.spine = torsoChain[0].bone;
    used.add(out.spine);
    out.chest = torsoChain[Math.min(1, torsoChain.length - 1)].bone;
    used.add(out.chest);
    const top = torsoChain[torsoChain.length - 1];
    if (!used.has(top.bone)) {
      out.head = top.bone;
      used.add(top.bone);
    }
  }

  // 4. Bracos: ramos laterais saindo do peito (ou coluna superior)
  const armSearchNodes = armHub ? [armHub] : torsoChain.filter((n) => n.y > 0.58 && n.y < 0.85);
  const armBranches: BoneNodeInfo[] = [];
  for (const hub of armSearchNodes) {
    for (const ch of hub.children) {
      if (used.has(ch.bone) || torsoChain.includes(ch)) continue;
      const b = subtreeBounds(ch);
      if (Math.max(Math.abs(b.minX), Math.abs(b.maxX)) > 0.14) {
        armBranches.push(ch);
      }
    }
  }

  const followArmChain = (start: BoneNodeInfo, sgn: number): BoneNodeInfo[] => {
    const chain: BoneNodeInfo[] = [start];
    let c = start;
    while (c.children.length > 0 && chain.length < 7) {
      // Escolhe filho que avanca mais lateralmente / tem maior alcance
      const next = [...c.children].sort((a, b) => {
        const ba = subtreeBounds(a);
        const bb = subtreeBounds(b);
        const reachA = sgn > 0 ? ba.maxX : -ba.minX;
        const reachB = sgn > 0 ? bb.maxX : -bb.minX;
        return reachB - reachA;
      })[0];
      if (!next) break;
      chain.push(next);
      c = next;
    }
    return chain;
  };

  const assignArm = (isLeft: boolean) => {
    const sgn = isLeft ? 1 : -1;
    const branch = armBranches
      .filter((c) => {
        const b = subtreeBounds(c);
        return sgn > 0 ? b.maxX > 0.14 : b.minX < -0.14;
      })
      .sort((a, b) => {
        const ba = subtreeBounds(a);
        const bb = subtreeBounds(b);
        return (sgn > 0 ? bb.maxX - ba.maxX : ba.minX - bb.minX);
      })[0];
    if (!branch) return;
    let chain = followArmChain(branch, sgn);
    // Se o primeiro osso for clavicula (muito perto do centro), pula para o ombro real
    if (chain.length >= 3 && Math.abs(chain[0].x) < 0.085 && Math.abs(chain[1].x) > Math.abs(chain[0].x) + 0.025) {
      chain = chain.slice(1);
    }
    if (chain[0]) {
      out[isLeft ? 'uarmL' : 'uarmR'] = chain[0].bone;
      used.add(chain[0].bone);
    }
    if (chain[1]) {
      out[isLeft ? 'foreL' : 'foreR'] = chain[1].bone;
      used.add(chain[1].bone);
    }
    if (chain[2]) {
      out[isLeft ? 'handL' : 'handR'] = chain[2].bone;
      used.add(chain[2].bone);
    }
  };
  assignArm(true);
  assignArm(false);

  return out;
}

/**
 * Cria animacoes procedurais suaves (idle, walk, run, alert, talk, attack, hit, death)
 * diretamente sobre o esqueleto NATIVO de um GLB ja skineado (UniRig, AccuRIG, Mixamo, UE5).
 * Devolve `null` se o modelo nao tiver um esqueleto humanoide mapeavel.
 */
export function createNativeSkeletonAnimator(
  inner: THREE.Object3D,
  upIn: THREE.Vector3,
  forwardIn: THREE.Vector3
): MiniAnimationControl | null {
  inner.updateMatrixWorld(true);
  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  const boneSet = new Set<THREE.Bone>();
  inner.traverse((obj) => {
    const sk = obj as THREE.SkinnedMesh;
    if (sk.isSkinnedMesh && sk.skeleton && sk.skeleton.bones.length >= 5) {
      skinnedMeshes.push(sk);
      for (const b of sk.skeleton.bones) boneSet.add(b);
    }
  });
  if (skinnedMeshes.length === 0 || boneSet.size < 5) return null;

  const bones = Array.from(boneSet);
  const U = upIn.clone().normalize();
  const F = forwardIn.clone().sub(U.clone().multiplyScalar(forwardIn.dot(U)));
  if (F.lengthSq() < 1e-6) F.set(1, 0, 0).sub(U.clone().multiplyScalar(U.x));
  F.normalize();
  const L = U.clone().cross(F).normalize();

  // Converte posicoes e rotacoes dos ossos para o espaco local de `inner`
  const invInner = inner.matrixWorld.clone().invert();
  const invInnerQuat = new THREE.Quaternion().setFromRotationMatrix(invInner);
  const bonePosInInner = new Map<THREE.Bone, THREE.Vector3>();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();
  const mInInner = new THREE.Matrix4();

  let hMin = Infinity;
  let hMax = -Infinity;
  let sumA = 0;
  let sumC = 0;
  for (const b of bones) {
    mInInner.multiplyMatrices(invInner, b.matrixWorld);
    mInInner.decompose(tmpPos, tmpQuat, tmpScale);
    bonePosInInner.set(b, tmpPos.clone());
    const h = tmpPos.dot(U);
    if (h < hMin) hMin = h;
    if (h > hMax) hMax = h;
    sumA += tmpPos.dot(L);
    sumC += tmpPos.dot(F);
  }
  const H = hMax - hMin;
  if (!(H > 1e-5)) return null;
  const ac = sumA / bones.length;
  const cc = sumC / bones.length;

  // Tenta mapeamento por nome primeiro; se incompleto (ex.: UniRig `bone_0..N`), usa topologia 3D
  const byName = mapBonesByName(bones);
  let mapped: Partial<MappedHumanoidBones> = byName;
  if (!byName.pelvis || !byName.thighL || !byName.thighR) {
    const byTopo = mapBonesByTopology(bones, bonePosInInner, L, U, F, hMin, H, ac, cc);
    mapped = { ...byTopo, ...byName };
  }
  if (!mapped.pelvis || !mapped.thighL || !mapped.thighR) {
    return null;
  }

  const rig = mapped as MappedHumanoidBones;
  const mappedList: THREE.Bone[] = [
    rig.pelvis,
    rig.spine,
    rig.chest,
    rig.neck,
    rig.head,
    rig.uarmL,
    rig.foreL,
    rig.handL,
    rig.uarmR,
    rig.foreR,
    rig.handR,
    rig.thighL,
    rig.shinL,
    rig.footL,
    rig.thighR,
    rig.shinR,
    rig.footR,
  ].filter((b): b is THREE.Bone => Boolean(b));

  // Guarda a bind-pose exata (quaternion local, rotacao mundial do pai em `inner` e escala do pai)
  interface RestState {
    restLocalQuat: THREE.Quaternion;
    restLocalPos: THREE.Vector3;
    restParentWorldQuat: THREE.Quaternion;
    restParentWorldQuatInv: THREE.Quaternion;
  }
  const restMap = new Map<THREE.Bone, RestState>();
  const getWorldQuatInInner = (obj: THREE.Object3D): THREE.Quaternion => {
    const wq = new THREE.Quaternion();
    obj.getWorldQuaternion(wq);
    return invInnerQuat.clone().multiply(wq).normalize();
  };

  for (const b of mappedList) {
    const pQuat = b.parent ? getWorldQuatInInner(b.parent) : new THREE.Quaternion();
    restMap.set(b, {
      restLocalQuat: b.quaternion.clone(),
      restLocalPos: b.position.clone(),
      restParentWorldQuat: pQuat,
      restParentWorldQuatInv: pQuat.clone().invert(),
    });
  }

  // Matriz inversa do pai da pelvis para traduzir bob/agachar/queda na escala certa (cm vs m)
  const pelvisParentInvMat = new THREE.Matrix4();
  if (rig.pelvis.parent) {
    mInInner.multiplyMatrices(invInner, rig.pelvis.parent.matrixWorld);
    pelvisParentInvMat.copy(mInInner).invert();
  }
  // Remove translacao da matriz inversa (queremos transformar apenas vetores de deslocamento)
  const pelvisParentDeltaMat = pelvisParentInvMat.clone().setPosition(0, 0, 0);

  const q = (axis: THREE.Vector3, angle: number) =>
    new THREE.Quaternion().setFromAxisAngle(axis, angle);

  // Aplica a rotacao desejada `D_target` (acumulada em espaco `inner`) dado `D_parent` do ancestral
  const applyBoneWorldDelta = (
    bone: THREE.Bone | undefined,
    dParent: THREE.Quaternion,
    dTarget: THREE.Quaternion
  ): THREE.Quaternion => {
    if (!bone) return dParent;
    const st = restMap.get(bone);
    if (!st) return dTarget;
    // q_local = W_parent_rest^-1 * (D_parent^-1 * D_target) * W_parent_rest * q_rest
    const dStep = dParent.clone().invert().multiply(dTarget);
    bone.quaternion
      .copy(st.restParentWorldQuatInv)
      .multiply(dStep)
      .multiply(st.restParentWorldQuat)
      .multiply(st.restLocalQuat);
    return dTarget;
  };

  // Detecta se os bracos estao em T-pose horizontal para abaixar suavemente
  const armFlexAxis = L.clone().negate().normalize();
  const computeArmSetup = (uarm?: THREE.Bone, fore?: THREE.Bone, hand?: THREE.Bone) => {
    if (!uarm) return { drop: new THREE.Quaternion(), poseScale: 1 };
    const pU = bonePosInInner.get(uarm)!;
    const tipBone = hand || fore;
    const pTip = tipBone ? bonePosInInner.get(tipBone) : null;
    if (!pTip || pTip.distanceToSquared(pU) < 1e-6) {
      return { drop: new THREE.Quaternion(), poseScale: 1 };
    }
    const dir = pTip.clone().sub(pU).normalize();
    const down = U.clone().negate();
    const lateralAlign = Math.abs(dir.dot(L));
    const upAlign = dir.dot(U);
    const fwdAlign = dir.dot(F);
    const elevation = Math.acos(clamp(dir.dot(down), -1, 1));
    const dropAxis = dir.clone().cross(down);
    const isHorizontalTPose =
      lateralAlign > 0.78 &&
      Math.abs(upAlign) < 0.4 &&
      Math.abs(fwdAlign) < 0.4 &&
      dropAxis.lengthSq() > 1e-6;
    const drop = isHorizontalTPose
      ? q(dropAxis.normalize(), (elevation - 0.36) * 0.82)
      : new THREE.Quaternion();
    const isPosed = !isHorizontalTPose && (upAlign > -0.15 || fwdAlign > 0.35);
    return { drop, poseScale: isPosed ? 0.25 : 1 };
  };

  const armSetupL = computeArmSetup(rig.uarmL, rig.foreL, rig.handL);
  const armSetupR = computeArmSetup(rig.uarmR, rig.foreR, rig.handR);
  const hipRel = Math.max(0.2 * H, (bonePosInInner.get(rig.pelvis)?.dot(U) ?? hMin + 0.48 * H) - hMin);
  const pelvisRestLocalPos = restMap.get(rig.pelvis)!.restLocalPos.clone();

  let t = 0;
  let phase = 0;
  let walking = false;
  let running = false;
  let alert = false;
  let talking = false;
  let dead = false;
  let speedCps = 2.3;
  let walkB = 0;
  let runB = 0;
  let alertB = 0;
  let talkB = 0;
  let deadK = 0;
  let oneShot: { kind: 'attack' | 'hit'; t: number; dur: number } | null = null;
  const deltaWorld = new THREE.Vector3();

  const update = (dt: number) => {
    const step = Math.min(dt, 0.1);
    t += step;
    walkB = damp(walkB, walking && !dead ? 1 : 0, 10, step);
    runB = damp(runB, walking && running && !dead ? 1 : 0, 8, step);
    alertB = damp(alertB, alert && !dead ? 1 : 0, 6, step);
    talkB = damp(talkB, talking && !dead ? 1 : 0, 5, step);
    deadK = damp(deadK, dead ? 1 : 0, dead ? 4.2 : 3, step);
    if (walkB > 0.02) {
      const cyclesPerSec = clamp(speedCps / 1.75, 0.65, 2.8);
      phase += step * cyclesPerSec * Math.PI * 2;
    }

    let atkW = 0;
    let atkP = 0;
    let hitW = 0;
    if (oneShot) {
      oneShot.t += step;
      const p01 = oneShot.t / oneShot.dur;
      if (p01 >= 1) {
        oneShot = null;
      } else if (oneShot.kind === 'attack') {
        atkP = p01;
        atkW = Math.min(1, p01 / 0.08, (1 - p01) / 0.15);
      } else {
        hitW = Math.sin(p01 * Math.PI);
      }
    }
    atkW = clamp(atkW, 0, 1);

    const idle = Math.max(0, 1 - walkB);
    const fall = smooth(deadK);
    const run = runB;

    const sinL = Math.sin(phase);
    const sinR = Math.sin(phase + Math.PI);
    const cosL = Math.cos(phase);
    const cosR = Math.cos(phase + Math.PI);

    const legSwing = lerp(0.36, 0.62, run) * walkB;
    const kneeFlexAmp = lerp(0.55, 0.92, run) * walkB;
    const armSwingAmp = lerp(0.36, 0.72, run) * walkB;
    const bobAmp = (0.014 + 0.015 * run) * H * walkB;
    const crouch = alertB * 0.8;
    const lean =
      run * 0.2 +
      alertB * 0.14 +
      atkW *
        (atkP < 0.35
          ? -0.12 * smooth(atkP / 0.35)
          : 0.3 * smooth((atkP - 0.35) / 0.25)) -
      hitW * 0.42;
    const breath = Math.sin(t * 1.8) * 0.018 * idle;
    const idleLook = Math.sin(t * 0.65) * 0.08 * idle * (1 - alertB);

    // ---- Pelvis ----
    const pelvisTwist = Math.sin(phase) * 0.1 * walkB * (1 + run * 0.45);
    const pelvisSway = Math.cos(phase) * 0.011 * H * walkB;
    const attackTwist =
      atkW *
      (atkP < 0.35
        ? lerp(0, -0.5, smooth(atkP / 0.35))
        : atkP < 0.6
          ? lerp(-0.5, 0.6, smooth((atkP - 0.35) / 0.25))
          : lerp(0.6, 0, smooth((atkP - 0.6) / 0.4)));
    const identityQ = new THREE.Quaternion();
    const dPelvis = q(L, -Math.PI * 0.5 * fall).multiply(q(U, pelvisTwist + attackTwist * 0.38));
    applyBoneWorldDelta(rig.pelvis, identityQ, dPelvis);

    const bob = bobAmp * 0.5 * (1 + Math.cos(2 * phase));
    const lunge =
      atkW *
      (atkP > 0.3 && atkP < 0.7 ? 0.11 * H * Math.sin(((atkP - 0.3) / 0.4) * Math.PI) : 0);
    const dropDown = crouch * 0.065 * hipRel + fall * Math.max(0, hipRel - 0.08 * H);
    deltaWorld
      .set(0, 0, 0)
      .addScaledVector(L, pelvisSway)
      .addScaledVector(U, bob - dropDown)
      .addScaledVector(F, lunge - hitW * 0.045 * H)
      .applyMatrix4(pelvisParentDeltaMat);
    rig.pelvis.position.copy(pelvisRestLocalPos).add(deltaWorld);

    // ---- Coluna / Peito / Cabeca ----
    const dSpine = q(L, lean * 0.5).multiply(dPelvis);
    const afterSpine = applyBoneWorldDelta(rig.spine, dPelvis, dSpine);
    const chestTwist = -Math.sin(phase) * 0.12 * walkB + attackTwist * 0.55;
    const dChest = q(U, chestTwist).multiply(q(L, lean * 0.42 + breath)).multiply(afterSpine);
    const afterChest = applyBoneWorldDelta(rig.chest, afterSpine, dChest);
    const afterNeck = applyBoneWorldDelta(rig.neck, afterChest, afterChest);
    const nod = Math.sin(t * 2.4) * 0.07 * talkB;
    const dHead = q(L, -lean * 0.65 + nod - hitW * 0.28)
      .multiply(q(U, -chestTwist * 0.5 + idleLook))
      .multiply(afterNeck);
    applyBoneWorldDelta(rig.head, afterNeck, dHead);

    // ---- Bracos ----
    const animateArm = (
      isRight: boolean,
      uarm: THREE.Bone | undefined,
      fore: THREE.Bone | undefined,
      hand: THREE.Bone | undefined,
      setup: { drop: THREE.Quaternion; poseScale: number }
    ) => {
      if (!uarm) return;
      const armSin = isRight ? sinL : sinR;
      const ps = setup.poseScale;
      let swing = armSwingAmp * armSin * ps;
      let elbow = (lerp(0.18, 0.85, run) * walkB + 0.08 * idle) * ps;
      swing += alertB * 0.45 * ps;
      elbow += alertB * 0.8 * ps;
      if (isRight) {
        swing += talkB * (0.42 + 0.18 * Math.sin(t * 2.6)) * ps;
        elbow += talkB * (0.65 + 0.28 * Math.sin(t * 3.4 + 1)) * ps;
      }
      if (atkW > 0) {
        if (isRight) {
          const sw =
            atkP < 0.35
              ? lerp(0, -1.0, smooth(atkP / 0.35))
              : atkP < 0.6
                ? lerp(-1.0, 1.5, smooth((atkP - 0.35) / 0.25))
                : lerp(1.5, 0, smooth((atkP - 0.6) / 0.4));
          const el =
            atkP < 0.35
              ? lerp(0, 1.1, smooth(atkP / 0.35))
              : atkP < 0.6
                ? lerp(1.1, 0.2, smooth((atkP - 0.35) / 0.25))
                : lerp(0.2, 0, smooth((atkP - 0.6) / 0.4));
          swing = lerp(swing, sw * Math.max(0.45, ps), atkW);
          elbow = lerp(elbow, el * Math.max(0.45, ps), atkW);
        } else {
          swing = lerp(swing, 0.42 * ps, atkW);
          elbow = lerp(elbow, 0.8 * ps, atkW);
        }
      }
      swing -= hitW * 0.5 * ps;
      swing = lerp(swing, -0.45 * ps, fall);
      elbow = lerp(elbow, 0.15 * ps, fall);

      const dUarm = q(armFlexAxis, swing).multiply(setup.drop).multiply(afterChest);
      const afterUarm = applyBoneWorldDelta(uarm, afterChest, dUarm);
      const dFore = q(armFlexAxis, elbow).multiply(afterUarm);
      const afterFore = applyBoneWorldDelta(fore, afterUarm, dFore);
      const wristRoll =
        Math.sin(t * 1.8 + (isRight ? 0.8 : 0)) * 0.03 * idle + talkB * (isRight ? 0.1 : 0.03);
      applyBoneWorldDelta(hand, afterFore, q(F, wristRoll).multiply(afterFore));
    };
    animateArm(false, rig.uarmL, rig.foreL, rig.handL, armSetupL);
    animateArm(true, rig.uarmR, rig.foreR, rig.handR, armSetupR);

    // ---- Pernas ----
    const animateLeg = (
      isLeft: boolean,
      thigh: THREE.Bone,
      shin: THREE.Bone | undefined,
      foot: THREE.Bone | undefined
    ) => {
      const s = isLeft ? sinL : sinR;
      const c = isLeft ? cosL : cosR;
      let thighA = legSwing * s;
      const swingKnee = kneeFlexAmp * Math.max(0, c);
      const pushOffKnee = kneeFlexAmp * 0.26 * Math.max(0, -s);
      let kneeA = swingKnee + pushOffKnee;
      thighA += crouch * 0.32;
      kneeA += crouch * 0.65;
      thighA = lerp(thighA, 0.1, fall);
      kneeA = lerp(kneeA, 0.22, fall);

      const dThigh = q(L, -thighA).multiply(dPelvis);
      const afterThigh = applyBoneWorldDelta(thigh, dPelvis, dThigh);
      const dShin = q(L, kneeA).multiply(afterThigh);
      const afterShin = applyBoneWorldDelta(shin, afterThigh, dShin);
      const footLevel = c <= 0 ? 0.9 : 0.52;
      const dFoot = q(L, (thighA - kneeA) * footLevel).multiply(afterShin);
      applyBoneWorldDelta(foot, afterShin, dFoot);
    };
    animateLeg(true, rig.thighL, rig.shinL, rig.footL);
    animateLeg(false, rig.thighR, rig.shinR, rig.footR);
  };

  update(0);
  inner.userData.nativeRigAnimated = true;
  inner.userData.autoRigRootBone = rig.pelvis;
  console.log(
    `[NativeSkeleton] Animador nativo ativado (${bones.length} ossos; pelvis=${rig.pelvis.name}, thighL=${rig.thighL.name}, thighR=${rig.thighR.name})`
  );

  return {
    mixer: {
      update,
      stopAllAction: () => {
        walking = false;
        running = false;
        alert = false;
        talking = false;
        oneShot = null;
      },
    } as unknown as THREE.AnimationMixer,
    hasWalkClip: true,
    hasRunClip: true,
    hasTalkClip: true,
    hasAlertClip: true,
    hasAttackClip: true,
    hasHitClip: true,
    hasDeathClip: true,
    get isWalking() {
      return walking;
    },
    get isTalking() {
      return talking;
    },
    setWalking(value: boolean) {
      walking = value;
    },
    setRunning(value: boolean) {
      running = value;
    },
    setLocomotionSpeed(cellsPerSec: number) {
      if (cellsPerSec > 0.3) speedCps = cellsPerSec;
    },
    setAlert(value: boolean) {
      alert = value;
    },
    setTalking(value: boolean) {
      talking = value;
    },
    playAttack() {
      if (dead) return false;
      oneShot = { kind: 'attack', t: 0, dur: 0.75 };
      return true;
    },
    playHit() {
      if (dead || (oneShot && oneShot.kind === 'attack')) return false;
      oneShot = { kind: 'hit', t: 0, dur: 0.45 };
      return true;
    },
    setDead(value: boolean) {
      dead = value;
      if (value) oneShot = null;
    },
  };
}
