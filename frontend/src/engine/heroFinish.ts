import * as T from 'three';
import type { ModularEquipmentConfig } from '../types/vtt';

// Use bind-pose coordinates so the piping follows the same joints as the fabric.
// A shared waist mask keeps the shorts continuous across the torso and legs.
const top = `
  float x = abs(tailor.x);
  float y = tailor.y;
  float front = smoothstep(-0.045,0.08,tailor.z);
  float neckline = 1.361 + 0.051*smoothstep(0.,0.085,x) - 0.058*smoothstep(0.10,0.19,x);
  float hem = 1.174 + 0.045*smoothstep(0.,0.16,x);
  float strap = 0.014 - abs(x - (0.082 - 0.35*(y-1.4)));
  if (cut > 0.5) {
    neckline = cut > 1.5 ? 1.412 + 0.036*smoothstep(0.,.092,x) : 1.412 + .14*tailor.x;
    hem = cut > 1.5 ? 1.118 + .065*smoothstep(.0,.16,x) : 1.193 - .10*tailor.x;
    strap = cut > 1.5 ? .048 - abs(x - .092) : .026 - abs(tailor.x - .094);
  }
  float bodice = min(y-hem, mix(1.36,neckline,front)-y);
  float edge = max(bodice, min(strap, y-1.338));
  float seam = abs(x - (0.05 + 0.36*(y-1.18)));
  float panel = smoothstep(0.001,0.006,seam);
  vec3 fabric = topDye * (0.53 + 0.49*panel + 0.14*cos(62.*y+8.*x));
  float stitch = max(1.-smoothstep(.003,.006,edge),1.-smoothstep(.001,.003,seam));
  float lacing = abs(fract((y+0.67*x)*55.)-0.5);
  stitch = max(stitch, (1.-smoothstep(.045,.10,lacing))*step(x,.023)*step(y,1.28));
  if (cut > .5) {
    float band = cut > 1.5 ? abs(x-.036) : abs(y-1.306+.41*tailor.x);
    float piping = 1.-smoothstep(.002,.006,abs(band-.024));
    float inner = smoothstep(.022,.026,band);
    fabric = mix(topDye*.36,topDye*(.9+.09*cos(88.*y)),inner);
    stitch = max(piping,1.-smoothstep(.003,.007,edge));
    if (cut > 1.5) stitch = max(stitch,(1.-smoothstep(.006,.011,x))*step(.70,fract(26.*y)));
  }
  trimLine = stitch * step(0.,edge);
  clothMask = smoothstep(-.001,.001,edge);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(fabric,thread,stitch), clothMask);
`;
const shorts = `
  float side = abs(tailor.x);
  float lower = 0.803 + 0.062*smoothstep(.07,.235,side) - 0.025*smoothstep(.0,.13,-tailor.z);
  float upper = 1.058 + 0.038*smoothstep(.0,.17,side);
  float cut = min(tailor.y-lower,upper-tailor.y);
  float band = min(cut, abs(upper-tailor.y-0.043));
  float braid = 1.-smoothstep(.003,.007,band);
  float welt = abs(side-0.17+0.28*(tailor.y-0.98));
  braid = max(braid, 1.0-smoothstep(0.001,0.003,welt));
  vec3 leather = legDye * (0.73+0.18*sin(45.*side+4.*tailor.z));
  leather *= 1.0 - 0.38*step(upper-.041,tailor.y);
  float coverage = smoothstep(-.001,.001,cut);
  trimLine = max(trimLine, braid*coverage);
  clothMask = max(clothMask,coverage);
  diffuseColor.rgb = mix(diffuseColor.rgb,mix(leather,thread,braid),coverage);
`;

