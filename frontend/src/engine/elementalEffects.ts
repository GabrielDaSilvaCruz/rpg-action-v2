import * as T from 'three';

// The same shader serves the spell in the hand, in flight and on impact.
export function spellSurface() {
  return new T.ShaderMaterial({
    uniforms: {
      rim: { value: new T.Color() }, center: { value: new T.Color() },
      clock: { value: 0 }, element: { value: 0 }, fade: { value: 1 },
    },
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `
      uniform float clock, element;
      varying vec3 n, p;
      void main(){
        p = position;
        n = normalize(normalMatrix * normal);
        float ripple = sin(p.x*7. + clock*6.) * sin(p.y*8. - clock*4.) + cos(p.z*9. + clock*5.);
        float scale = element == 1. ? 0.064 : element == 0. ? 0.10 : 0.012;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p * (1. + ripple*scale), 1.);
      }`,
    fragmentShader: `
      varying vec3 n, p;
      uniform float clock, element, fade;
      uniform vec3 rim, center;
      void main(){
        float facing = clamp(normalize(n).z, 0., 1.);
        vec3 color = mix(rim, center, pow(facing, 3.));
        float alpha = 1.;
        if (element == 1.) {
          vec3 wave = normalize(n + .21 * sin(p.yzx*9. + clock*4. + sin(p*5.)));
          float spec = pow(max(dot(wave,normalize(vec3(-.42,.54,.8))),0.),32.);
          float edge = pow(1. - facing,2.);
          color = mix(vec3(.005,.09,.39),rim,.42 + .4*wave.y) + center*(spec*2. + edge);
          alpha = .65 + spec + edge;
        } else if(element == 2.) {
          float curl = sin(22.*p.y + 8.*p.x + 5.*sin(p.z*3. + clock*4.) - clock*8.);
          color = mix(vec3(.016,.24,.87), vec3(.71,1.,1.), pow(facing,4.) + .49*pow(abs(curl),8.));
        } else {
          color = mix(vec3(1.,.12,.002), vec3(1.,.93,.26),facing);
        }
        gl_FragColor=vec4(color,clamp(alpha,0.,1.)*fade);
        #include <colorspace_fragment>
      }`,
  });
}

