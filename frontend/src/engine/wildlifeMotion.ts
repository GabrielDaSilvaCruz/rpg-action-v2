import type { wildlifeModels } from './wildlifeModels';

type Fish = ReturnType<ReturnType<typeof wildlifeModels>['fish']>;

// Find an uninterrupted strip of water along the shore. Widen it only where
// every cell is wet: the entire turning ellipse stays off land and bridges.
export function swimRoute(x: number, z: number, slot: number, water: (x:number,z:number)=>boolean) {
  function extent(dx: number, dz: number) {
    let n=0;
    while (n<2 && water(x+dx*(n+1), z+dz*(n+1))) n++;
    return n;
  }
  const left=extent(-1,0), right=extent(1,0), back=extent(0,-1), front=extent(0,1);
  const horizontal = left+right===back+front ? slot%2===0 : left+right>back+front;
  const low = horizontal ? -left : -back, high = horizontal ? right : front;
  function wide(side: number) {
    for (let i=low; i<=high; i++) {
      if (!water(x+(horizontal ? i : side),z+(horizontal ? side : i))) return 0;
    }
    return 1;
  }
  const a=wide(-1), b=wide(1);
  const long=(high-low)*.5+.26, short=(a+b)*.5+.19;
  const center=(high+low)*.5, shift=(b-a)*.5;
  return {
    cx:x+(horizontal ? center : shift), cz:z+(horizontal ? shift : center),
    rx:horizontal ? long : short, rz:horizontal ? short : long,
    speed:(.68+slot%4*.105)/Math.max(.45,long),
    phase:slot*2.13, depth:.16+slot%3*.023,
  };
}

export type Swimmer = Fish & {route:ReturnType<typeof swimRoute>};

export function swim(fish: Swimmer, time: number, waterY: number) {
  const {group,route,tailPivot,finL,finR,bodyMesh}=fish;
  const {cx,cz,rx,rz,speed,phase,depth}=route;
  const t=time*speed+phase;
  const angle=t+.16*Math.sin(2*t);
  const c=Math.cos(angle), s=Math.sin(angle);
  const vx=-rx*s, vz=rz*c;
  const stride=Math.hypot(vx,vz)*speed;
  const wave=time*(7.2+speed)+phase+.62*Math.sin(2*t);
  const lift=time*1.76+phase;
  group.position.set(cx+c*rx, waterY-depth+.031*Math.sin(lift), cz+s*rz);
  group.rotation.set(-.095*Math.cos(lift),Math.atan2(vx,vz)+.053*Math.sin(wave),
    -.16/(.55+stride)+.04*Math.sin(wave),'YXZ');
  // The two shape keys form a travelling wave. Join the fin to its moving tip.
  const amplitude=.63+.34*stride;
  const weights=bodyMesh.morphTargetInfluences!;
  weights[0]=Math.sin(wave)*amplitude;
  weights[1]=Math.cos(wave)*amplitude;
  tailPivot.position.x=.061*weights[0];
  tailPivot.rotation.y=-amplitude*.63*Math.sin(wave-.78);
  finL.rotation.x=.18+.31*Math.sin(wave*.68);
  finR.rotation.x=-finL.rotation.x;
}
