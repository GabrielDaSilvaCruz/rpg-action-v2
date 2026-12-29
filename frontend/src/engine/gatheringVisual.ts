import * as THREE from 'three';
import type { MiniatureData } from '../types/vtt';
import { GATHER } from '../utils/gathering';
import { createGatheringRig } from './gatheringRig';
import { loadAndParseAsset } from './modelNormalizer';

type FishModel = {
  group: THREE.Group;
  tailPivot: THREE.Group;
  finL: THREE.Mesh;
  finR: THREE.Mesh;
};
type VisualFrame = {
  actor: MiniatureData;
  body: THREE.Group;
  model?: THREE.Object3D;
  rock?: THREE.Object3D;
  waterY: number;
  time: number;
  camera?: THREE.Camera;
};

const { lerp, clamp, smoothstep } = THREE.MathUtils;
const ease = (value: number, start = 0, end = 1) => smoothstep(value, start, end);
const vec = () => new THREE.Vector3();
const up = vec().set(0, 1, 0);
const right = vec().set(1, 0, 0);

// O centro de cada célula é um vértice da malha do mar (aShore = 0).
// Mesmas ondas do material oceanWaterMaterial, inclusive a fase do vento.
function wave(x: number, z: number, time: number) {
  return Math.sin(x * 1.15 + z * 0.65 + time * 1.95) * 0.022
    + Math.cos(z * 1.45 - x * 0.85 + time * 1.45) * 0.015
    + Math.sin((x + z) * 2.15 - time * 2.35) * 0.008;
}

