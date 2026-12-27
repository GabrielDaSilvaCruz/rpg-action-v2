import * as THREE from 'three';
import type { MiniatureData } from '../types/vtt';

const { lerp, smoothstep, clamp } = THREE.MathUtils;
const sitEnd = 0.4;
const duration = 2.12;

// O clipe de levantar do chão tem um rolamento. Só aproveitamos a pose de
// repouso dele. O mesmo percurso pode ser percorrido ao contrário a qualquer hora.
export function makeBedClip(seat: THREE.AnimationClip, supine: THREE.AnimationClip) {
  const rest = new Map(supine.tracks.map(track => [track.name, track]));
  const tracks = seat.tracks.map(track => {
    const lying = rest.get(track.name);
    const times = Array.from(track.times, t => t * sitEnd / seat.duration);
    const values = Array.from(track.values);
    const stride = track.getValueSize();
    if (!lying || (stride !== 3 && stride !== 4)) return track.clone().scale(sitEnd / seat.duration);
    const start = values.slice(-stride);
    const from = new THREE.Quaternion();
    const to = new THREE.Quaternion();
    if (stride === 4) {
      from.fromArray(start);
      to.fromArray(lying.values);
    }
    const q = new THREE.Quaternion();
    // Apoia nuca e ombros no travesseiro, com o queixo levemente recolhido.
    if (/^spine_01\./.test(track.name)) to.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.19));
    const thigh = /^thigh_/.test(track.name);
    const leg = /^(calf|foot|ball)_/.test(track.name);
    const flex = new THREE.Quaternion();
    const xAxis = new THREE.Vector3(1, 0, 0);
    const arm = /^(hand|upperarm|lowerarm|clavicle)_/.test(track.name);
    for (let i = 1; i <= 24; i++) {
      const t = sitEnd + (1 - sitEnd) * (i / 24);
      const weight = leg ? smoothstep(t, 0.44, 0.86) : arm ? smoothstep(t, 0.44, 0.95) : smoothstep(t, 0.51, 1);
      times.push(t);
      if (stride === 4) {
        q.slerpQuaternions(from, to, weight);
        // Eleva os joelhos antes de girar para que os calcanhares passem sobre a borda.
        if (thigh) {
          const lift = smoothstep(t, 0.4, 0.57) * (1 - smoothstep(t, 0.58, 0.89));
          q.multiply(flex.setFromAxisAngle(xAxis, -0.74 * lift));
        }
        values.push(q.x, q.y, q.z, q.w);
      } else {
        for (let j = 0; j < stride; j++) values.push(lerp(start[j], lying.values[j], weight));
      }
    }
    return stride === 4 ? new THREE.QuaternionKeyframeTrack(track.name, times, values)
      : new THREE.VectorKeyframeTrack(track.name, times, values);
  });
  return new THREE.AnimationClip('Bed_Rest', 1, tracks);
}

type Place = { x: number; z: number; rotationY: number };
type Bed = { group: THREE.Group; animVisual?: THREE.Object3D };

export function createBedMotion(body: THREE.Group, bed: MiniatureData, actor: MiniatureData) {
  const distance = Math.hypot(actor.x - body.position.x, actor.z - body.position.z);
  let p = distance < 0.12 ? 1 : 0;
  const floor = { x: body.position.x, z: body.position.z,
    rotationY: actor.restingSide ? bed.rotationY + actor.restingSide * Math.PI / 2 : body.rotation.y };
  const anchor = new THREE.Vector3();
  const hip = new THREE.Vector3();
  const head = new THREE.Vector3();
  const delta = new THREE.Vector3();
  let measured: THREE.Object3D | undefined;
  const bounds = new THREE.Box3();
  let height = 0, length = 0, bottom = 0;
  let rig: THREE.Object3D | undefined;
  let pelvis: THREE.Object3D | undefined, skull: THREE.Object3D | undefined;
  const lateral = (actor.x - bed.x) * Math.cos(bed.rotationY) - (actor.z - bed.z) * Math.sin(bed.rotationY);
  return {
    id: bed.id,
    get progress() { return p; },
    get bedsideYaw() { return floor.rotationY + Math.PI; },
    move(support: Bed, target: Place, lying: boolean, dt: number) {
      if (!lying) {
        floor.x = target.x;
        floor.z = target.z;
        floor.rotationY = target.rotationY;
      }
      p = clamp(p + (lying ? dt : -dt) / duration, 0, 1);
      const turn = smoothstep(p, 0.47, 0.84);
      const bedYaw = support.group.rotation.y;
      const angle = bedYaw - floor.rotationY;
      body.rotation.y = floor.rotationY + Math.atan2(Math.sin(angle), Math.cos(angle)) * turn;
      anchor.set(lateral, 0, 0);
      support.group.localToWorld(anchor);
      body.position.x = lerp(floor.x, anchor.x, turn);
      body.position.z = lerp(floor.z, anchor.z, turn);
    },
    align(visual: THREE.Object3D, support: Bed, baseY: number, hasClip: boolean, nativePose: boolean) {
      const surface = support.animVisual;
      if (surface && measured !== surface) {
        measured = surface;
        surface.updateWorldMatrix(true, true);
        bounds.setFromObject(surface, true);
        height = bounds.max.y - bounds.min.y;
        bottom = bounds.min.y - support.group.position.y;
        // O comprimento é medido no eixo do colchão, inclusive nas camas giradas.
        length = 0;
        const inverse = support.group.matrixWorld.clone().invert();
        const transform = new THREE.Matrix4();
        surface.traverse(node => {
          if (!(node instanceof THREE.Mesh)) return;
          if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
          transform.multiplyMatrices(inverse, node.matrixWorld);
          bounds.copy(node.geometry.boundingBox!).applyMatrix4(transform);
          length = Math.max(length, bounds.max.z - bounds.min.z);
        });
      }
      const mattress = support.group.position.y + bottom + (height > 0 ? height * 0.645 : 0.43);
      const size = (visual.userData.normalizedHeight || 1.38) / 1.38;
      const seated = smoothstep(p, 0.06, 0.34);
      const turn = smoothstep(p, 0.47, 0.84);
      const rest = smoothstep(p, 0.52, 1);
      if (rig !== visual) {
        rig = visual;
        pelvis = visual.getObjectByName('pelvis');
        skull = visual.getObjectByName('Head');
      }
      visual.position.set(0, baseY, 0);
      visual.rotation.set(0, 0, 0);
      if (!hasClip || !pelvis || !skull) {
        visual.rotation.x = nativePose ? 0 : -Math.PI * 0.5 * rest;
        visual.position.y = lerp(baseY, mattress - body.position.y + size * 0.13, seated);
        visual.position.z = nativePose ? 0 : size * 0.69 * rest;
        return;
      }
      body.worldToLocal(pelvis.getWorldPosition(hip));
      body.worldToLocal(skull.getWorldPosition(head));
      // Assenta a pelve na borda e desliza para o lugar reservado. O ponto
      // de referência final é a cabeça sobre o travesseiro, não a origem do GLB.
      delta.copy(anchor);
      delta.x = lerp(floor.x - Math.sin(floor.rotationY) * 0.34 * size, anchor.x, turn);
      delta.z = lerp(floor.z - Math.cos(floor.rotationY) * 0.34 * size, anchor.z, turn);
      delta.y = mattress + size * (0.096 + 0.045 * Math.sin(turn * Math.PI));
      body.worldToLocal(delta);
      delta.z += rest * (hip.z - head.z - (length || 2) * 0.31);
      visual.position.addScaledVector(delta.sub(hip), seated);
    },
  };
}