export function fitShortPieces(mat: T.MeshStandardMaterial, mesh: string, config: ModularEquipmentConfig) {
  const crop = mesh === 'Base_Torso' && config.torso === 'short';
  const shortsOn = (mesh === 'Base_Torso' || mesh === 'Base_Legs') && config.legs === 'short';
  if (!crop && !shortsOn) return;
  const previous = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  const silver = config.regalia === 'obsidian';
  const trousers = crop && (config.legs === 'ranger' || config.legs === 'peasant');
  const cuffs = mesh === 'Base_Legs' && (config.boots === 'ranger' || config.boots === 'peasant');
  mat.onBeforeCompile = (shader, renderer) => {
    previous.call(mat, shader, renderer);
    shader.uniforms.cut = { value: config.bodice === 'wrap' ? 1 : config.bodice === 'vest' ? 2 : 0 };
    shader.uniforms.topDye = { value: new T.Color(config.tunicTint || '#772244') };
    shader.uniforms.legDye = { value: new T.Color(config.legTint || '#432536') };
    shader.uniforms.thread = { value: new T.Color(silver ? '#cbc4ff' : '#ffc566') };
    shader.vertexShader =
      'varying vec3 tailor;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n tailor=position;');
    // After the existing skin dyes and before lighting, so skin colour never tints the trim.
    shader.fragmentShader =
      'varying vec3 tailor; uniform vec3 thread,topDye,legDye; uniform float cut;\n' +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `
        float clothMask=0., trimLine=0.;
        ${trousers ? 'if (tailor.y < 0.98) discard;' : ''}
        ${crop ? top : ''}
        ${shortsOn || trousers ? shorts : ''}
        ${
          cuffs
            ? `
          float opening = 0.587 + 0.07*abs(tailor.x);
          float boot = 1. - smoothstep(opening,opening+.002,tailor.y);
          float trim = 1. - smoothstep(.002,.005,min(abs(tailor.y-opening+.006),abs(tailor.y-opening+.035)));
          vec3 stocking = mix(legDye * .47 + vec3(.01),thread,trim);
          diffuseColor.rgb=mix(diffuseColor.rgb,stocking,boot);
          clothMask=max(clothMask,boot);
          trimLine=max(trimLine,trim);
        `
            : ''
        }
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.57-0.23*trimLine, clothMask);`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor,0.42,trimLine);`,
        );
  };
  mat.customProgramCacheKey = () => key + '-tailored-' + crop + '-' + shortsOn + '-' + trousers + '-' + cuffs;
}

export function softenPortrait(mat: T.MeshStandardMaterial, part: 'skin' | 'hair' | 'eye') {
  const previous = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  const finish = {
    skin: `float wrap = smoothstep(-0.8,0.75,dwWorld.y);
          outgoingLight += diffuseColor.rgb*vec3(0.16,0.077,0.058)*(1.-wrap*0.57);
          outgoingLight += vec3(.055,.019,.011)*dwRim*dwLight;`,
    hair: `float sheen = pow(max(0.,1.0-abs(dwWorld.y-.39)),6.);
          outgoingLight += (diffuseColor.rgb + vec3(.13,.092,.075))*sheen*.32*dwLight;`,
    eye: `float glint = pow(max(0.,dot(dwN,normalize(vec3(-.23,.32,1.)))),83.);
         outgoingLight += vec3(1.,.95,.85)*glint*.73;`,
  }[part];
  mat.onBeforeCompile = (shader, renderer) => {
    previous.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      finish + '\n#include <opaque_fragment>',
    );
  };
  mat.customProgramCacheKey = () => key + '-portrait-' + part;
}

// Both boot kits share the same cuff height. Draw the calves inside the shaft
// instead of discarding fragments, so a bent knee never reveals a hollow leg.
const tucked = new WeakMap<T.BufferGeometry, T.BufferGeometry>();
export function tuckCalves(mesh: T.Mesh) {
  const source = mesh.geometry;
  let fitted = tucked.get(source);
  if (!fitted) {
    fitted = source.clone();
    const p = fitted.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i),
        x = p.getX(i);
      const t = 0.55 * (1 - T.MathUtils.smoothstep(y, 0.35, 0.46));
      p.setX(i, T.MathUtils.lerp(x, Math.sign(x) * 0.097, t));
      p.setZ(i, T.MathUtils.lerp(p.getZ(i), -0.079, t));
    }
    fitted.computeBoundingSphere();
    fitted.computeBoundingBox();
    tucked.set(source, fitted);
  }
  mesh.geometry = fitted;
}

// Relax the angular folds of the fitted top. UV duplicates share a neighbourhood.
// The falloff excludes the neck, waist and arm seams, leaving the rig unchanged.
const tailoredTops = new WeakMap<T.BufferGeometry, T.BufferGeometry>();
const tuckedTops = new WeakMap<T.BufferGeometry, T.BufferGeometry>();
export function smoothBodice(root: T.Object3D, trousers: boolean, part = 'Base_Torso') {
  const torso = root.getObjectByName(part);
  if (!(torso instanceof T.SkinnedMesh)) return;
  const source = torso.geometry;
  if (!source.index) return;
  const cache = trousers ? tuckedTops : tailoredTops;
  let fit = cache.get(source);
  if (!fit) {
    fit = source.clone();
    const p = fit.attributes.position;
    const groups = new Map<string, Set<number>>();
    const adjacent = Array.from({ length: p.count }, (_, i) => {
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(5)).join();
      if (!groups.has(key)) groups.set(key, new Set());
      return groups.get(key)!;
    });
    const index = source.index;
    for (let i = 0; i < index.count; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = index.getX(i + j),
          b = index.getX(i + ((j + 1) % 3));
        adjacent[a].add(b);
        adjacent[b].add(a);
      }
    }
    const center = new T.Vector3(),
      point = new T.Vector3(),
      neighbor = new T.Vector3();
    for (let pass = 0; pass < 3; pass++) {
      const prev = p.clone();
      for (let i = 0; i < p.count; i++) {
        // Keep the attached straps and studs rigid while relaxing the cloth.
        if (fit.attributes.pattern?.getW(i)) continue;
        point.fromBufferAttribute(prev, i);
        const t =
          T.MathUtils.smoothstep(point.z, 0.07, 0.13) *
          (1 - T.MathUtils.smoothstep(Math.abs(point.y - 1.32), 0.07, 0.14));
        if (!t || !adjacent[i].size) continue;
        center.set(0, 0, 0);
        for (const j of adjacent[i]) center.add(neighbor.fromBufferAttribute(prev, j));
        point.lerp(center.divideScalar(adjacent[i].size), t * 0.55);
        p.setXYZ(i, point.x, point.y, point.z);
      }
    }
    const panel = fit.attributes.pattern;
    if (panel) {
      for (let i = 0; i < p.count; i++) {
        if (!panel.getW(i) || panel.getZ(i) < .02) continue;
        const lift = T.MathUtils.smoothstep(panel.getY(i), 1.26, 1.32)
          * (1 - T.MathUtils.smoothstep(panel.getY(i), 1.36, 1.41));
        p.setZ(i, p.getZ(i) + .008 * lift);
      }
    }
    if (trousers) {
      for (let i = 0; i < p.count; i++) {
        const t = 0.48 * (1 - T.MathUtils.smoothstep(p.getY(i), 0.95, 1.078));
        p.setX(i, p.getX(i) * (1 - t));
        p.setZ(i, T.MathUtils.lerp(p.getZ(i), -0.025, t));
      }
    }
    fit.computeBoundingBox();
    fit.computeBoundingSphere();
    cache.set(source, fit);
  }
  torso.geometry = fit;
  torso.boundingBox = torso.boundingSphere = null;
}

// O cabelo é rígido no osso da cabeça. A pele sob ele precisa seguir o
// mesmo osso, inclusive quando o pescoço se dobra durante a mira.
const headFits = new WeakMap<T.BufferGeometry, Map<string, T.BufferGeometry>>();
export function fitHead(mesh: T.SkinnedMesh, collared: boolean) {
  const rig = mesh.skeleton;
  const head = rig.bones.findIndex(b => b.name === 'Head');
  const neck = rig.bones.findIndex(b => b.name === 'neck_01');
  if (head < 0 || neck < 0) return;
  const source = mesh.geometry;
  let variants = headFits.get(source);
  if (!variants) headFits.set(source, variants = new Map());
  const key = head + '/' + neck + '/' + collared;
  const cached = variants.get(key);
  if (cached) {
    mesh.geometry = cached;
    return;
  }
  const fit = source.clone();
  const { position: p, skinIndex, skinWeight } = fit.attributes;
  const pivot = new T.Vector3().setFromMatrixPosition(rig.boneInverses[head].clone().invert());
  const base = new T.Vector3().setFromMatrixPosition(rig.boneInverses[neck].clone().invert());
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y >= pivot.y + .042) {
      skinIndex.setXYZW(i, head, 0, 0, 0);
      skinWeight.setXYZW(i, 1, 0, 0, 0);
    }
    // A base da nuca termina dentro da gola e afunila só na parte coberta.
    if (collared && y < pivot.y) {
      const tuck = 1 - T.MathUtils.smoothstep(y, base.y, pivot.y);
      p.setXYZ(i, p.getX(i) * (1 - .38*tuck), y - .025*tuck,
        T.MathUtils.lerp(p.getZ(i), base.z, .48*tuck));
    }
  }
  fit.computeBoundingBox();
  fit.computeBoundingSphere();
  variants.set(key, fit);
  mesh.geometry = fit;
}

// O colarinho masculino original é mais estreito que a nuca humana.
const collars = new WeakMap<T.BufferGeometry, T.BufferGeometry>();
export function fitRangerCollar(mesh: T.SkinnedMesh) {
  const source = mesh.geometry;
  let fit = collars.get(source);
  if (!fit) {
    fit = source.clone();
    const p = fit.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const amount = T.MathUtils.smoothstep(y, 1.49, 1.575)
        * (1 - T.MathUtils.smoothstep(Math.abs(x), .065, .12))
        * T.MathUtils.smoothstep(-z, .01, .078);
      p.setXYZ(i, x * (1 + .14*amount), y, z - .03*amount);
    }
    fit.computeBoundingBox();
    fit.computeBoundingSphere();
    collars.set(source, fit);
  }
  mesh.geometry = fit;
}

// Os penteados modulares foram desenhados sobre dois crânios humanos.
// Usa o topo e o fundo da calota, sem incluir orelhas ou a base da nuca.
const hairFits = new WeakMap<T.BufferGeometry, WeakMap<T.BufferGeometry, T.BufferGeometry>>();
export function fitHair(hair: T.SkinnedMesh, face: T.SkinnedMesh) {
  if (!/^Hair_/i.test(hair.name) || /beard/i.test(hair.name)) return;
  const source = hair.geometry;
  let variants = hairFits.get(source);
  if (!variants) hairFits.set(source, variants = new WeakMap());
  const cached = variants.get(face.geometry);
  if (cached) {
    hair.geometry = cached;
    return;
  }
  const head = hair.skeleton.bones.findIndex(b => b.name === 'Head');
  if (head < 0) return;
  const male = hair.skeleton.boneInverses[head].clone().invert().elements[13] > 1.58;
  const p = face.geometry.attributes.position;
  let crown = -Infinity, back = Infinity;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getX(i)) < .06) crown = Math.max(crown, p.getY(i));
  }
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > crown - .105 && Math.abs(p.getX(i)) < .06) back = Math.min(back, p.getZ(i));
  }
  if (!Number.isFinite(back)) return;
  const dy = crown - (male ? 1.810 : 1.767);
  const dz = back - (male ? -.106 : -.113);
  const margin = Math.abs(dy) > .01 || Math.abs(dz) > .01 ? 1.085 : 1.015;
  const fit = source.clone().scale(margin, 1, margin).translate(0, dy, dz - .002);
  variants.set(face.geometry, fit);
  hair.geometry = fit;
}

// The orc eye atlas leaves the front of both eyeballs white. Paint the iris
// in eye-local space, so it turns with the head and follows the eyelids.
export function finishOrcEyes(mat: T.MeshStandardMaterial, female: boolean) {
  const previous = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    previous.call(mat, shader, renderer);
    shader.uniforms.irisCenter = { value: female ? new T.Vector2(.034,1.632) : new T.Vector2(.043,1.712) };
    shader.vertexShader = 'varying vec2 eyePosition;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n eyePosition=position.xy;'
    );
    shader.fragmentShader = 'varying vec2 eyePosition; uniform vec2 irisCenter;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
       vec2 iris = (vec2(abs(eyePosition.x),eyePosition.y) - irisCenter)*100.;
       float r = length(iris);
       float aa = clamp(fwidth(r)*.5,.045,.38);
       vec3 amber = mix(vec3(.92,.41,.053),vec3(.39,.11,.012),smoothstep(-.8,.6,iris.y));
       vec3 ink = vec3(.024,.012,.009);
       vec3 eye = mix(ink,amber,smoothstep(.4-aa,.4+aa,r)*(1.-smoothstep(.79-aa,.79+aa,r)));
       diffuseColor.rgb = mix(eye,diffuseColor.rgb,smoothstep(.98-aa,.98+aa,r));`
    );
  };
  mat.customProgramCacheKey = () => key + '-amber';
}

