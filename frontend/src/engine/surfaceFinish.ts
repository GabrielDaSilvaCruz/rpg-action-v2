import * as THREE from 'three';

// Material.clone() omits shader callbacks. Selection and transparency must
// isolate emissive/opacity while retaining the appearance of the source.
export function cloneWithShaders(material: THREE.Material | THREE.Material[]) {
  const copy = (source: THREE.Material) => {
    const mat = source.clone();
    mat.onBeforeCompile = source.onBeforeCompile;
    mat.customProgramCacheKey = source.customProgramCacheKey;
    mat.userData = { ...source.userData, __clonedMaterial: true };
    delete mat.userData.__sharedMaterial;
    return mat;
  };
  return Array.isArray(material) ? material.map(copy) : copy(material);
}

export function shadeLeaves(mat: THREE.MeshStandardMaterial) {
  mat.roughness = 0.87;
  mat.metalness = 0;
  mat.envMapIntensity = 0.38;
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 leafWorld;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
       vec4 leafPoint = vec4(transformed, 1.);
       #ifdef USE_INSTANCING
         leafPoint = instanceMatrix * leafPoint;
       #endif
       leafWorld = (modelMatrix * leafPoint).xyz;`
    );
    // Tint only green texels. Preserve the veins, flowers and original
    // light/shadow ratio, including at night and under indoor lighting.
    shader.fragmentShader = 'varying vec3 leafWorld;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
       vec3 leaf = diffuseColor.rgb;
       float green = smoothstep(0.94, 1.25, leaf.g / max(0.001, max(leaf.r, leaf.b)));
       float leafVariation = sin(leafWorld.x * 1.7 + leafWorld.z + leafWorld.y * 2.4);
       float tip = clamp(leafWorld.y * 0.21 + leafVariation * 0.16, 0., 1.);
       vec3 palette = mix(vec3(0.048, 0.17, 0.105), vec3(0.32, 0.48, 0.105), tip);
       float luminosity = dot(leaf, vec3(0.24, 0.68, 0.08));
       diffuseColor.rgb = mix(leaf, palette * (0.42 + luminosity * 1.3), green * 0.88);`
    );
  };
  mat.customProgramCacheKey = () => 'grove-leaves-v1';
}

export function shadeProp(mat: THREE.MeshStandardMaterial, stoneBump?: THREE.Texture) {
  if (!mat.roughnessMap) mat.roughness = Math.max(mat.metalness >= 0.45 ? 0.32 : 0.72, mat.roughness);
  if (stoneBump && !mat.normalMap && !mat.bumpMap && mat.metalness < 0.45) {
    mat.bumpMap = stoneBump;
    mat.bumpScale = 0.012;
  }
  mat.envMapIntensity = mat.metalness >= 0.45 ? 0.85 : 0.52;
  mat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `vec3 worldN = inverseTransformDirection(normal, viewMatrix);
       float top = smoothstep(-0.65, 0.86, worldN.y);
       float rim = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.);
       vec3 lightTint = mix(vec3(0.74, 0.79, 0.94), vec3(1.08, 1.01, 0.9), top);
       outgoingLight *= lightTint + rim * mix(vec3(0.09, 0.12, 0.22), vec3(0.32, 0.22, 0.12), top);
       #include <opaque_fragment>`
    );
  };
  mat.customProgramCacheKey = () => 'prop-skylight-v1';
}
