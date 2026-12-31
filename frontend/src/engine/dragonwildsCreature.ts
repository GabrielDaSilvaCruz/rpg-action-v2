import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surface } from './ornamentSurface';
import * as THREE from 'three';
import { applySkylight } from './surfaceFinish';

const DRAGON_URL_RE = /\/models\/quaternius\/monsters\/dragon\.glb(?:[?#].*)?$/i;

export function isQuaterniusDragonUrl(url?: string | null): boolean {
  return Boolean(
    url && (DRAGON_URL_RE.test(url) || /(?:^|:)q-monster-dragon$/i.test(url) || /^mini:dragon$/i.test(url))
  );
}

/**
 * Reuses the bat's tested wing cycle on the dragon's matching rig. The dragon's
 * four tail tracks stay from its own clip, so the tail keeps following the body.
 */
export function addBatFlightToDragon(dragon: THREE.Object3D, bat: THREE.Object3D): boolean {
  if (dragon.userData.__batFlightAdded) return true;
  const dragonClips = dragon.userData.animations as THREE.AnimationClip[] | undefined;
  const batClips = bat.userData.animations as THREE.AnimationClip[] | undefined;
  const dragonFlight = dragonClips?.find((clip) => /dragon_flying|flight|fly/i.test(clip.name));
  const batFlight = batClips?.find((clip) => /bat_flying|flight|fly/i.test(clip.name));
  if (!dragonClips || !dragonFlight || !batFlight || dragonFlight.duration <= 0 || batFlight.duration <= 0) {
    return false;
  }

  const dragonTrackNames = new Set(dragonFlight.tracks.map((track) => track.name));
  const batTracks = batFlight.tracks
    .filter((track) => dragonTrackNames.has(track.name))
    .map((track) => {
      const copy = track.clone();
      copy.scale(dragonFlight.duration / batFlight.duration);
      return copy;
    });
  const dragonTailTracks = dragonFlight.tracks
    .filter((track) => /(?:^|\.)Tail[1-4]\./i.test(track.name))
    .map((track) => track.clone());
  if (batTracks.length < 24) return false;

  const hybridFlight = new THREE.AnimationClip('Dragon_Flying', dragonFlight.duration, [
    ...batTracks,
    ...dragonTailTracks,
  ]);
  dragon.userData.animations = dragonClips.map((clip) => (clip === dragonFlight ? hybridFlight : clip));
  dragon.userData.__batFlightAdded = true;
  return true;
}

// Build a single crest in the bundled dragon's bind coordinates, then move it
// into the face bone's frame. The flight, idle and bite clips drive it directly.
function mountCrest(body: THREE.SkinnedMesh) {
  const index = body.skeleton.bones.findIndex((bone) => bone.name === 'Face');
  if (index < 0) return;
  const face = body.skeleton.bones[index];
  if (face.getObjectByName('Coroa do vale')) return;
  const pieces: THREE.BufferGeometry[] = [];
  type Ring = [number, number, number, number, number];
  function horn(rings: Ring[]) {
    pieces.push(
      surface(8, rings.length, (u, j) => {
        const [x, y, z, r, color] = rings[j];
        const angle = u * Math.PI * 2;
        return [
          [x + r * Math.cos(angle), y + 0.6 * r * Math.sin(angle), z + 0.8 * r * Math.sin(angle)],
          color,
          1,
        ];
      })
    );
  }
  for (const side of [-1, 1]) {
    horn([
      [side * 0.28, 3.26, 0.92, 0.16, 0x192533],
      [side * 0.39, 3.43, 0.77, 0.153, 0x514435],
      [side * 0.414, 3.472, 0.71, 0.155, 0xd79b48],
      [side * 0.43, 3.5, 0.67, 0.119, 0x755030],
      [side * 0.55, 3.64, 0.41, 0.089, 0xc99c63],
      [side * 0.61, 3.85, 0.2, 0.04, 0xe6c489],
      [side * 0.6, 4.02, 0.138, 0, 0xffedb4],
    ]);
    horn([
      [side * 0.347, 3.09, 0.87, 0.131, 0x16323a],
      [side * 0.495, 3.18, 0.72, 0.09, 0x477478],
      [side * 0.647, 3.28, 0.45, 0, 0xc99c63],
    ]);
  }
  const geo = mergeGeometries(pieces);
  geo.applyMatrix4(body.skeleton.boneInverses[index].clone().multiply(body.bindMatrix));
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    side: THREE.DoubleSide,
  });
  applySkylight(material, 0.23);
  const crest = new THREE.Mesh(geo, material);
  crest.name = 'Coroa do vale';
  crest.receiveShadow = true;
  crest.userData = { isOwnedPropAddon: true, isPreviewOwned: true, __dragonwildsCreatureLook: true };
  face.add(crest);
}

const belly = `
  float band = fract((scalePoint.y+abs(scalePoint.x)*.25)*6.5);
  float joint = smoothstep(.02,.12,band)*smoothstep(.0,.18,1.-band);
  diffuseColor.rgb *= (.59 + .41*joint + .16*band) * vec3(1.11,1.07,.92);`;