// Elf heads lack the separate brow meshes present on the human rig.
export function finishElfBrows(mat: T.MeshStandardMaterial, female: boolean, tint?: string) {
  const previous = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    previous.call(mat, shader, renderer);
    shader.uniforms.browTint = { value: new T.Color(tint || '#56332b').multiplyScalar(.36) };
    shader.uniforms.browCenter = { value: female ? new T.Vector2(1.637,-.005) : new T.Vector2(1.699,.045) };
    shader.vertexShader = 'varying vec3 facePoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n facePoint=position;'
    );
    shader.fragmentShader = 'varying vec3 facePoint; uniform vec3 browTint; uniform vec2 browCenter;\n'
      + shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
        float bx = abs(facePoint.x);
        float by = facePoint.y - browCenter.x - .33*(bx-.012) + .59*max(bx-.042,0.);
        float width = (.0041 - .0036*smoothstep(.025,.057,bx))*smoothstep(.008,.015,bx);
        float edge = max(abs(by)-width,max(.010-bx,bx-.058));
        float aa = max(.0007,.55*fwidth(edge));
        float brow = (1.-smoothstep(-aa,aa,edge))*smoothstep(browCenter.y-.01,browCenter.y,facePoint.z);
        diffuseColor.rgb = mix(diffuseColor.rgb,browTint*(.9+.25*smoothstep(-.003,.003,by)),brow*.94);
        #include <roughnessmap_fragment>`);
  };
  mat.customProgramCacheKey = () => key + '-brows';
}
