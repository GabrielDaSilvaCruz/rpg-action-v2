import * as THREE from 'three';
import type { TerrainKind, TileCell } from '../types/vtt';
import { applySkylight } from './surfaceFinish';

// One texel per board cell. Linear filtering gives both sides of each joint
// the same coverage, including diagonal corners. Leave floors and liquids out.
const channels: Partial<Record<TerrainKind, number>> = {
  grass: 0,
  sand: 1,
  snow: 2,
  cobble: 3,
  stone: 3,
};

export function createTerrainMask() {
  const map = { value: new THREE.DataTexture() };
  const size = { value: new THREE.Vector2() };
  function update(cols: number, rows: number, tiles: Record<string, TileCell>) {
    if (size.value.x !== cols || size.value.y !== rows) {
      map.value.dispose();
      map.value = new THREE.DataTexture(new Uint8Array(cols * rows * 4), cols, rows);
      map.value.minFilter = map.value.magFilter = THREE.LinearFilter;
      size.value.set(cols, rows);
    }
    const pixels = map.value.image.data as Uint8Array;
    pixels.fill(0);
    for (const { x, z, terrain } of Object.values(tiles)) {
      const channel = channels[terrain];
      if (channel !== undefined && x >= 0 && z >= 0 && x < cols && z < rows) {
        pixels[4 * (x + cols * z) + channel] = 255;
      }
    }
    map.value.needsUpdate = true;
  }
  return { map, size, update, dispose: () => map.value.dispose() };
}

const borders = `
  vec2 land = vTileWorldPos.xz;
  vec2 wear = texture2D(groundGrain,land*.37).rg;
  vec2 shift = clamp((wear-vec2(.112,.245))*1.1,vec2(-.11),vec2(.11));
  vec4 cover = texture2D(groundMask,(land+.5+shift)/groundSize);
  float totalCover = dot(cover,vec4(1.));
  cover /= max(.001,totalCover);
  float weight = max(max(cover.r,cover.g),max(cover.b,cover.a));
  float joint = (1.-smoothstep(.53,.82,weight))*smoothstep(.3,.9,totalCover);
  // Weathered earth and moss between the cut stone and meadow.
  vec3 seam = cover.r*vec3(.085,.175,.048) + cover.g*vec3(.53,.326,.144)
            + cover.b*vec3(.59,.688,.742) + cover.a*vec3(.187,.143,.109);
  diffuseColor.rgb = mix(diffuseColor.rgb,seam*(.57+wear.g*1.62),joint);
`;

const scales: Partial<Record<TerrainKind | 'cliff', number>> = {
  grass: 0.37,
  cobble: 0.34,
  wood: 0.46,
  stone: 0.43,
  sand: 0.43,
  snow: 0.36,
  cliff: 0.38,
};

export function worldTerrain(
  base: THREE.MeshStandardMaterial,
  kind: TerrainKind | 'cliff',
  mask: ReturnType<typeof createTerrainMask>,
  grain: THREE.Texture
) {
  const mat = base.clone();
  const scale = scales[kind] ?? 0.78;
  const blend = kind in channels;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 vTileWorldPos;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
       vec4 tilePoint = vec4(position,1.);
       vec3 tileNormal = normal;
       #ifdef USE_INSTANCING
         tilePoint = instanceMatrix * tilePoint;
         tileNormal = mat3(instanceMatrix) * tileNormal;
       #endif
       vTileWorldPos = (modelMatrix*tilePoint).xyz;
       vec3 axis = abs(normalize(mat3(modelMatrix)*tileNormal));
       vec2 tileUv = (axis.y > .35 ? vTileWorldPos.xz :
         (axis.x > .5 ? vTileWorldPos.zy : vTileWorldPos.xy)) * ${scale};
       #ifdef USE_MAP
         vMapUv = (mapTransform*vec3(tileUv,1.)).xy;
       #endif
       #ifdef USE_BUMPMAP
         vBumpMapUv = (bumpMapTransform*vec3(tileUv,1.)).xy;
       #endif
       #ifdef USE_NORMALMAP
         vNormalMapUv = (normalMapTransform*vec3(tileUv,1.)).xy;
       #endif
       #ifdef USE_EMISSIVEMAP
         vEmissiveMapUv = (emissiveMapTransform*vec3(tileUv,1.)).xy;
       #endif`
      );
    if (blend) {
      shader.uniforms.groundMask = mask.map;
      shader.uniforms.groundSize = mask.size;
      shader.uniforms.groundGrain = { value: grain };
    }
    shader.fragmentShader =
      `varying vec3 vTileWorldPos;
      ${blend ? 'uniform sampler2D groundGrain, groundMask; uniform vec2 groundSize;' : ''}
      ` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
      ${blend ? borders : ''}
      float sunPatch = .5+.36*sin(vTileWorldPos.x*.42+vTileWorldPos.z*.31)
          *cos(vTileWorldPos.z*.37-vTileWorldPos.x*.23)
          +.14*sin(vTileWorldPos.x*1.15-vTileWorldPos.z*.92);
      diffuseColor.rgb *= mix(vec3(.63,.76,.96),vec3(1.14,1.04,.88),sunPatch);`
      );
  };
  mat.customProgramCacheKey = () => 'terrain-' + scale + '-' + blend;
  if (kind !== 'lava' && kind !== 'water') applySkylight(mat, 0.018);
  return mat;
}