const iris = `
  vec3 sphere = normalize(vec3(abs(scalePoint.x)-.354,scalePoint.y-3.165,scalePoint.z-1.213));
  vec2 gaze = vec2(sphere.x*.93-sphere.z*.367,sphere.y);
  float pupil = smoothstep(.13,.24,abs(gaze.x)+.38*abs(gaze.y));
  float ring = (1.-smoothstep(.61,.91,length(gaze)))*pupil;
  diffuseColor.rgb *= .016+.984*ring;
  totalEmissiveRadiance *= ring;
  totalEmissiveRadiance += vec3(1.,.95,.72)*(1.-smoothstep(.064,.152,length(gaze-vec2(.23,.32))));`;

/** Richer roughness, warm rim light and subtle surface grain for the local dragon GLB. */
export function enhanceDragonwildsCreatureLook(root: THREE.Object3D, grain?: THREE.Texture): void {
  let body: THREE.SkinnedMesh | undefined;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material || mesh.userData.__dragonwildsCreatureLook) return;
    mesh.userData.__dragonwildsCreatureLook = true;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const enhanced = materials.map((material) => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return material;
      const next = material.clone();
      next.userData.__clonedMaterial = true;
      const part = `${mesh.name} ${next.name}`.toLowerCase();
      const isBody = /main|body|skin/.test(part);
      const isWing = /wing/.test(part);
      const isBelly = /belly/.test(part);
      const isClaw = /claw|horn|spike/.test(part);
      const isEye = /eye/.test(part);

      next.roughness = isEye ? 0.26 : isWing ? 0.82 : isClaw ? 0.54 : 0.78;
      next.metalness = isClaw ? 0.12 : 0.025;
      if (isBody) {
        next.color.set('#386162');
        if (mesh instanceof THREE.SkinnedMesh && mesh.skeleton.getBoneByName('Face')) body = mesh;
      }
      if (isBelly) next.color.lerp(new THREE.Color('#ac9366'), 0.42);
      if (isClaw) next.color.lerp(new THREE.Color('#c4ad7b'), 0.56);
      if (isWing) {
        next.side = THREE.DoubleSide;
        next.color.set('#ae613b');
      }
      if (isEye) {
        next.color.set('#faca5b');
        next.emissive.set('#ff9d29');
        next.emissiveIntensity = 0.85;
      } else if (grain && !next.bumpMap && !next.normalMap) {
        next.bumpMap = grain;
        next.bumpScale = isWing ? 0.005 : 0.003;
      }
      if (next.map) next.map.anisotropy = Math.max(next.map.anisotropy, 8);
      if (isBody || isWing || isEye || isBelly) {
        // Project onto the undeformed mesh so scales travel with the joints.
        const pattern = isBelly
          ? belly
          : isEye
            ? iris
            : isWing
              ? `
          float veins = abs(sin((abs(scalePoint.x)+scalePoint.z*.53)*19.+scalePoint.y*4.));
          float edge = smoothstep(.4,1.72,abs(scalePoint.x));
          diffuseColor.rgb *= mix(vec3(.54,.33,.45),vec3(1.65,1.27,.63),edge)
                          * (.74+.26*smoothstep(.02,.24,veins));`
              : `
          vec2 row = vec2(scalePoint.x + scalePoint.z*.8, scalePoint.y)*vec2(8.,10.);
          float fade = 1.-smoothstep(.2,.72,length(fwidth(row)));
          row.x += .5*mod(floor(row.y),2.);
          vec2 p = fract(row)-.5;
          float lip = smoothstep(.19,.49,p.x*p.x+p.y);
          diffuseColor.rgb *= mix(vec3(.54,.59,.75),vec3(1.28,1.23,1.07),
                                  smoothstep(.27,3.42,scalePoint.y));
          diffuseColor.rgb *= 1.+fade*(.28*lip-.2*p.y-.11);
          vec2 muzzle = vec2(abs(scalePoint.x)-.144,scalePoint.y-2.986);
          float nostril = 1.-smoothstep(.035,.059,length(muzzle*vec2(1.,1.46)));
          float jaw = 1.-smoothstep(.006,.018,abs(scalePoint.y-2.79+.16*muzzle.x));
          diffuseColor.rgb *= 1.-(.84*nostril+.76*jaw)*smoothstep(1.35,1.69,scalePoint.z);`;
        next.onBeforeCompile = (shader) => {
          shader.vertexShader =
            'varying vec3 scalePoint;\n' +
            shader.vertexShader.replace(
              '#include <begin_vertex>',
              '#include <begin_vertex>\n scalePoint = position;'
            );
          shader.fragmentShader =
            'varying vec3 scalePoint;\n' +
            shader.fragmentShader.replace(
              '#include <color_fragment>',
              '#include <color_fragment>\n' + pattern
            );
        };
        next.customProgramCacheKey = () =>
          isBelly ? 'dragon-belly' : isEye ? 'dragon-iris' : isWing ? 'dragon-wing' : 'dragon-scales';
      }
      applySkylight(next, isEye ? 0.12 : 0.34);
      next.needsUpdate = true;
      return next;
    });
    mesh.material = Array.isArray(mesh.material) ? enhanced : enhanced[0];
  });
  if (body) mountCrest(body);
}
