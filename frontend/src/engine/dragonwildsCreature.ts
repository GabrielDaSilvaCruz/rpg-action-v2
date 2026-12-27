import * as THREE from 'three';
import { applyDragonwildsRimShader } from './modularCharacter';

const DRAGON_URL_RE = /\/models\/quaternius\/monsters\/dragon\.glb(?:[?#].*)?$/i;

export function isQuaterniusDragonUrl(url?: string | null): boolean {
  return Boolean(
    url &&
      (DRAGON_URL_RE.test(url) || /(?:^|:)q-monster-dragon$/i.test(url) || /^mini:dragon$/i.test(url))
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

/** Richer roughness, warm rim light and subtle surface grain for the local dragon GLB. */
export function enhanceDragonwildsCreatureLook(root: THREE.Object3D, grain?: THREE.Texture): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material || mesh.userData.__dragonwildsCreatureLook) return;
    mesh.userData.__dragonwildsCreatureLook = true;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const enhanced = materials.map((material) => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return material;
      const next = material.clone();
      const part = `${mesh.name} ${next.name}`.toLowerCase();
      const isBody = /main|body|skin/.test(part);
      const isWing = /wing/.test(part);
      const isBelly = /belly/.test(part);
      const isClaw = /claw|horn|spike/.test(part);
      const isEye = /eye/.test(part);

      next.roughness = isEye ? 0.26 : isWing ? 0.82 : isClaw ? 0.54 : 0.78;
      next.metalness = isClaw ? 0.12 : 0.025;
      if (isBody) next.color.lerp(new THREE.Color('#28342d'), 0.72);
      if (isBelly) next.color.lerp(new THREE.Color('#ac9366'), 0.42);
      if (isClaw) next.color.lerp(new THREE.Color('#c4ad7b'), 0.56);
      if (isWing) {
        next.side = THREE.DoubleSide;
        next.color.lerp(new THREE.Color('#a49b3e'), 0.76);
      }
      if (isEye) {
        next.color.set('#d5ff68');
        next.emissive.set('#7dff24');
        next.emissiveIntensity = 1.8;
      } else if (grain && !next.bumpMap && !next.normalMap) {
        next.bumpMap = grain;
        next.bumpScale = isWing ? 0.005 : 0.003;
      }
      if (next.map) next.map.anisotropy = Math.max(next.map.anisotropy, 8);
      applyDragonwildsRimShader(next, isEye ? 0.12 : 0.24);
      next.needsUpdate = true;
      return next;
    });
    mesh.material = Array.isArray(mesh.material) ? enhanced : enhanced[0];
  });
}
