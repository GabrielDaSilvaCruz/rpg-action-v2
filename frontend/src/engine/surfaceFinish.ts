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

// Use the same colour transform on the board, in the inventory and in portraits.
export function configureWorldColor(renderer: THREE.WebGLRenderer) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.12;
}

// Compose with skin dyes, plate reflections, vertex animation and world UVs.
// softenPortrait also uses the normal, rim and light calculated here.
export function applySkylight(mat: THREE.MeshStandardMaterial, strength = 0.2) {
  if (mat.userData.__dragonwildsRim) return;
  mat.userData.__dragonwildsRim = true;
  const previous = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      vec3 dwN = normalize(normal);
      vec3 dwWorld = inverseTransformDirection(dwN, viewMatrix);
      float dwSky = smoothstep(-0.55, 0.83, dwWorld.y);
      float dwEdge = 1.0 - clamp(dot(dwN, normalize(vViewPosition)), 0.0, 1.0);
      float dwRim = pow(dwEdge, mix(2.65, 4.0, metalnessFactor));
      float dwLight = clamp(dot(outgoingLight, vec3(.27,.6,.13)) * 3.1, .035, 1.);
      vec3 dwEdgeColor = mix(vec3(.25,.53,.84),vec3(1.,.79,.42),dwSky);
      // Leave the glow of fire, runes and eyes independent of the sky.
      outgoingLight += (outgoingLight - totalEmissiveRadiance) *
        mix(vec3(-.27,-.15,.06), vec3(.055,.018,-.045),dwSky);
      // Maintain a readable silhouette on dark metals, including in previews
      // where the scene has no reflection probe.
      outgoingLight += metalnessFactor * (diffuseColor.rgb+.055) *
        mix(vec3(.038,.052,.082),vec3(.24,.26,.28),dwSky);
      outgoingLight += dwEdgeColor * dwRim * ${strength.toFixed(3)} * dwLight;
      #include <opaque_fragment>`
    );
  };
  mat.customProgramCacheKey = () => key + '-sky-' + strength;
}

type Surface =
  | 'roof'
  | 'glass'
  | 'timber'
  | 'stone'
  | 'plaster'
  | 'cloth'
  | 'metal'
  | 'leaf'
  | 'creature'
  | 'prop'
  | 'banner'
  | 'bone'
  | 'bat'
  | 'slime'
  | 'hide'
  | 'awning';

function surfaceOf(mat: THREE.MeshStandardMaterial, asset: string, prop: boolean): Surface {
  const name = mat.name.toLowerCase();
  if (!prop) {
    // These patterns use the local meshes' bind pose and material slots.
    if (asset.includes('/quaternius/monsters/')) {
      if (name === 'skeleton') return 'bone';
      if (name === 'body' && asset.includes('/slime.')) return 'slime';
      if (name === 'main' && asset.includes('/bat.')) return 'bat';
      if (/^mi_(imp|puglin)/.test(name)) return 'hide';
    }
    return 'creature';
  }
  if (/leaves|leaf|foliage|canopy|frond|needles/.test(name)) return 'leaf';
  if (name === 'mi_roundtiles') return 'roof';
  if (name === 'mi_windowglass') return 'glass';
  if (name === 'mi_banner' && /[/-]banner[.\s]|q-tavern-banner$/.test(asset)) return 'banner';
  if (name === 'mi_banner' && asset.includes('market_stall')) return 'awning';
  if (/banner|cloth/.test(name)) return 'cloth';
  if (/plaster/.test(name)) return 'plaster';
  if (/wood|bark|furniture/.test(name)) return 'timber';
  if (/stone|rocks?|brick|wall_|grey_floor|marble/.test(name)) return 'stone';
  if (/metal|steel|iron|gold/.test(name) || (!mat.metalnessMap && mat.metalness > 0.45)) return 'metal';
  return 'prop';
}