export function createGatheringVisual(makeFish: (index: number) => FishModel) {
  const group = new THREE.Group();
  const fishing = new THREE.Group();
  const mining = new THREE.Group();
  group.add(fishing, mining);
  const resources = new Set<THREE.BufferGeometry | THREE.Material>();
  const own = <T extends THREE.BufferGeometry | THREE.Material>(resource: T) => {
    resources.add(resource);
    return resource;
  };
  function mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material,
                x = 0, y = 0, z = 0) {
    const part = new THREE.Mesh(own(geo), own(material));
    part.position.set(x, y, z);
    parent.add(part);
    return part;
  }
  function surface(color: number, metalness = 0, roughness = 0.58) {
    return new THREE.MeshStandardMaterial({ color, metalness, roughness });
  }
  const dark = surface(0x192835, 0.32);
  const brass = surface(0xffbd56, 0.56, 0.32);
  const wood = surface(0x9f5830);
  const ivory = surface(0xfff3d6);
  const rod = new THREE.Group();
  fishing.add(rod);
  mesh(rod, new THREE.CylinderGeometry(0.034, 0.04, 0.42, 10), wood, 0, -0.035);
  for (const y of [-0.25, -0.13, 0.155]) {
    mesh(rod, new THREE.CylinderGeometry(0.041, 0.041, 0.031, 10), brass, 0, y);
  }
  mesh(rod, new THREE.CylinderGeometry(0.075, 0.075, 0.085, 16), dark, 0.045, 0.085, 0.055).rotation.z = Math.PI / 2;
  const reel = mesh(rod, new THREE.CylinderGeometry(0.052, 0.052, 0.098, 14), brass, 0.045, 0.085, 0.055);
  reel.rotation.set(0, 0, Math.PI / 2, 'ZXY');
  mesh(reel, new THREE.CylinderGeometry(0.012, 0.012, 0.064, 6), dark, 0.042, -0.07);
  const sections: THREE.Group[] = [];
  let parent = rod;
  for (let i = 0; i < 5; i++) {
    const link = new THREE.Group();
    link.position.y = i ? 0.29 : 0.16;
    parent.add(link);
    sections.push(link);
    const radius = 0.026 - i * 0.0035;
    mesh(link, new THREE.CylinderGeometry(radius - 0.0035, radius, 0.294, 9), dark, 0, 0.145);
    mesh(link, new THREE.CylinderGeometry(radius, radius, 0.031, 9), brass, 0, 0.276);
    mesh(link, new THREE.TorusGeometry(0.016, 0.004, 5, 10), brass, 0, 0.287, 0.023).rotation.x = Math.PI / 2;
    parent = link;
  }
  const lineSegments = 24;
  const points = new THREE.BufferAttribute(new Float32Array((lineSegments + 1) * 3), 3);
  points.setUsage(THREE.DynamicDrawUsage);
  const line = new THREE.Line(
    own(new THREE.BufferGeometry().setAttribute('position', points)),
    own(new THREE.LineBasicMaterial({ color: 0xfff7d6, transparent: true, opacity: 0.92, depthWrite: false }))
  );
  line.frustumCulled = false;
  line.renderOrder = 3;
  const bobber = new THREE.Group();
  fishing.add(line, bobber);
  const red = surface(0xfa4521, 0.05, 0.32);
  mesh(bobber, new THREE.SphereGeometry(0.069, 16, 12), ivory).scale.y = 1.15;
  mesh(bobber, new THREE.SphereGeometry(0.07, 16, 8, 0, 2 * Math.PI, 0, Math.PI / 2), red).scale.y = 1.15;
  mesh(bobber, new THREE.CylinderGeometry(0.012, 0.014, 0.085, 8), dark, 0, 0.103);
  mesh(bobber, new THREE.SphereGeometry(0.021, 8, 6), red, 0, 0.15);
  const bait = mesh(bobber, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    vec().set(-0.042, 0, 0), vec().set(0, -0.032, 0), vec().set(0.03, 0.025, 0), vec().set(0.052, 0, 0),
  ]), 12, 0.012, 6, false), surface(0xef8866), 0, -0.096);
  let fishIndex = 0;
  let fish = makeFish(fishIndex);
  fishing.add(fish.group);
  const rings = [0, 1, 2].map(() => {
    const material = new THREE.MeshBasicMaterial({ color: 0xdafaff, side: THREE.DoubleSide, transparent: true, depthWrite: false });
    const ring = mesh(fishing, new THREE.RingGeometry(0.94, 1, 48), material);
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 4;
    return { ring, material };
  });

  // A origem do GLB fica no cabo. A ponta esquerda da lâmina é o ponto de contato.
  const pick = new THREE.Group();
  const bronze = new THREE.Group();
  bronze.position.y = 0.255;
  bronze.rotation.y = Math.PI / 2;
  pick.add(bronze);
  mining.add(pick);
  const backup = new THREE.Group();
  bronze.add(backup);
  mesh(backup, new THREE.CylinderGeometry(0.037, 0.033, 1.13, 9), wood, 0, 0.063);
  const headPath = new THREE.CatmullRomCurve3([
    vec().set(-0.41, 0.492, 0), vec().set(-0.22, 0.604, 0), vec().set(0, 0.625, 0),
    vec().set(0.22, 0.604, 0), vec().set(0.41, 0.492, 0),
  ]);
  mesh(backup, new THREE.TubeGeometry(headPath, 14, 0.049, 6), dark);
  mesh(backup, new THREE.CylinderGeometry(0.065, 0.07, 0.13, 8), brass, 0, 0.55);

  let disposed = false;
  let loading = false;
  function loadPick() {
    if (loading) return;
    loading = true;
    void loadAndParseAsset('glb', undefined, '/models/quaternius/weapons/pickaxe_bronze.glb')
      .then(source => {
        if (disposed) return;
        bronze.remove(backup);
        bronze.add(source.clone(true));
      }).catch(() => { /* O modelo de reserva mantém a mesma empunhadura e ponta. */ });
  }
  const chips = new THREE.Group();
  group.add(chips);
  const spark = new THREE.MeshBasicMaterial({ color: 0xffce62 });
  const spray = new THREE.MeshBasicMaterial({ color: 0xc8f8ff });
  const stone = surface(0x756655);
  const chipGeo = new THREE.OctahedronGeometry(1);
  for (let i = 0; i < 14; i++) mesh(chips, chipGeo, i % 2 ? stone : spark);
  own(spray);
  function burst(origin: THREE.Vector3, t: number, water: boolean) {
    chips.visible = t >= 0 && t < 1;
    if (!chips.visible) return;
    chips.position.copy(origin);
    chips.children.forEach((part, i) => {
      const angle = i * 2.4;
      const radius = (0.21 + (i % 5) * 0.135) * t;
      const height = (0.62 + (i % 3) * 0.4) * t - (water ? 1.42 : 1.8) * t * t;
      part.position.set(Math.sin(angle) * radius, height, Math.cos(angle) * radius);
      const hot = i % 2 === 0;
      (part as THREE.Mesh).material = water ? spray : hot ? spark : stone;
      const size = (1 - t) * (water ? 0.025 : hot ? 0.023 : 0.065);
      part.scale.set(size, size * (water ? 1.6 : hot ? 3.8 : 1.2), size);
      part.rotation.set(i + t * 9, angle, t * 6);
    });
  }

  const grip = vec(), second = vec(), tip = vec(), water = vec(), end = vec();
  const release = vec();
  let released = false;
  const front = vec(), across = vec(), origin = vec(), direction = vec();
  const yawQ = new THREE.Quaternion(), pitchQ = new THREE.Quaternion();
  const impact = vec(), contact = vec(), center = vec();
  const raycaster = new THREE.Raycaster();
  let lastStrike = -1;
  let equippedAt: number | undefined;
  let rig: ReturnType<typeof createGatheringRig> | undefined;
  let size = 1;
  let yaw = 0;

  function local(out: THREE.Vector3, x: number, y: number, z: number) {
    return out.copy(origin).addScaledVector(across, size * x).addScaledVector(up, size * y).addScaledVector(front, size * z);
  }
  function animateFishing(frame: VisualFrame, age: number) {
    const { actor, time, camera, waterY } = frame;
    const phase = actor.activityPhase;
    const preparing = phase === 'bait';
    const casting = phase === 'cast';
    const biting = phase === 'bite';
    const reeling = phase === 'reel';
    const target = actor.activityTarget!;
    const index = target.fishIndex ?? 0;
    if (index !== fishIndex && Number.isSafeInteger(index) && index >= 0) {
      fishing.remove(fish.group);
      fishIndex = index;
      fish = makeFish(index);
      fishing.add(fish.group);
    }
    const cast = casting ? clamp(age / GATHER.cast, 0, 1) : preparing ? 0 : 1;
    const reelT = reeling ? clamp(age / GATHER.reel, 0, 1) : 0;
    const equip = preparing ? ease(age, 0, 380) : 1;
    const wind = ease(cast, 0, 0.28);
    const throwRod = ease(cast, 0.28, 0.52);
    const flight = clamp((cast - 0.49) / 0.51, 0, 1);
    const pull = ease(reelT, 0, 0.26);
    const land = ease(reelT, 0.55, 0.87);
    const tension = biting ? ease(age, 0, 140) : reeling ? 1 - pull : 0;
    const kick = Math.sin(time * 18) * tension;
    const rest = Math.sin(time * 2.3) * 0.016;
    const lift = wind - throwRod;
    const pitch = 0.82 - 1.68 * wind + 2.22 * throwRod - 0.27 * ease(cast, 0.52, 0.83)
      + rest + 0.19 * tension + kick * 0.042 - 1.02 * pull + 0.46 * land;
    rig?.begin(yaw, 0.1 - 0.25 * lift + 0.12 * throwRod - 0.33 * pull + 0.18 * land,
      -0.18 * lift + 0.12 * throwRod, 0.22);
    local(grip, -0.12 - 0.12 * lift, 0.88 + 0.39 * lift + 0.19 * pull + rest,
      0.32 - 0.24 * lift + 0.07 * throwRod - 0.11 * pull);
    if (camera) {
      grip.set(0.23, -0.26 + lift * 0.16 + pull * 0.08, -0.54).applyMatrix4(camera.matrixWorld);
    } else rig?.right(grip, equip);
    rod.position.copy(grip);
    rod.scale.setScalar(size);
    rod.quaternion.copy(yawQ).multiply(pitchQ.setFromAxisAngle(right, pitch));
    const flex = 0.028 + 0.1 * tension + 0.07 * Math.sin(Math.PI * pull) - 0.12 * Math.sin(Math.PI * throwRod);
    sections.forEach((section, i) => { section.rotation.x = flex * (i + 1) / 5; });
    reel.rotation.y = reelT * Math.PI * 14;
    parent.localToWorld(tip.set(0, 0.287, 0.023));
    water.set(target.x, waterY + wave(target.x, target.z, time), target.z);
    const float = bobber.position;
    const dip = 0.145 * tension + 0.022 * kick;
    float.copy(water);
    float.y += 0.008 - dip;
    if (preparing || casting) {
      local(second, 0.088, 0.89 + 0.085 * equip, 0.35);
      if (camera) second.set(-0.065, -0.19, -0.58).applyMatrix4(camera.matrixWorld);
      if (flight === 0) {
        released = false;
        const backswing = ease(cast, 0, 0.38);
        float.copy(second).lerp(tip, backswing);
        float.addScaledVector(across, -0.3 * size * Math.sin(backswing * Math.PI));
        float.y += (0.09 - 0.38 * backswing) * size;
      } else {
        // Depois da soltura só a linha segue a vara. A boia faz um arco independente.
        if (!released) {
          release.copy(tip).addScaledVector(up, -0.29 * size);
          released = true;
        }
        float.copy(release).lerp(water, flight);
        float.y += 3.3 * flight * (1 - flight);
      }
    } else if (reeling) {
      local(second, 0.16, 1.19, 0.38);
      if (camera) second.set(-0.14, -0.035, -0.85).applyMatrix4(camera.matrixWorld);
      const retrieve = ease(reelT, 0.065, 0.83);
      float.lerp(second, retrieve);
      float.y += 0.78 * Math.sin(retrieve * Math.PI);
    }
    bobber.rotation.z = kick * 0.3 + rest * 4;
    bobber.scale.setScalar(0.55 + 0.45 * equip);
    bait.visible = !biting && !reeling;
    if (!camera) {
      rod.localToWorld(second.set(0.103 + Math.cos(reel.rotation.y) * 0.037, 0.09, 0.055 + Math.sin(reel.rotation.y) * 0.037));
      if (preparing) {
        local(end, 0.095, 0.8 + 0.17 * equip, 0.35 + 0.035 * Math.sin(age * 0.013));
        second.lerp(end, ease(age, 180, 540) * (1 - ease(age, 740, GATHER.bait)));
      } else if (reeling) {
        end.copy(float);
        end.y -= 0.18;
        second.lerp(end, land);
      }
      rig?.left(second, equip);
      rig?.holdTool(rod.quaternion, equip, preparing ? ease(age, 740, GATHER.bait) * 0.5 : 0.5 - land * 0.25);
    }
    // Linha em espaço mundial, presa à última argola e à antena da boia.
    bobber.localToWorld(end.set(0, 0.15, 0));
    const slack = (0.12 + 0.27 * Math.sin(Math.PI * flight)) * (1 - 0.93 * tension) * (1 - 0.86 * pull);
    for (let i = 0; i <= lineSegments; i++) {
      const f = i / lineSegments;
      points.setXYZ(i, lerp(tip.x, end.x, f), lerp(tip.y, end.y, f) - 4 * slack * f * (1 - f), lerp(tip.z, end.z, f));
    }
    points.needsUpdate = true;

    const splash = phase === 'waiting' || biting || reeling;
    const splashAge = reeling ? age - 155 : age;
    burst(water, splash ? splashAge / 480 : -1, true);
    rings.forEach(({ ring, material }, i) => {
      const t = (age - i * 360) / (biting ? 840 : 1480);
      ring.visible = splash && t >= 0 && (!reeling || t < 1 && !i);
      if (!ring.visible) return;
      const p = t % 1;
      ring.position.copy(water);
      ring.position.y += 0.01;
      ring.scale.setScalar(0.078 + p * (biting ? 0.59 : 0.44));
      material.opacity = (1 - p) * (biting ? 0.95 : 0.69);
    });

    // Mantém o mesmo peixe na água, no anzol e no ar. +Z local aponta para a boca.
    const fishBody = fish.group;
    fishBody.visible = true;
    const approach = biting || reeling ? 1 : phase === 'waiting' ? ease(age, 160, 2120) : 0;
    const orbit = 0.09 + 0.23 * (1 - approach);
    // A órbita termina de frente para a isca, independentemente do tempo da sessão.
    const swimMs = preparing ? Math.min(age, GATHER.bait) - GATHER.bait - GATHER.cast
      : casting ? Math.min(age, GATHER.cast) - GATHER.cast
      : phase === 'waiting' ? Math.min(age, 2120) : 2120;
    const angle = (swimMs - 2120) * 0.00165;
    const swim = Math.sin(time * (biting || reeling ? 21 : 9));
    const hanging = ease(reelT, 0.07, 0.32);
    const fishSize = 0.94 + 0.14 * hanging;
    fishBody.scale.setScalar(fishSize);
    fishBody.rotation.order = 'YXZ';
    fishBody.rotation.set(-0.16 * approach - hanging * (1.21 + swim * 0.13),
      yaw + Math.PI * 0.5 + angle + swim * (0.11 + 0.24 * hanging),
      swim * (0.08 + 0.24 * hanging));
    direction.set(0, 0, 0.262 * fishSize).applyQuaternion(fishBody.quaternion);
    fishBody.position.copy(water).addScaledVector(across, orbit * Math.sin(angle)).addScaledVector(front, orbit * Math.cos(angle));
    fishBody.position.y -= 0.155 + 0.025 * Math.sin(angle * 1.3);
    bobber.localToWorld(end.set(0, -0.096, 0)).sub(direction);
    fishBody.position.lerp(end, approach);
    fish.tailPivot.rotation.y = swim * (0.46 + tension * 0.26);
    fish.finL.rotation.x = swim * 0.28;
    fish.finR.rotation.x = -fish.finL.rotation.x;
  }

  // Mira a face exposta do modelo na escala anterior ao impacto. Um alvo por golpe.
  function findContact(frame: VisualFrame, sequence: number) {
    const { rock, actor } = frame;
    const target = actor.activityTarget!;
    impact.set(target.x, origin.y + 0.38, target.z);
    if (!rock) return;
    rock.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(rock, true);
    if (box.isEmpty()) return;
    box.getCenter(center);
    center.y = lerp(box.min.y, box.max.y, 0.55);
    center.addScaledVector(across, Math.sin(sequence) * 0.06);
    local(contact, 0, 1.65, 0.35);
    raycaster.set(contact, direction.subVectors(center, contact).normalize());
    const hit = raycaster.intersectObject(rock, true).find(h => (h.object as THREE.Mesh).isMesh && !h.object.userData.crackStage);
    impact.copy(hit?.point ?? center);
  }
  function animateMining(frame: VisualFrame, age: number) {
    const { actor, camera } = frame;
    if (!loading) loadPick();
    const ready = actor.activityPhase === 'ready';
    const sequence = actor.activityPhaseStartedAt || 0;
    if (!ready && sequence !== lastStrike) {
      findContact(frame, sequence);
      lastStrike = sequence;
    }
    const lift = ready ? 0 : ease(age, 0, 420);
    const fall = ready ? 0 : ease(age, 414, GATHER.impact);
    const recovery = ready ? 0 : ease(age, GATHER.impact + 65, GATHER.strike);
    const wind = lift - fall;
    const hit = fall - recovery;
    const bounce = Math.sin(ease(age, GATHER.impact, GATHER.impact + 210) * Math.PI) * fall;
    equippedAt ??= frame.time - age / 1000;
    const blend = ease(frame.time - equippedAt, 0, 0.175);
    rig?.begin(yaw, 0.09 - 0.22 * wind + 0.53 * hit, -0.51 * wind + 0.23 * hit, 0.35 + 0.16 * hit);
    local(grip, -0.11 - 0.08 * wind, 0.85 + 0.42 * wind, 0.32 - 0.09 * wind);
    if (camera) grip.set(0.24, -0.24 + 0.22 * wind, -0.42).applyMatrix4(camera.matrixWorld);
    if (!ready) {
      // Mantém o cabo rígido e desliza a pegada ao longo dele conforme a pedra diminui.
      const distance = direction.subVectors(impact, origin).dot(front) / size;
      local(contact, -0.2, 0.84, clamp(distance - 0.66, 0.16, 0.49));
      grip.lerp(contact, hit);
    }
    if (!camera) rig?.right(grip, blend);
    pick.position.copy(grip);
    let strikeAngle = 0;
    let turn = 0;
    let toolScale = size;
    bronze.position.y = 0.255;
    if (hit > 0) {
      direction.subVectors(impact, grip);
      const reach = direction.length() / size;
      const extension = clamp(Math.sqrt(Math.max(0, reach * reach - 0.41 ** 2)), 0.48, 0.91);
      bronze.position.y = lerp(0.255, extension - 0.492, hit);
      toolScale *= lerp(1, reach / Math.hypot(extension, 0.41), hit);
      turn = Math.atan2(direction.dot(across), direction.dot(front)) * hit;
      strikeAngle = Math.atan2(Math.hypot(direction.x, direction.z), direction.y) - Math.atan2(0.41, extension);
    }
    const pitch = lerp(0.64 - wind * 1.58, strikeAngle, hit) - bounce * 0.14;
    pick.scale.setScalar(toolScale);
    pick.quaternion.setFromAxisAngle(up, yaw + turn).multiply(pitchQ.setFromAxisAngle(right, pitch));
    pick.localToWorld(second.set(0, 0.14 + 0.015 * wind - 0.06 * hit, 0));
    if (!camera) {
      rig?.left(second, blend);
      rig?.holdTool(pick.quaternion, blend, blend);
    }
    burst(impact, ready ? -1 : (age - GATHER.impact) / 490, false);
  }

  return {
    group,
    restorePose() { rig?.restore(); },
    update(frame: VisualFrame) {
      const { actor, model, body, camera } = frame;
      if (rig?.model !== model) rig = model ? createGatheringRig(model) : undefined;
      const target = actor.activityTarget!;
      const fishingNow = actor.activityPose === 'fishing';
      group.visible = !!camera || body.visible;
      fishing.visible = fishingNow;
      mining.visible = !fishingNow;
      if (!group.visible) return;
      body.getWorldPosition(origin);
      size = clamp((model?.userData.normalizedHeight || 1.38) / 1.38, 0.55, 2.5);
      yaw = Math.atan2(target.x - target.originX, target.z - target.originZ);
      yawQ.setFromAxisAngle(up, yaw);
      front.set(Math.sin(yaw), 0, Math.cos(yaw));
      across.set(front.z, 0, -front.x);
      const age = Math.max(0, Date.now() - (actor.activityPhaseStartedAt || 0));
      if (fishingNow) animateFishing(frame, age);
      else animateMining(frame, age);
    },
    dispose() {
      disposed = true;
      rig?.restore();
      group.removeFromParent();
      resources.forEach(resource => resource.dispose());
    },
  };
}
