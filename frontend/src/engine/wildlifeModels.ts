import { applySkylight } from './surfaceFinish';
import * as T from 'three';

// Slot order is also used by the room when awarding a catch.
export const birds = [
  // plumage, breast, wing band, primary tips, beak, wingspan, tail, size
  ['Arara Rubra',       0xea2738,0xff5830,0xffcb1e,0x1653be,0xffeac7, .38,.29,1.46],
  ['Falcão do Vale',    0x704936,0xffdfb0,0xb98456,0x271e2b,0xffac22, .46,.14,1.56],
  ['Gaivota da Baía',   0xf8fafb,0xffffff,0xb2c6d8,0x233146,0xff9f19, .51,.13,1.38],
  ['Tucano Solar',      0x182340,0xffeb9c,0x216092,0x10132d,0xff8d16, .33,.17,1.43],
  ['Faisão Dourado',    0xf6941b,0xb62b37,0x2dba9d,0x293574,0xffdd6a, .32,.36,1.42],
  ['Azulão Celeste',    0x2175db,0xc5f9ff,0x40dbff,0x332884,0x1b2340, .33,.17,1.28],
  ['Beija-flor de Jade',0x0eaf88,0xe44296,0xccff77,0x125582,0x1c2147, .29,.12,1.02],
  ['Fênix do Poente',   0xda314b,0xffb321,0xffeb88,0xfe5727,0x701635, .46,.39,1.55],
] as const;

export const fish = [
  // back, side, underside, fins, height, width, tail length
  ['Peixe da Baía',    0x164683,0x13c8cb,0xd0fff3,0xffae32,.10,.085,.17],
  ['Truta Dourada',    0xd35d13,0xffb817,0xffefba,0xe14915,.094,.082,.18],
  ['Salmão Ancestral', 0x354467,0xf46a75,0xffead2,0x384766,.097,.077,.20],
  ['Carpa Koi',        0xff6a12,0xfff2de,0xffeed4,0xff8743,.113,.10,.22],
  ['Peixe-Lua',        0x32257e,0x538fff,0xf4ecff,0xffdc61,.155,.073,.15],
  ['Peixe-Mandarim',   0x1348aa,0x28e1ae,0xffda51,0xff7334,.104,.09,.15],
  ['Peixe-Leão',       0x8c2632,0xff6927,0xffdda2,0xc42443,.119,.078,.17],
  ['Betta Celeste',    0x4734ba,0x1396ff,0xbff6ff,0xd740a3,.084,.065,.26],
] as const;

// Preserve the original level thresholds and probability of the two rare catches.
export function selectFish(level: number, roll: number) {
  if (level>=5 && roll<.12) return 2;
  if (level>=3 && roll<.35) return 1;
  const common = [0,3,4,5,6,7];
  const start = level>=3 ? .35 : 0;
  return common[Math.floor((roll-start)/(1-start)*common.length)] ?? 0;
}

type Point = [number,number,number];
const white = 0xfff9e7, ink = 0x11152a;

// Bake small details into the same vertex-coloured surface as their parent.
// Only the moving parts (two wings, or tail and fins) need separate transforms.
class Surface {
  positions: number[] = [];
  colors: number[] = [];
  indices: number[] = [];

  vertex(x:number,y:number,z:number,color:T.Color) {
    this.positions.push(x,y,z);
    this.colors.push(color.r,color.g,color.b);
  }

  oval([x,y,z]:Point,[w,h,l]:Point,top:number,under=top, sides=10) {
    const start = this.positions.length/3;
    const color = new T.Color(top), belly = new T.Color(under);
    for (let i=0;i<=6;i++) {
      const v=i*Math.PI/6;
      for (let j=0;j<sides;j++) {
        const u=j*2*Math.PI/sides, dy=Math.sin(u)*Math.sin(v);
        this.vertex(x+w*Math.cos(u)*Math.sin(v),y+h*dy,z-l*Math.cos(v),
          color.setHex(top).lerp(belly,T.MathUtils.smoothstep(-dy,-.18,.55)));
        if (!i) continue;
        const k=start+i*sides+j, next=start+i*sides+(j+1)%sides;
        this.indices.push(k-sides,next-sides,k,k,next-sides,next);
      }
    }
  }