// Pigments are mixed in linear space after sampling the original atlas. Local
// coordinates keep details attached when a weapon moves or a prop is instanced.
const pigments: Partial<Record<Surface, string>> = {
  roof: `
    float glaze = smoothstep(.045,.46,paintValue);
    vec3 slate = mix(vec3(.018,.033,.073),vec3(.105,.305,.34),glaze);
    float moss = smoothstep(.03,.24,paint.g-paint.r);
    paint = mix(slate*(.59+paintValue*1.58), vec3(.18,.27,.085), moss);`,
  glass: `
    vec2 pane = vec2(brush.x + brush.z, brush.y);
    vec2 lattice = vec2(pane.x + pane.y*.62, pane.x - pane.y*.62)*5.;
    vec2 edge = abs(fract(lattice)-.5);
    vec2 lead = smoothstep(vec2(.01), vec2(.04)+fwidth(lattice)*.62,edge);
    float clearPane = mix(.24,1.,lead.x*lead.y);
    paint *= clearPane;
    totalEmissiveRadiance *= clearPane;`,
  timber: `
    paint = mix(paint, paintValue*vec3(1.74,.71,.4), .31) * vec3(.69,.68,.78);`,
  plaster: `
    paint = mix(paint, paintValue*vec3(1.13,.97,.77), .39);`,
  stone: `
    vec3 crag = brush + .058*sin(brush.zxy*13.+brush.yzx*8.);
    float vein = sin(dot(crag,vec3(5.,23.,3.)));
    float fleck = sin(dot(crag,vec3(-7.,39.,24.)) + vein*2.);
    float worn = smoothstep(.62,1.,vein*.73+fleck*.4);
    paint = mix(paint,paintValue*vec3(.84,.9,1.07),.63)*(.91+.048*fleck-.145*worn);`,
  awning: `
    float seam = abs(fract(brush.x*3.+.5)-.5);
    float trim = 1.-smoothstep(.013,.026+fwidth(seam),seam);
    vec3 dye = mix(vec3(.35,.033,.042),vec3(.09,.026,.045),step(.5,fract(brush.x*1.5+.25)));
    paint = mix(dye,vec3(.92,.48,.118),trim)*(.52+paintValue*1.43);`,
  leaf: `
    float green = smoothstep(.91,1.19,paint.g/max(.001,max(paint.r,paint.b)));
    float tip = smoothstep(.04,.52,paintValue+.046*sin(brush.y*4.+brush.x+brush.z));
    vec3 canopy = mix(vec3(.023,.105,.082),vec3(.255,.424,.098),tip);
    paint = mix(paint,canopy*(.52+paintValue),green*.89);
    float copper = smoothstep(.12,.32,paint.r-max(paint.g,paint.b));
    paint = mix(paint,vec3(.55,.133,.039)*(.5+paintValue*1.75),copper*.66);`,
  cloth: 'paint = mix(paint, paintValue*vec3(1.36,.78,.64), .16);',
  banner: `
    // Embroidered sun and double selvage on the village pennant.
    vec2 p = vec2(brush.x-1.024,brush.y+.18);
    float hem = min(abs(abs(p.x)-.354),abs(abs(p.x)-.321)*2.);
    float sun = abs(length(p)-.158);
    vec2 spike = abs(p);
    float star = min(spike.x + spike.y*.23, spike.y + spike.x*.36);
    float stitch = min(hem,min(sun,star-.051));
    float thread = 1.-smoothstep(.006,.014+fwidth(stitch),stitch);
    paint = mix(paint*vec3(.78,.62,1.32),vec3(.95,.55,.16)*(.58+paintValue),thread);`,
  bone: `
    float age = sin(brush.y*17.+sin(brush.z*13.+brush.x*5.)*1.5);
    float flecks = sin(brush.z*43.+brush.x*29.+age*2.)*sin(brush.y*27.-brush.x*31.);
    float patina = smoothstep(.58,1.,age*.68+flecks*.42);
    paint *= mix(vec3(.84,.83,.79),vec3(.46,.39,.35),patina);
    paint *= .67+.33*smoothstep(.05,1.5,brush.y);`,
  bat: `
    float tip = smoothstep(.3,1.45,abs(brush.x));
    paint = mix(vec3(.119,.055,.142),vec3(.31,.089,.11),tip);
    paint *= .7+.3*smoothstep(1.,3.,brush.y);`,
  slime: `
    float inside = smoothstep(.13,1.83,brush.y);
    paint = mix(vec3(.014,.16,.135),vec3(.38,.87,.215),inside);
    float bubbles = length(fract(brush.xy*2.6+brush.z*.61)-.5);
    paint += vec3(.23,.35,.16)*(1.-smoothstep(.04,.073,bubbles))*inside;`,
  hide: `
    float mottle = sin(brush.x*37.+brush.y*32.)*sin(brush.z*68.-brush.y*43.);
    paint = mix(paint,vec3(paintValue),.13)*(.91+.09*mottle);
    paint *= mix(vec3(.62,.65,.74),vec3(1.14,1.09,1.),smoothstep(.0,.89,brush.y));`,
  creature: `
    paint = mix(paint, vec3(paintValue), .09);`,
};

