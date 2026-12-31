import * as T from 'three';

type Kit = 'ranger' | 'peasant';
const panels = new WeakMap<T.BufferGeometry, T.BufferGeometry>();

// The buckles, binding and cloth use one atlas. Each sewn piece has its
// own connected vertices, even where the UV islands touch on the atlas.
function markPanels(source: T.BufferGeometry, kit: Kit, female: boolean) {
  const cached = panels.get(source);
  if (cached) return cached;
  const p = source.attributes.position;
  const parent = Uint32Array.from({ length: p.count }, (_, i) => i);
  const find = (i: number) => {
    while (i !== parent[i]) i = parent[i] = parent[parent[i]];
    return i;
  };
  const index = source.index!.array;
  for (let i = 0; i < index.length; i += 3) {
    const root = find(index[i]);
    parent[find(index[i+1])] = root;
    parent[find(index[i+2])] = root;
  }
  const pieces = new Map<number, T.Box3>();
  const point = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    const id = find(i);
    if (!pieces.has(id)) pieces.set(id, new T.Box3());
    pieces.get(id)!.expandByPoint(point.fromBufferAttribute(p, i));
  }

  const leather = 1, brass = 2, piping = 3; // Zero is the dyed fabric.
  const tags = new Uint8Array(p.count);
  for (const [id, box] of pieces) {
    const { min, max } = box;
    const width = max.x - min.x, height = max.y - min.y;
    const side = Math.max(min.x, -max.x);
    if (kit === 'ranger') {
      if (side > (female ? .11 : .16) && min.y > 1.30) {
        tags[id] = height > .16 ? leather : piping;
      } else if (min.z > .02 && min.y > 1.26 && height < .058) {
        tags[id] = width > .039 || (min.y < 1.35 && height > .03) ? leather : brass;
      } else if (height < .035 && width > .19) {
        tags[id] = piping;
      } else if (max.y < 1.11 && max.z - min.z > .23 && width < .20) {
        tags[id] = leather;
      }
    } else if (min.z > .055 && width < .12 && max.y < 1.44 && height < .085) {
      tags[id] = brass;
    } else if (!female && side > .22) {
      tags[id] = width < .06 ? brass : leather;
    } else if (!female && min.y > 1.045 && max.y < 1.14) {
      tags[id] = height < .01 ? piping : leather;
    }
  }
  const pattern = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    point.fromBufferAttribute(p, i).toArray(pattern, 4*i);
    pattern[4*i + 3] = tags[find(i)];
  }
  const result = source.clone();
  result.setAttribute('pattern', new T.BufferAttribute(pattern, 4));
  panels.set(source, result);
  return result;
}

// Pattern coordinates precede physique and skinning. Stitches stay attached
// when the waist or chest is resized. Fade fine lines at tabletop distance.
const tunic = `
  float sx = abs(sewn.x);
  float sy = sewn.y + heightOffset;
  float rear = smoothstep(.06,.11,-sewn.z);
  float yoke = sy - (1.421 + .39*sx);
  float seam = min(abs(yoke), abs(yoke-.013));
  float border = threadLine(seam, .0022);
  float collar = threadLine(sy-1.559, .003);
  vec2 motif = vec2(sx, abs(sy-1.42));
  float diamond = dot(motif,vec2(1.,.74));
  float star = min(motif.x+.18*motif.y, motif.y+.28*motif.x);
  float crest = max(threadLine(diamond-.051,.003),
    threadLine(star,.008)*(1.-smoothstep(.034,.041,diamond)));
  float stitch = max(collar, rear * max(crest, border*smoothstep(.052,.068,sx)));
  float facing = smoothstep(-.002,.004,yoke)*rear;
  diffuseColor.rgb *= 1.12 - .36*facing;
  float leather = 1.-step(.5,abs(sewn.w-1.));
  float brass = 1.-step(.5,abs(sewn.w-2.));
  float piping = step(2.5,sewn.w);
  float shade = clamp(.61 + dot(diffuseColor.rgb,vec3(.55,1.,.45)),.65,1.32);
  diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.16,.055,.022)*shade,leather);
  float gold = max(brass,max(.68*piping,.91*stitch));
  diffuseColor.rgb = mix(diffuseColor.rgb,trimColor*shade,gold);
`;

const straps = `
  float metal = smoothstep(.07,.19,min(diffuseColor.g,diffuseColor.b));
  float band = abs(abs(sewn.y + heightOffset*.59 - 1.173)-.029);
  float edge = threadLine(band-.013,.0016);
  float gold = max(.86*metal,.48*edge);
  diffuseColor.rgb = mix(diffuseColor.rgb,trimColor,gold);
`;

const sleeve = `
  float cuff = abs(sewn.x) - cuffPosition;
  float gold = max(threadLine(cuff,.004), threadLine(cuff+.018,.002));
  float leather = smoothstep(-.034,-.029,cuff);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.095,.035,.017) + .17*diffuseColor.rgb, leather);
  diffuseColor.rgb = mix(diffuseColor.rgb,trimColor,gold);
`;

export function finishGarment(mesh: T.SkinnedMesh, kit: Kit, female: boolean, metallic: boolean) {
  const belt = mesh.name === 'Part_Belts';
  const coat = mesh.name === 'Part_Body';
  if (!mesh.geometry.index || (!belt && !coat && mesh.name !== 'Part_Arms')) return;
  if (coat) mesh.geometry = markPanels(mesh.geometry, kit, female);
  for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
    if (!(mat instanceof T.MeshStandardMaterial)) continue;
    const previous = mat.onBeforeCompile, key = mat.customProgramCacheKey();
    mat.onBeforeCompile = (shader, renderer) => {
      previous.call(mat, shader, renderer);
      shader.uniforms.trimColor = { value: new T.Color(metallic ? '#c1d4dc' : '#edb966') };
      shader.uniforms.heightOffset = { value: female ? .068 : 0 };
      shader.uniforms.cuffPosition = { value: kit === 'ranger' ? (female ? .51 : .624) : (female ? .42 : .512) };
      shader.vertexShader = (coat ? 'attribute vec4 pattern;\n' : '') + 'varying vec4 sewn;\n' +
        shader.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n sewn = ' + (coat ? 'pattern' : 'vec4(position,0.)') + ';');
      shader.fragmentShader = `
        varying vec4 sewn;
        uniform vec3 trimColor;
        uniform float heightOffset, cuffPosition;
        float threadLine(float d, float r) {
          float aa = max(.0004, .5*fwidth(d));
          return (1.-smoothstep(r-aa,r+aa,abs(d)))*min(1.,r/aa);
        }
      ` + shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
        ${coat ? tunic : belt ? straps : sleeve}
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor,.39,gold);
      `).replace('#include <metalnessmap_fragment>', `
        #include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor,.46,gold);
      `);
    };
    mat.customProgramCacheKey = () => key + (coat ? '-tunic' : belt ? '-belts' : '-cuff');
  }
}
