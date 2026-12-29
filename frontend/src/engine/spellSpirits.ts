import * as T from 'three';

const segments = 64;

type Section = [x: number, y: number, z: number, width: number, height?: number];

// One indexed mesh per spirit, including the jaws, teeth, eyes and crest.
// The +Z axis follows the shot. All sections are built once per viewport.
export function spiritGeometry(water: boolean) {
  const vertices: number[] = [], faces: number[] = [], marks: number[] = [];
  const skin = 0, shadow = 1, light = 2, crest = 3, trail = 4;
  function sweep(mark: number, sections: Section[], sides = 8) {
    const path = sections.map(([x,y,z]) => new T.Vector3(x,y,z));
    const tangent = new T.Vector3(), right = new T.Vector3(1,0,0), up = new T.Vector3();
    for (let i = 0; i < path.length; i++) {
      tangent.subVectors(path[Math.min(i+1,path.length-1)], path[Math.max(0,i-1)]).normalize();
      up.crossVectors(tangent, right).normalize();
      right.crossVectors(up, tangent).normalize();
      const [x,y,z,w,h=w] = sections[i];
      const base = marks.length;
      for (let j = 0; j < sides; j++) {
        const a = j * Math.PI * 2 / sides;
        const u = Math.cos(a)*w, v = Math.sin(a)*h;
        vertices.push(x+right.x*u+up.x*v, y+right.y*u+up.y*v, z+right.z*u+up.z*v);
        marks.push(mark);
        if (i) {
          const k = base+j, next = base+(j+1)%sides;
          faces.push(k-sides,next-sides,k, k,next-sides,next);
        }
      }
    }
  }
  const nose = water ? 1.87 : 2.1;
  // The palate and mandible meet at y=-.22 when the hinge is shut.
  const hood = 5, tongue = 6, horn = 7, jaw = 8, gum = 9, tooth = 10,
    fang = 11, eye = 12, pupil = 13, throat = 14, gold = 15, energy = 16, fin = 17, whisker = 18;
  function loft(mark: number, sections: Section[], sides = 16) {
    // Interpolate the softly rounded cross sections of the skull.
    const smooth: Section[] = [];
    for (let i=0; i<sections.length-1; i++) {
      const a=sections[Math.max(i-1,0)], b=sections[i], c=sections[i+1], d=sections[Math.min(i+2,sections.length-1)];
      smooth.push(b, b.map((x,j) => (9*(x+c[j])-a[j]-d[j])/16) as Section);
    }
    sweep(mark,[...smooth,sections[sections.length-1]],sides);
  }
  if (water) {
    // A viper's low, wedge-shaped head and a swept fan of thin water blades.
    loft(skin, [[0,0,-1.31,0,0],[0,.02,-.88,.78,.62],[0,.045,-.31,1.01,.7],
      [0,.04,.27,1.06,.64],[0,.065,.84,.84,.54],[0,.035,1.38,.59,.38],
      [0,.015,1.78,.46,.26],[0,0,1.97,.32,.19],[0,0,2.04,0,0]],24);
    for (let i=-5;i<=5;i++) {
      const f=i/5, h=2.68-.85*Math.abs(f)+.22*Math.cos(i*3);
      loft(hood, [[.57*f,.17,-.24,0,0],[.76*f,.46,-.37,.17,.1],
        [1.1*f,h*.4,-.73,.26,.12],[1.39*f,h*.65,-1.02,.21,.09],
        [1.59*f,h*.86,-1.52,.106,.048],[1.68*f,h,-2.03,0,0]],8);
    }
    sweep(tongue, [[0,-.32,.42,.056],[0,-.32,1.68,.047],[0,-.29,2.49,.028]]);
  } else {
    loft(skin, [[0,0,-1.34,0,0],[0,.01,-.84,.83,.76],[0,.08,-.2,1.02,.9],
      [0,.16,.32,.95,.73],[0,.14,.77,.78,.51],[0,.05,1.12,.66,.35],
      [0,.045,nose-.14,.59,.32],[0,.044,nose+.06,.43,.26],[0,.02,nose+.14,0,0]],20);
  }
  loft(jaw, [[0,-.28,-.54,0,0],[0,-.44,-.03,.79,.33],[0,-.48,.53,.73,.27],
    [0,-.44,nose-.46,.59,.22],[0,-.39,nose-.06,.5,.18],[0,-.34,nose+.065,.31,.125],
    [0,-.3,nose+.09,0,0]]);
  // Inner mouth, throat and the ridges that carry the teeth.
  sweep(throat, [[0,-.36,.06,0],[0,-.39,.48,.68,.36],[0,-.42,.69,.59,.29],[0,-.43,.84,0]],16);
  // A small pulse in the throat grows with the jaw, inside the same draw.
  const pulse: Section[] = [];
  for (let i=0; i<=10; i++) {
    const a = i*Math.PI/10;
    pulse.push([0,-.535, .925-.23*Math.cos(a), .23*Math.sin(a)]);
  }
  sweep(energy,pulse,16);
  sweep(gum, [[0,-.37,.15,0],[0,-.33,.56,.69,.125],[0,-.31,nose-.25,.53,.1],[0,-.32,nose,.4,.06],[0,-.32,nose+.02,0]]);
  for (const s of [-1,1]) {
    const side = (mark: number, sections: Section[], sides=8) =>
      sweep(mark, sections.map(([x,y,z,w,h]) => [x*s,y,z,w,h]),sides);
    if (water) {
      // Lateral sapphire eyes, slit pupils and two recurved fangs.
      side(shadow, [[.53,.19,1.34,0],[.67,.27,1.07,.175,.195],[.83,.32,.76,.19,.17],[.95,.32,.43,0]],14);
      side(eye, [[.56,.2,1.34,0],[.7,.29,1.12,.144,.153],[.85,.33,.8,.151,.133],[.96,.29,.58,0]],16);
      side(pupil, [[.75,.14,1.19,0],[.78,.29,1.24,.036],[.79,.44,1.13,0]]);
      side(light, [[.7,.31,1.26,0],[.71,.35,1.25,.034],[.72,.39,1.23,0]]);
      side(skin, [[.44,.3,1.37,0],[.64,.45,.95,.121,.09],[.88,.49,.39,.14,.1],[1.1,.68,-.44,0]]);
      side(shadow, [[.23,.1,1.97,0],[.29,.14,1.91,.05,.036],[.33,.18,1.83,0]]);
      side(fang, [[.365,-.11,1.67,0],[.39,-.22,1.63,.113],[.395,-.52,1.58,.083],
        [.36,-.85,1.49,.047],[.29,-1.07,1.28,0]],12);
      side(tongue, [[0,-.29,2.49,.029],[.13,-.31,2.85,.023],[.24,-.35,3.25,0]]);
      continue;
    }
    // Brow, orbital ridge, luminous iris and vertical pupil.
    side(skin, [[.53,-.16,-.94,0],[.81,-.04,-.23,.3,.44],[.78,-.04,.48,.25,.28],[.56,-.09,1.12,0]],12);
    side(shadow, [[.31,.24,1.02,0],[.56,.34,.94,.224,.2],[.81,.44,.59,.21,.22],[1,.52,.07,0]],12);
    side(eye, [[.35,.27,1.14,0],[.53,.36,1.106,.163,.141],[.73,.47,.89,.145,.137],[.92,.56,.57,0]],16);
    side(pupil, [[.57,.24,1.26,0],[.59,.377,1.28,.045],[.615,.505,1.225,0]]);
    side(light, [[.51,.4,1.26,0],[.52,.435,1.26,.032],[.53,.47,1.26,0]]);
    side(skin, [[.28,.42,1.17,0],[.56,.59,.91,.2,.155],[.84,.72,.41,.24,.18],[1,.78,-.24,.17,.12],[.64,.75,-.89,0]],12);
    side(gold, [[.33,.37,1.19,0],[.58,.55,1.09,.035],[.89,.67,.64,.048],[1.03,.74,.1,0]]);
    side(skin, [[.37,.22,nose-.42,0],[.42,.29,nose-.14,.17,.14],[.37,.2,nose+.07,0]]);
    side(shadow, [[.33,.26,nose-.015,0],[.415,.29,nose-.018,.076,.064],[.49,.35,nose-.09,0]]);
    side(fang, [[.425,-.075,nose-.14,0],[.44,-.19,nose-.18,.126],
      [.435,-.43,nose-.2,.095],[.415,-.7,nose-.29,.051],[.36,-.89,nose-.43,0]],12);
    const teeth = 6;
    for (let i=0;i<teeth;i++) {
      const z = nose-.46-i*(nose-.98)/teeth;
      const x = .48+.17*i/teeth;
      side(fang, [[x,-.13,z,0],[x,-.23,z,.074],[x-.025,-.46+.06*(i%2),z-.066,0]]);
      side(tooth, [[x-.02,-.42,z-.09,0],[x-.02,-.285,z-.09,.068],[x-.06,-.1,z-.14,0]]);
    }
    // Long tapered streamers arc away from the muzzle and curl back at the tips.
    const curl: Section[] = [
      [.44,.03,nose-.26,.072],[.78,-.01,nose-.19,.062],[1.32,-.31,nose-.35,.053],
      [1.98,-.43,.74,.047],[2.58,-.22,.41,.043],[2.94,.28,.18,.039],
      [3.01,.97,.08,.035],[2.72,1.57,.1,.031],[2.25,1.72,.25,.027],
      [2.02,1.49,.36,.022],[2.12,1.22,.45,.016],[2.36,1.27,.5,0],
    ];
    const stream = new T.CatmullRomCurve3(curl.map(([x,y,z]) =>
      new T.Vector3(s*x,y,z)));
    sweep(whisker,stream.getPoints(55).map(({x,y,z},i) => {
      const k = Math.floor(i/5);
      const width = T.MathUtils.lerp(curl[k][3],curl[Math.min(k+1,curl.length-1)][3],i%5/5);
      return [x,y,z,width];
    }),6);
    for (let i=0; i<3; i++) {
      const slope = .55-i*.52;
      side(crest, [[.57,-.05,.81,.08],[1.02,.09+slope*.37,.31,.19,.1],
        [1.44,slope*.73,-.23,.15,.08],[1.79,slope*1.28+.24,-.6,.08,.05],
        [1.96,slope*1.66+.6,-.94,0]]);
    }
    // Broad horn bases taper into recurved tips, framed by fins.
    side(horn, [[.53,.37,.21,.24],[.76,.79,-.08,.38],[1,1.03,-.47,.305],
      [1.31,1.28,-.89,.226],[1.49,1.67,-1.15,.149],[1.49,2.11,-1.3,.085],[1.34,2.58,-1.46,0]],14);
    side(horn, [[1.27,1.35,-.88,.15],[1.72,1.63,-1.18,.092],[2,2.03,-1.36,0]]);
    side(horn, [[1.45,1.82,-1.26,.106],[1.22,2.09,-1.44,.071],[1.11,2.41,-1.71,0]]);
    side(crest, [[.38,-.42,-.07,.22],[.65,-.86,-.37,.18],[.87,-1.14,-.62,.1],
      [.84,-1.55,-1.35,.064],[.46,-1.99,-1.69,0]]);
    for (let i=0;i<5;i++) side(crest, [[.62,.37-i*.23,.24,.23],[1.19,.37-i*.24,-.63,.31,.19],
      [1.92,.69-i*.47,-1.85-i*.21,0]]);
  }
  if (!water) {
    for (let i=0;i<11;i++) {
      const a = Math.PI*i/10;
      const x = Math.cos(a), y = Math.sin(a), reach = 1.28+.22*Math.sin(i*7.3);
      sweep(crest, [[x*.62,y*.62,.15,.18],[x*1.08,y*1.08,-.42,.36],
        [x*reach,y*reach+.28,-1.27,.23],[x*(reach-.22),y*reach+.48,-2.4,.117],
        [x*(reach+.23),y*reach+.78,-3.35-.72*Math.sin(i*4),0]],6);
    }
  }
  const body: Section[] = [];
  for (let i=0;i<=segments;i++) {
    const t=i/segments;
    const radius=(1-t)**.48 * (water ? .91 : 1.04) * (1-.49*T.MathUtils.smoothstep(t,.73,1));
    body.push([0,0,-.36-t*10,radius]);
  }
  sweep(trail,body,16);
  // Swept crests share the body's rings and taper to spray or flame tips.
  for (let j=0;j<3;j++) {
    for (let i=2+j; i<segments-2; i+=3) {
      const a = Math.PI/2+(j-1)*1.98+.32*Math.sin(i*.53+j);
      const height = (water ? .38 : .68)*(.8+.32*Math.cos(i*4+j));
      const base = marks.length;
      for (let k=0;k<4;k++) {
        const [,,z,r] = body[i+k];
        const h = k===0 ? .67 : 1+height*(k===1 ? .07 : k===2 ? .58 : 1);
        const w = k===3 ? 0 : k===2 ? .095 : .23;
        const angle = a+.11*k;
        for (let l=0;l<5;l++) {
          const u = l*Math.PI*2/5;
          const x = r*(h+w*Math.cos(u)), y = r*w*Math.sin(u);
          vertices.push(x*Math.cos(angle)-y*Math.sin(angle),x*Math.sin(angle)+y*Math.cos(angle),z);
          marks.push(fin);
          if (k) {
            const m=base+5*k+l, next=base+5*k+(l+1)%5;
            faces.push(m-5,m,next-5, m,next,next-5);
          }
        }
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('mark', new T.Float32BufferAttribute(marks,1));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}

export function spiritMaterial() {
  return new T.ShaderMaterial({
    transparent: true, depthWrite: true, toneMapped: false,
    uniforms: {
      jaw: {value: 0}, clock: {value: 0}, water: {value: false}, fade: {value: 1},
      spine: {value: Array.from({length:segments+1}, () => new T.Vector3())},
      rights: {value: Array.from({length:segments+1}, () => new T.Vector3())},
    },
    vertexShader: `
      attribute float mark;
      uniform float clock, jaw;
      uniform vec3 spine[${segments+1}], rights[${segments+1}];
      uniform bool water;
      varying vec3 p, n;
      flat varying float part;
      void main() {
        p = position;
        part = mark;
        vec3 v = position;
        float t = clock*(water ? 5. : 10.);
        float d = max(0.,-v.z);
        vec3 norm = normal;
        if(mark == 4. || mark == 17.){
          const int last = ${segments};
          int i = int(clamp((d-.36)*.1*float(last)+.5,0.,float(last)));
          vec3 axis = spine[max(0,i-1)] - spine[min(last,i+1)];
          vec3 f = normalize(axis + vec3(0.,0.,.0001));
          vec3 r = rights[i], u = cross(f,r);
          float wave = sin(4.2*d-t+v.x*3.)+.53*sin(7.1*d-t*1.2+v.y*5.);
          float ripple = 1. + (mark == 17. ? .18 : .048)*wave;
          v = spine[i] + (r*v.x + u*v.y)*ripple;
          norm = mat3(r,u,f)*normal;
        } else if(mark == 18.){
          float w = smoothstep(.48,2.6,abs(v.x));
          v.y += w*.29*sin(clock*4.+abs(v.x)*1.7+v.y);
          v.x += w*.19*sin(clock*3.+v.y*1.6);
          v.z += w*.53*cos(clock*3.+abs(v.x)+v.y);
        } else if(mark == 8. || mark == 9. || mark == 10. || mark == 6.){
          // Rotate all the lower teeth and the tongue about the same hinge.
          float open = jaw * (water ? .97 : .81);
          if (mark == 6.) {
            v.z = .35 + (v.z-.35)*jaw;
            v.y += jaw*.085*sin(clock*22.+p.z*6.)*smoothstep(.72,2.,p.z);
            open *= .71;
          }
          if (mark == 10.) v.y = mix(-.34,v.y,jaw);
          mat2 hinge = mat2(cos(open),sin(open),-sin(open),cos(open));
          vec2 pivot = vec2(-.29,.09);
          v.yz = pivot + hinge*(v.yz-pivot);
          v.y += (1.-jaw)*smoothstep(.3,.98,p.z)*.095;
          norm.yz = hinge*norm.yz;
        } else if(mark == 11.){
          // Fold the fangs into the palate before closing the mouth.
          v.y = mix(-.14,v.y,smoothstep(0.,.67,jaw));
        } else if(mark == 5.){
          float spread = smoothstep(.3,2.4,p.y);
          v.x *= .78+.22*jaw;
          v.x += spread*.12*sin(clock*3.+p.y*2.+p.x);
          v.z += spread*.16*sin(clock*4.+p.x*3.);
        } else if(mark == 16.){
          vec3 center = vec3(0.,-.535,.925);
          v = center + (p-center)*jaw*jaw*(.88+.1*sin(clock*15.));
        } else if(mark == 14.){
          v.y = -.24 + (p.y+.24)*jaw;
        } else if(mark == 3.){
          float w = smoothstep(.4,3.5,d);
          v.xy += w*vec2(.26*sin(t+v.y*3.),.42*sin(t+v.x*3.+d));
          v.z += w*.42*sin(t+v.x*4.);
        }
        n = normalMatrix*norm;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(v,1.);
      }`,
    fragmentShader: `
      varying vec3 p, n;
      flat varying float part;
      uniform bool water;
      uniform float clock, fade, jaw;
      void main(){
        vec3 N = normalize(n);
        float facing = clamp(abs(N.z),0.,1.);
        float rim = (1.-facing)*(1.-facing);
        vec3 L = normalize(vec3(-.4,.72,.55));
        float key = .5+.5*dot(N,L);
        float shine = pow(max(0.,dot(N,normalize(L+vec3(0.,0.,1.)))),38.);
        bool body = part == 4. || part == 17.;
        bool fringe = part == 3. || part == 17.;
        // Distort a travelling wave twice, with a seamless angular coordinate on the tail.
        float flow = clock*(water ? 3.4 : 6.2);
        float a = body ? atan(p.y,p.x+.0001) : p.x*1.5;
        float b = (body ? p.z*2.8 : p.z*1.7-p.y*2.9) + flow;
        float surge = sin(2.*a + b*.71) + .66*sin(3.*a - b*.59);
        float eddy = sin(4.*a + b + 1.9*surge) + .47*cos(7.*a-b+surge);
        float ripple = sin(7.*a+b*1.3+2.*eddy+surge);
        vec3 black = water ? vec3(.001,.007,.049) : vec3(.051,.001,.002);
        vec3 mid = water ? vec3(.001,.12,.75) : vec3(1.,.053,.001);
        vec3 high = water ? vec3(.003,.75,1.) : vec3(1.,.45,.003);
        vec3 hot = water ? vec3(.79,1.,1.) : vec3(1.,.97,.45);
        float alpha = 1.;
        vec3 col;
        if(water){
          float depth = clamp(.14+.43*key+.16*surge+.14*eddy,0.,1.);
          float caustic = abs(eddy+.19*ripple);
          float foam = 1.-smoothstep(.035,.21+min(.32,fwidth(caustic)),caustic);
          col = mix(black,mid,smoothstep(.06,.64,depth));
          col = mix(col,high,clamp(depth*depth+.38*rim,0.,1.));
          float froth = smoothstep(.72,1.,ripple)*smoothstep(.34,.85,eddy+rim);
          col += hot*(.85*shine+foam*(.07+.39*depth)+.72*rim+.77*froth);
          alpha = .8+.16*rim+.04*foam;
          if(fringe) col = mix(col,hot,.53+.29*ripple);
          if(part == 4.){
            // Pale scales catch the light where the water flows over the spine.
            vec2 scales = vec2(a*3.1831,p.z*5.);
            float line = fract(scales.y + .33*cos(scales.x*6.283));
            float glint = smoothstep(.7,.98,line)*(1.-smoothstep(.3,1.,fwidth(scales.y)));
            col = mix(col,hot,.13*key+.22*glint);
          }
        } else {
          float heat = .23+facing*.45+.22*eddy+.14*surge+.12*ripple;
          if(fringe) heat -= .1;
          col = mix(vec3(.47,.002,0.),mid,smoothstep(.04,.34,heat));
          col = mix(col,high,smoothstep(.39,.68,heat));
          col = mix(col,hot,smoothstep(.69,.95,heat));
          col += vec3(.28,.014,0.)*rim;
          alpha = .88+.12*facing;
        }
        if(part == 5.){
          float tip = smoothstep(.6,2.6,p.y);
          col = mix(col,hot,.16+.49*tip+.25*rim);
          alpha = .8+.18*tip;
        } else if(part == 7.){
          col = mix(black,mid,key*.52+rim*.3);
          col += high*(rim*.83+smoothstep(1.35,2.47,p.y)) + hot*shine;
        } else if(part == 6.) col = vec3(.012,.045,.29)+.26*high*rim;
        else if(part == 1. || part == 13.) col = black*.25;
        else if(part == 2.) col = hot;
        else if(part == 18.) col = mix(high,hot,.67+.32*sin(flow+p.y*3.));
        else if(part == 9.) {
          col = mix(black,water ? vec3(.076,.008,.105) : vec3(.19,.015,.018),key*.88);
          col += high*jaw*.86*exp(-11.*(p.x*p.x+(p.z-.68)*(p.z-.68)));
        }
        else if(part == 10. || part == 11.) col = hot*(.36+.76*key) + hot*shine;
        else if(part == 12.) col = water ? mix(mid,high,key*key)+hot*shine :
          mix(high,hot,.42+key*.55) * (1.14+.72*jaw);
        else if(part == 14.) {
          float core = 1.-smoothstep(.03,.51,length(vec2(p.x,p.y+.46)));
          col = black + jaw*jaw*core*mix(high,hot,core)*(.93+.2*sin(clock*19.));
        } else if(part == 15.) col = mix(mid,hot,key);
        else if(part == 16.) {
          float whorl = sin(atan(p.y+.535,p.x+.0001)*4. + ripple + clock*12. + N.z*7.);
          col = mix(high,vec3(1.),smoothstep(-.7,.94,whorl)+.3*(1.-rim));
        }
        if (part == 0. || part == 8.) {
          if (water) {
            vec2 sc = vec2(p.x*4.,(p.y+.52*p.z)*4.);
            sc.y += .36*abs(fract(sc.x)-.5);
            float scale = smoothstep(.24,.48,length(fract(sc)-.5));
            col = mix(col,hot,(.34+.37*key)*(1.-.24*scale));
          }
          col += high*.28*jaw*exp(-5.*abs(p.y+.25));
        }
        if(!body && part != 5. && !fringe) alpha = 1.;
        if(part == 17.) alpha *= .67+.28*ripple;
        gl_FragColor = vec4(col,alpha*fade);
        #include <colorspace_fragment>
      }`,
  });
}