// Camera-facing flame tongues or puffs. Each particle has a 3D trajectory,
// with the entire plume rendered in one instanced draw.
export function createPlume(plane: T.PlaneGeometry) {
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { smoke: { value: false }, clock: { value: 0 }, fade: { value: 1 } },
    vertexShader: `
      varying vec2 q;
      varying float seed;
      void main(){
        seed = float(gl_InstanceID)*9.147;
        q = uv*2. - 1.;
        vec4 c = modelViewMatrix * instanceMatrix[3];
        c.xy += position.xy * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: `
      uniform bool smoke;
      uniform float clock, fade;
      varying vec2 q;
      varying float seed;
      void main(){
        float t = clock*(smoke ? 2. : 7.) + seed;
        float turn = smoke ? seed + clock*.62 : 0.;
        vec2 p = mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*q;
        float h = .5 + .5*p.y;
        float eddy = sin(6.*p.y - t + sin(4.*p.x+t)) + .5*sin(10.*p.x + 9.*p.y - t);
        vec3 col;
        float a;
        if(smoke){
          float d = length(p) + .058*eddy + .03*sin(p.x*13.+t);
          float billow = .56 - .12*eddy - d*.85 + .12*sin(seed) + q.y*.28;
          col = mix(vec3(.019,.005,.031),vec3(.105,.021,.064),smoothstep(-.15,-.04,billow));
          col += vec3(.07,.013,.052)*smoothstep(.34,.72,billow);
          a = .92*(1.-smoothstep(.66,.81,d));
        } else {
          p.x += .44*h*sin(6.*h-t) + .055*eddy;
          p.x *= 1.1 + 3.*h*h;
          float d = length(p);
          col = mix(vec3(1.,.028,.001),vec3(1.,.88,.09),1.-smoothstep(.1,1.,d + .4*h));
          a = .92*(1.-smoothstep(.56,.98,d));
        }
        gl_FragColor = vec4(col,a*fade);
        #include <colorspace_fragment>
      }`,
  });
  const plume = new T.InstancedMesh(plane, material, 24);
  plume.frustumCulled = false;
  plume.instanceMatrix.setUsage(T.DynamicDrawUsage);
  return plume;
}

// Helical sheets widen from the base of the funnel towards the cloud.
export function vortexGeometry() {
  const vertices: number[] = [], indices: number[] = [], colors: number[] = [];
  for (let i = 0; i < 10; i++) {
    const wisp = i%2 === 1;
    const columns = wisp ? 2 : 4;
    for (let j = 0; j <= 100; j++) {
      const u = j/100;
      const a = u*19 + i*2*Math.PI/10 + .19*Math.sin(10*u+i);
      const r = (.11+.21*u+.83*u*u+.04*Math.sin(2*a+8*u)) *
        (wisp ? 1.14+.1*Math.cos(2*a) : 1);
      const billow = .73+.22*Math.sin(24*u+i*3)+.13*Math.cos(33*u+i);
      const width = (wisp ? .007 : .051)*Math.sin(Math.PI*u)**.35*billow;
      for (let c=0; c<columns; c++) {
        const k = vertices.length/3;
        const y = u + width*(2*c/(columns-1)-1);
        vertices.push(r*Math.cos(a)+.27*Math.sin(u*6), (y-.32)*3+.1*u*Math.sin(a), r*Math.sin(a));
        if (wisp) colors.push(.54,.87,1,.85*billow);
        else if (c===0) colors.push(.005,.035,.15,0);
        else if (c===1) colors.push(.042,.22,.52,.42);
        else if (c===2) colors.push(.6,.93,1,.79*billow);
        else colors.push(.92,1,1,0);
        if (j && c) indices.push(k-columns-1,k-columns,k-1,k-1,k-columns,k);
      }
    }
  }
  return new T.BufferGeometry()
    .setAttribute('position', new T.Float32BufferAttribute(vertices,3))
    .setAttribute('color', new T.Float32BufferAttribute(colors,4)).setIndex(indices);
}

// A flared sheet with an uneven crest. Its local Y follows world gravity.
export function splashGeometry() {
  const geometry = new T.CylinderGeometry(1, .35, 1, 72, 3, true);
  const p = geometry.attributes.position;
  const colors: number[] = [];
  const tint = new T.Color(), blue = new T.Color(0x47efff), foam = new T.Color(0xe2ffff);
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i),p.getX(i));
    const h = p.getY(i) + .5;
    const crest = .35 + .48*Math.pow(.5 + .5*Math.sin(11*a+Math.sin(5*a)), 4) + .13*Math.cos(7*a);
    tint.set(0x0957dc).lerp(blue, h * (.7+.28*Math.sin(13*a)));
    if (h === 1) tint.lerp(foam, .77);
    colors.push(tint.r, tint.g, tint.b);
    p.setY(i,h * (.25 + h * crest));
  }
  return geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
}

// A tinted corona stays visible against sunlit terrain. On contact the same
// billboard carries a broken, expanding wave without adding lights to the scene.
export function spellAura() {
  return new T.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: {
      tint: { value: new T.Color() }, highlight: { value: new T.Color() },
      clock: { value: 0 }, impact: { value: -1 }, skull: { value: false },
    },
    vertexShader: `
      varying vec2 p;
      void main(){
        p = position.xy;
        vec4 c = modelViewMatrix[3];
        c.xy += p * length(modelViewMatrix[0].xyz);
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform vec3 tint, highlight;
      uniform float clock, impact;
      uniform bool skull;
      // A single mirrored apparition in the smoke. The negative spaces are the
      // eye sockets, nasal cavity and gaps between the teeth.
      float oval(vec2 v,vec2 radii) {
        return (length(v/radii)-1.)*min(radii.x,radii.y);
      }
      vec4 poisonFace(){
        vec2 q = p;
        float mist = sin(q.y*25.-clock*8.+sin(q.x*12.)) + .5*sin(q.x*37.+q.y*19.+clock*5.);
        q.x = abs(q.x+.009*mist);
        q.y += .012*mist;
        float dome = oval(q-vec2(0.,.185),vec2(.56,.57));
        float cheek = oval(q-vec2(.345,-.18),vec2(.17,.145));
        float mouth = oval(q-vec2(0.,-.295),vec2(.345,.19));
        vec2 toothUV = vec2(mod(q.x,.111)-.0555,q.y+.442-.65*q.x*q.x);
        float tooth = length(max(abs(toothUV)-vec2(.008,.113),0.))-.042;
        float face = min(min(dome,cheek),min(mouth,max(tooth,q.x-.325)));
        vec2 eye = q-vec2(.255,.007);
        eye.y -= eye.x*.48;
        float socket = oval(eye,vec2(.173,.146));
        float nose = oval(vec2(q.x-.046+.21*(q.y+.212),q.y+.212),vec2(.056,.108));
        float holes = min(socket,nose);
        float d = max(face,-holes);
        float haze = exp(-6.*abs(face));
        float bone = 1.-smoothstep(-.025,.015,d);
        vec3 dark = vec3(.009,.001,.021);
        vec3 violet = vec3(.61,.06,1.);
        vec3 light = vec3(1.,.81,1.);
        vec3 col = mix(dark,violet,.46*haze*smoothstep(-.075,.0,holes));
        float lit = clamp(.62+q.y*.48-.4*q.x+.11*mist,0.,1.);
        col = mix(col,mix(violet,light,lit),bone);
        col += light*.55*exp(-65.*abs(d));
        col += vec3(1.,.018,.37)*exp(-19.*length(eye)) + light*exp(-70.*length(eye));
        float visibility = smoothstep(0.,.11,impact)*(1.-smoothstep(.55,1.,impact));
        float alpha = 1.-smoothstep(.025,.16+.032*mist,face);
        return vec4(col,visibility*alpha);
      }
      void main(){
        if(skull){
          gl_FragColor = poisonFace();
          #include <colorspace_fragment>
          return;
        }
        float r = length(p);
        float a = atan(p.y, p.x + .00001);
        float twist = sin(5.*a - clock*5. + r*7.) + .55*sin(11.*a + clock*3.);
        float glow = pow(max(0., 1.-r), 2.4);
        float flash = 0.;
        float fade = 1.;
        if(impact >= 0.){
          fade = 1.-impact;
          float front = .17 + .69*sqrt(impact) + .028*twist;
          float d = abs(r-front);
          flash = (1.-smoothstep(.0,.044,d))*(.52+.29*twist);
          glow += .36*(1.-smoothstep(.0,.16,d));
          flash += glow*max(0.,1.-impact*4.);
        } else {
          glow *= 1.1 + .2*twist;
          flash = .34*(1.-smoothstep(.0,.023,abs(r-.31-.044*twist)));
        }
        gl_FragColor = vec4(mix(tint,highlight,min(1.,flash)), min(1.,glow+flash)*fade);
        #include <colorspace_fragment>
      }`,
  });
}

// Bake a highlight into the drops so they also read in unlit rooms.
export function dropletGeometry() {
  const drop = new T.SphereGeometry(1, 8, 6);
  const p = drop.attributes.position;
  const colors: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const shine = Math.pow(Math.max(0, .82*y - .57*p.getX(i)), 10);
    colors.push(.04 + shine, .35 + .29*y + shine, .95 + shine);
    p.setY(i, y + .45*Math.max(0,y)**3);
  }
  return drop.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
}