  // Tapered feather or fin with a raised midrib and contrasting tip.
  blade(start:Point,end:Point,width:Point,bow:Point,base:number,tip:number) {
    const c = new T.Color(base), t = new T.Color(tip);
    for (let i=0;i<=6;i++) {
      const u=i/6, arc=Math.sin(u*Math.PI);
      for(let j=-1;j<=1;j++) {
        const k=this.positions.length/3;
        const w=j*([.26,.71,.96,1,.85,.51,0][i]);
        const curve=arc*(j ? .82 : 1);
        this.vertex(start[0]+(end[0]-start[0])*u+w*width[0]+curve*bow[0],
          start[1]+(end[1]-start[1])*u+w*width[1]+curve*bow[1],
          start[2]+(end[2]-start[2])*u+w*width[2]+curve*bow[2],
          c.setHex(base).lerp(t,T.MathUtils.smoothstep(u,.46,.92)).multiplyScalar(j ? .8 : 1.15));
        if(i && j!==-1) this.indices.push(k-4,k-3,k-1,k-1,k-3,k);
      }
    }
  }
  geometry() {
    const g = new T.BufferGeometry()
      .setAttribute('position',new T.Float32BufferAttribute(this.positions,3))
      .setAttribute('color',new T.Float32BufferAttribute(this.colors,3)).setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

function birdShape(i:number) {
  const [,base,breast,band,tip,beak,span,length] = birds[i];
  const body = new Surface(), wing = new Surface();
  body.oval([0,0,0],[.074,.073,.16],base,breast,14);
  body.oval([0,.042,.127],[.064,.065,.073],base,i===3 ? white : breast,14);
  const bill = i===3 ? .16 : i===6 ? .15 : i===2 ? .09 : .064;
  const h = i===3 ? .04 : i===6 ? .006 : .019;
  body.oval([0,.038,.17+bill*.46],[h*.88,h,bill*.62],beak,i===3 ? 0xff4111 : beak);
  if (i===3||i===1||i===0) body.oval([0,.024,.17+bill],[h*.63,h*.81,.019],ink);
  for(const s of [-1,1]) {
    body.oval([s*.05,.05,.15],[.015,.026,.032],i===0 ? white : i===3 ? 0x61e8ff : tip);
    body.oval([s*.063,.052,.155],[.01,.015,.014],ink,ink,8);
    body.oval([s*.072,.058,.16],[.003,.005,.005],white,white,6);
    if (i===4||i===7||i===5) body.blade([0,.075,.129],[s*.035,.16,.038],[.019,0,0],[0,.021,0],base,band);
  }
  for(let j=-3;j<=3;j++) {
    body.blade([0,.003,-.09],[j*.025,.018-Math.abs(j)*.006,-.1-length*(1-.14*Math.abs(j))],
      [.02,0,0],[0,.021,0],base,j%2 ? band : tip);
  }
  // The wing root points along +X. Mirror the finished mesh for the left wing.
  for(let j=0;j<10;j++) {
    const u=j/9;
    wing.blade([0,0,.057-.15*u],[span*(1-.68*u*u),-.03*u,.036-.24*u+.05*u*u],
      [0,0,.038],[.018,.044,0],band,tip);
  }
  for(let j=0;j<7;j++) {
    const u=j/6;
    wing.blade([0,.004,.06-.14*u],[span*(.76-.55*u*u),.012,.064-.18*u],
      [0,0,.041],[.014,.052,0],base,band);
  }
  return [body.geometry(),wing.geometry()];
}

function fishShape(i:number) {
  const [,back,side,belly,fin,h,w,length] = fish[i];
  const body = new Surface(), tail = new Surface(), flap = new Surface();
  const c = new T.Color(), dark = new T.Color(back), light = new T.Color(belly);
  const rings=24, sides=16;
  for(let a=0;a<=rings;a++) {
    const u=a/rings, r=Math.sin(Math.PI*u)**.69*(.67+.6*u)+.24*(1-u)**5;
    for(let j=0;j<sides;j++) {
      const angle=j*Math.PI*2/sides, v=Math.sin(angle);
      c.setHex(side).lerp(v>0 ? dark : light,Math.abs(v)**2);
      const stripe=Math.cos(u*35+v*1.5);
      if (i===3 && Math.sin(15*u+v*2)+Math.cos(v*7-u*3)>.22) c.setHex(0xff4914);
      if (i===5 || i===6 || i===4) {
        if (stripe>.35 && u<.83) c.setHex(i===6 ? white : i===5 ? 0xff8224 : 0x182466);
      } else if (v>.18 && a%3===0 && j%3===0) c.multiplyScalar(.27);
      if (Math.abs(v)<.01 && i!==3) c.lerp(light,.31);
      body.vertex(Math.cos(angle)*r*w,v*r*h,-.275+u*.54,c);
      if (a) {
        const k=a*sides+j, n=a*sides+(j+1)%sides;
        body.indices.push(k-sides,n-sides,k,k,n-sides,n);
      }
    }
  }
  for(const s of [-1,1]) {
    // Metallic spots and gill covers follow the taper of the flanks.
    if (i===0 || i===1 || i===2) for (let k=0;k<7;k++) {
      const u = .26+k*.071, v = .3+.2*(k%2);
      const r = Math.sin(Math.PI*u)**.69*(.67+.6*u);
      body.oval([s*w*r*Math.sqrt(1-v*v),h*v*r,-.275+u*.54],
        [.004,.007,.007], i===1 ? 0x8b352b : white, i===1 ? 0x8b352b : white, 5);
    }
    body.oval([s*w*.67,h*.21,.166],[.016,.023,.023],0xffce66);
    body.oval([s*(w*.67+.009),h*.21,.17],[.013,.017,.016],ink);
    body.oval([s*(w*.67+.021),h*.21+.006,.176],[.004,.005,.005],white,white,6);
  }
  for(let j=-5;j<=5;j++) {
    const u=j/5;
    tail.blade([0,.019*u,0],[0,u*(i===7 ? .177 : .119),-length*(i===7 ? 1-.23*u*u : .62+.38*u*u)],
      [0,.021,0],[.007,.01*u,0],fin,j%2 ? belly : side);
  }
  for(let j=0;j<8;j++) {
    const u=j/7;
    body.blade([0,h*.59,.067-.22*u],[0,h*(1.12+(i===6 ? .95 : .49)*(1-u)),.004-.27*u],
      [0,0,i===6 ? .013 : .025],[.005,.02,0],fin,j%2 ? side : belly);
  }
  flap.blade([0,0,0],[.084,-.046,-.11],[.023,.015,0],[.015,0,0],fin,belly);
  const skin=body.geometry();
  const points=skin.getAttribute('position');
  skin.morphTargetsRelative=true;
  // Two shared lateral offsets, a quarter cycle apart. Keep the head rigid.
  skin.morphAttributes.position=[0,Math.PI/2].map(phase=>{
    const offsets=new Float32Array(points.count*3);
    for (let j=0;j<points.count;j++) {
      const u=T.MathUtils.clamp((.055-points.getZ(j))/.33,0,1);
      offsets[j*3]=.061*u*u*Math.cos((1-u)*2.6-phase);
    }
    return new T.BufferAttribute(offsets,3);
  });
  return [skin,tail.geometry(),flap.geometry()];
}

export function wildlifeModels() {
  const material = new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.72});
  applySkylight(material,.15);
  const cache = new Map<string,T.BufferGeometry[]>();
  function shape(kind:'fish'|'bird', i:number) {
    const key = kind+i;
    if (!cache.has(key)) cache.set(key,kind==='fish' ? fishShape(i) : birdShape(i));
    return cache.get(key)!;
  }
  const mesh = (g:T.BufferGeometry) => new T.Mesh(g,material);
  return {
    bird(slot:number) {
      const i=slot%birds.length, [body,wing]=shape('bird',i);
      const group=new T.Group(), wingL=mesh(wing), wingR=mesh(wing);
      group.name=birds[i][0];
      group.scale.setScalar(birds[i][8]);
      wingL.scale.x=-1;
      wingL.position.set(-.044,.022,.025);
      wingR.position.set(.044,.022,.025);
      group.add(mesh(body),wingL,wingR);
      return { group,wingL,wingR };
    },
    fish(slot:number) {
      const i=slot%fish.length, [body,tail,flap]=shape('fish',i);
      const group=new T.Group(), tailPivot=new T.Group(), finL=mesh(flap), finR=mesh(flap);
      group.name=fish[i][0];
      tailPivot.position.z=-.275;
      tailPivot.add(mesh(tail));
      finL.scale.x=-1;
      finL.position.set(-fish[i][6]*.9,0,.056);
      finR.position.set(fish[i][6]*.9,0,.056);
      const bodyMesh=mesh(body);
      group.add(bodyMesh,tailPivot,finL,finR);
      return {group,bodyMesh,tailPivot,finL,finR};
    },
    dispose() {
      material.dispose();
      for(const parts of cache.values()) for(const g of parts) g.dispose();
      cache.clear();
    },
  };
}