function paintSurface(mat: THREE.MeshStandardMaterial, surface: Surface) {
  const metal = surface === 'metal';
  const creature = ['creature', 'bat', 'bone', 'slime', 'hide'].includes(surface);
  const grain = !mat.map && (metal || surface === 'timber');
  if (surface === 'slime') mat.roughness = 0.26;
  if (surface === 'bone' || surface === 'bat') mat.roughness = 0.78;
  if (surface === 'glass') {
    mat.color.setHex(0xb46027);
    mat.emissive.setHex(0xffac48);
    mat.emissiveIntensity = 0.69;
    mat.opacity = 0.88;
    mat.depthWrite = !mat.transparent;
    mat.roughness = 0.38;
  } else if (!creature) {
    if (!mat.roughnessMap)
      mat.roughness = metal
        ? THREE.MathUtils.clamp(mat.roughness, 0.32, 0.49)
        : Math.max(0.74, mat.roughness);
    if (surface === 'leaf') mat.metalness = 0;
    if (mat.normalMap) mat.normalScale.multiplyScalar(metal ? 0.85 : 0.65);
  }
  const pigment = pigments[surface] || '';
  const previous = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.vertexShader =
      'varying vec3 brush;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n brush = position;');
    shader.fragmentShader =
      'varying vec3 brush;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      vec3 paint = diffuseColor.rgb;
      float paintValue = dot(paint, vec3(.26,.64,.10));
      ${pigment}
      ${
        grain
          ? `
        float across = brush.x + brush.z*.69;
        float grain = across*280. + sin(brush.y*9.+across*29.)*2.8;
        float grooves = sin(grain)*.6+sin(grain*2.42)*.4;
        float brushed = sin((brush.y+across*.56)*85.)*.045;
        paint *= 1. + (1.-smoothstep(.9,3.,fwidth(grain))) *
          (${metal ? 'brushed+grooves*.035' : 'grooves*.25'});`
          : ''
      }
      diffuseColor.rgb = paint;`
      );
  };
  mat.customProgramCacheKey = () => key + '-paint-' + surface + '-' + grain;
  applySkylight(mat, creature ? 0.23 : metal ? 0.3 : 0.085);
}

export function shadeProp(mat: THREE.MeshStandardMaterial, asset = '') {
  if (!mat.userData.__dragonwildsRim) paintSurface(mat, surfaceOf(mat, asset, true));
}

// The bundled bat and dragon have a separate eye armature with no animation
// tracks. Bind it to the face in rest space even if the mixer is already playing.
function attachCreatureEyes(root: THREE.Object3D) {
  const eyes = root.getObjectByName('EyeArmature');
  if (!eyes?.parent || eyes.parent.name === 'Face') return;
  const rig = eyes.parent.children.find((child) => /^(Bat|Dragon)Armature$/.test(child.name));
  if (!rig) return;
  let skeleton: THREE.Skeleton | undefined;
  rig.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) skeleton = obj.skeleton;
  });
  if (!skeleton) return;
  const index = skeleton.bones.findIndex((bone) => bone.name === 'Face');
  if (index < 0) return;
  eyes.applyMatrix4(skeleton.boneInverses[index]);
  skeleton.bones[index].add(eyes);
}

// Model cache materials are shared with previews. Only the viewport retains a
// persistent cache. Preview copies are disposed with their owning scene.
export function finishModel(
  root: THREE.Object3D,
  asset: string,
  prop: boolean,
  cache?: Map<string, THREE.Material>
) {
  if (!prop && /(?:^|[/:_-])(dragon|bat)(?:\.|$)/i.test(asset)) attachCreatureEyes(root);
  const materials = cache ?? new Map<string, THREE.Material>();
  const discarded = new Set<THREE.Material>();
  const finish = (source: THREE.Material) => {
    if (!(source instanceof THREE.MeshStandardMaterial) || source.userData.__dragonwildsRim) return source;
    const surface = source.userData.__finishCacheKey ? 'override' : surfaceOf(source, asset, prop);
    const key = (source.userData.__finishCacheKey || source.uuid) + ':' + surface;
    if (source.userData.__clonedMaterial && !source.userData.__sharedMaterial) discarded.add(source);
    const cached = materials.get(key);
    if (cached) return cached;
    const mat = cloneWithShaders(source) as THREE.MeshStandardMaterial;
    if (cache) {
      mat.userData.__sharedMaterial = true;
      delete mat.userData.__clonedMaterial;
    }
    if (mat.map) mat.map.anisotropy = 8;
    if (surface === 'override') applySkylight(mat);
    else paintSurface(mat, surface);
    materials.set(key, mat);
    return mat;
  };
  root.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(finish) : finish(mesh.material);
  });
  discarded.forEach((mat) => mat.dispose());
}
