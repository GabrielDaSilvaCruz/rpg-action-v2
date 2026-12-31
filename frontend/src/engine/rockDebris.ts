import * as T from 'three';
import { GATHER } from '../utils/gathering';
import { shadeProp } from './surfaceFinish';

type Strike = { center: T.Vector3; radius: number; normal: T.Vector3; impact: T.Vector3 };
type Chip = {
  position: T.Vector3; velocity: T.Vector3; spin: T.Vector3; rotation: T.Euler;
  scale: T.Vector3; color: T.Color; age: number; lifetime: number; asleep: boolean;
};
type Dust = { position: T.Vector3; drift: T.Vector3; radius: number; age: number };
const capacity = 160;
const colors = [0x60625a,0x74746c,0x85867e,0xa29e90,0x605e58,0x948f85,0x71726a];

// One scene-wide pool. Fragments have world positions independent of the
// miner, even after closing the activity or removing the depleted vein.
export function createRockDebris() {
  const group = new T.Group();
  group.visible = false;
  const parts: Chip[] = [], dust: Dust[] = [];
  const stone = new T.MeshStandardMaterial({ roughness: .93, flatShading: true });
  stone.name = 'Rocks';
  shadeProp(stone);
  const shard = new T.IcosahedronGeometry(1,0);
  const p = shard.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i,x+.31*y,y*(.8+.29*x),z+.22*x*y);
  }
  shard.computeVertexNormals();
  const chips = new T.InstancedMesh(shard,stone,capacity);
  chips.receiveShadow = true;
  const shadows = new T.InstancedMesh(new T.CircleGeometry(1,8).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({ color: 0x191a21, transparent: true, depthWrite: false, opacity: .32 }),capacity);
  const powder = new T.MeshBasicMaterial({ color: 0xb3aba0, transparent: true, depthWrite: false });
  powder.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 vDust; varying float vDensity;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', `
        vDust = position.xy;
        vDensity = instanceMatrix[2].z;
        vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
        mvPosition.xy += position.xy * instanceMatrix[0].x;
        gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = 'varying vec2 vDust; varying float vDensity;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
        diffuseColor.a *= vDensity * (1.-smoothstep(.03,1.,dot(vDust,vDust)));
        #include <opaque_fragment>`);
  };
  const clouds = new T.InstancedMesh(new T.PlaneGeometry(2,2),powder,48);
  const batches = [chips,shadows,clouds];
  for (const mesh of batches) {
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    group.add(mesh);
  }
  const transform = new T.Object3D();
  const scale = new T.Vector3();
  const matrix = new T.Matrix4();

  function burst({ center, normal, impact, radius }: Strike, stage: number) {
    const collapse = stage === GATHER.hits;
    const size = T.MathUtils.clamp(radius,.64,1.52);
    const count = collapse ? 62 : 9+stage*2;
    const random = Math.random;
    const facing = Math.atan2(normal.x,normal.z);
    for (let i = 0; i < count; i++) {
      const angle = facing + (random()-.5)*(collapse ? 2*Math.PI : 2.6);
      const direction = new T.Vector3(Math.sin(angle),0,Math.cos(angle));
      const r = size * (.019 + random()**2 * (collapse ? .094 : .052));
      const position = collapse ? center.clone().addScaledVector(direction,random()*.52*size)
        : impact.clone().addScaledVector(direction,random()*.06);
      position.y += (random()-.5)*size*(collapse ? .52 : .09);
      const speed = (.42+random()*1.49)*Math.sqrt(size);
      const velocity = direction.multiplyScalar(speed);
      velocity.y = (.48+random()*1.56) * (collapse ? .79 : 1);
      parts.push({
        position, velocity, rotation: new T.Euler(random()*6,random()*6,random()*6,'YXZ'),
        spin: new T.Vector3(random()-.5,random()-.5,random()-.5).multiplyScalar(27),
        scale: new T.Vector3(1.25,.45+random()*.55,.64+random()*.42).multiplyScalar(r),
        color: new T.Color(colors[i%colors.length]), age: 0,
        lifetime: (collapse ? 6 : 2.5) + random()*1.7, asleep: false,
      });
    }
    for (let i = 0; i < (collapse ? 19 : 8); i++) {
      const angle = facing + (random()-.5)*(collapse ? 6.28 : 2.8);
      const drift = new T.Vector3(Math.sin(angle),random()*.83,Math.cos(angle)).multiplyScalar(.32+random()*.82);
      const position = collapse ? center.clone().addScaledVector(drift,.48*size) : impact.clone();
      dust.push({ position, drift, radius: size*(.12+random()*.22), age: 0 });
    }
    parts.splice(0, Math.max(0,parts.length-capacity));
    dust.splice(0, Math.max(0,dust.length-clouds.instanceMatrix.count));
  }

  function step(dt: number, floorAt: (x: number,z: number) => number) {
    if (!parts.length && !dust.length) { group.visible = false; return; }
    group.visible = true;
    chips.count = shadows.count = clouds.count = 0;
    for (let i = parts.length-1; i >= 0; i--) {
      const chip = parts[i];
      chip.age += dt;
      if (chip.age >= chip.lifetime) { parts.splice(i,1); continue; }
      const { position: pos, velocity: v, rotation: rot, spin } = chip;
      const floor = floorAt(pos.x+v.x*dt,pos.z+v.z*dt);
      const rest = floor + chip.scale.y*.88;
      if (!chip.asleep) {
        pos.addScaledVector(v,dt);
        pos.y -= 4.905*dt*dt;
        v.y -= 9.81*dt;
        rot.x += spin.x*dt;
        rot.y += spin.y*dt;
        rot.z += spin.z*dt;
        if (pos.y <= rest && v.y < 0) {
          pos.y = rest;
          v.y *= -.32;
          v.x *= .57;
          v.z *= .57;
          spin.multiplyScalar(.47);
          chip.asleep = v.y < .42;
          if (chip.asleep) v.set(0,0,0);
        }
      }
      if (chip.asleep) {
        // A flake settles on its broad face after the last bounce.
        rot.x = T.MathUtils.damp(rot.x, Math.round(rot.x/Math.PI)*Math.PI, 18, dt);
        rot.z = T.MathUtils.damp(rot.z, Math.round(rot.z/Math.PI)*Math.PI, 18, dt);
      }
      const fade = T.MathUtils.smoothstep(chip.lifetime-chip.age,0,.62);
      transform.position.copy(pos);
      transform.rotation.copy(rot);
      transform.scale.copy(chip.scale).multiplyScalar(fade);
      transform.updateMatrix();
      chips.setColorAt(chips.count,chip.color);
      chips.setMatrixAt(chips.count++,transform.matrix);
      const contact = 1-T.MathUtils.smoothstep(pos.y-rest,0,.35);
      if (contact > 0) {
        scale.copy(transform.scale).multiplyScalar(contact);
        matrix.makeScale(scale.x,1,scale.z).setPosition(pos.x,floor+.005,pos.z);
        shadows.setMatrixAt(shadows.count++,matrix);
      }
    }
    for (let i = dust.length-1; i >= 0; i--) {
      const mote = dust[i];
      mote.age += dt;
      if (mote.age >= .74) { dust.splice(i,1); continue; }
      mote.position.addScaledVector(mote.drift,dt);
      const t = mote.age/.74;
      matrix.makeScale(mote.radius*(.28+t),1,.34*(1-t)**2).setPosition(mote.position);
      clouds.setMatrixAt(clouds.count++,matrix);
    }
    for (const mesh of batches) if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
    if (chips.instanceColor) chips.instanceColor.needsUpdate = true;
  }
  return {
    group, burst, step,
    dispose() {
      parts.length = dust.length = 0;
      group.removeFromParent();
      for (const mesh of batches) {
        mesh.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
