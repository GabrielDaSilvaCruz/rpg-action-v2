import * as T from 'three';

const tau = Math.PI*2;
const { sin, cos } = Math;
const { lerp } = T.MathUtils;

// Coordinates relative to the shoulder, in the swimmer's heading frame.
// Reach, catch, pull, push, exit and high-elbow recovery. Each triplet
// specifies a direction for a limb segment, preserving the skeleton's lengths.
const stroke = [
  [.12,-.12,1,   -.08,-.15,1],
  [.35,-.31,.88, -.16,-.76,.61],
  [.62,-.65,.34, -.4,-.88,-.14],
  [.52,-.61,-.56,-.44,-.6,-.71],
  [.27,-.24,-.96,-.13,-.28,-.96],
  [.66,.62,-.63, .02,-.64,-.61],
  [.88,.71,.15, -.07,-.43,.88],
  [.5,.31,.84,  -.38,-.22,.9],
];
function sample(t:number, k:number) {
  const n = Math.floor(t);
  const u = t-n;
  const a = stroke[(n+7)%8][k], b = stroke[n%8][k];
  const c = stroke[(n+1)%8][k], d = stroke[(n+2)%8][k];
  return b + .5*u*(c-a+u*(2*a-5*b+4*c-d+u*(3*(b-c)+d-a)));
}

export function floatBody(visual:T.Object3D, groundY:number, waterY:number,
  base:number, height:number, phase:number, motion:number, weight:number) {
  const lean = weight*(.17+1.10*motion);
  const roll = cos(phase-4.56)*motion*weight;
  const bob = .018*lerp(sin(phase),sin(2*phase-.7),motion);
  // Pivot near the hips, keeping the waterline near the shoulders as the
  // body rotates from treading water into a horizontal glide.
  const bank = .27*roll;
  visual.rotation.set(lean,0,bank,'XYZ');
  visual.position.set(height*.72*sin(bank),base+weight*(waterY-groundY+lerp(-.04,.037,motion)+bob-height*.765*cos(lean)),
    -height*.54*sin(lean));
}

export function createSwimRig(model:T.Object3D) {
  const joints = new Map<string,T.Object3D>();
  model.traverse(o=>{
    if ((o as T.Bone).isBone) joints.set(o.name.toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^mixamorig\d*/,''),o);
  });
  const get = (...names:string[])=>names.map(n=>joints.get(n)).find(Boolean);
  const spine=get('spine02','spine1','spine','rig2');
  const head=get('head','rig4');
  const sides = ['l','r'].map((s,i)=>{
    const w = i ? 'right' : 'left';
    return {
      sign:i ? -1 : 1, upper:get('upperarm'+s,w+'arm','arm'+s,'rig'+(i?10:5)),
      fore:get('lowerarm'+s,w+'forearm','forearm'+s,'rig'+(i?11:6)),
      hand:get('hand'+s,w+'hand','rig'+(i?12:7)), finger:get('middle01'+s,w+'handmiddle1'),
      thigh:get('thigh'+s,w+'upleg'), calf:get('calf'+s,w+'leg'),
      foot:get('foot'+s,w+'foot'), toe:get('ball'+s,'toe'+s,w+'toebase'),
    };
  });
  const fingers = [...joints].filter(([name])=>/^(index|middle|ring|pinky)0[123][lr]$/.test(name))
    .map(([,joint])=>joint);
  const curl = new T.Euler(0,0,0,'YXZ');
  const saved=[spine,head,...fingers,...sides.flatMap(s=>[s.upper,s.fore,s.hand,s.thigh,s.calf,s.foot])]
    .filter((o):o is T.Object3D=>!!o).map(o=>({o,q:new T.Quaternion()}));
  const xAxis=new T.Vector3(), up=new T.Vector3(0,1,0);
  const from=new T.Vector3(), to=new T.Vector3(), start=new T.Vector3();
  const delta=new T.Quaternion(), parent=new T.Quaternion(), prev=new T.Quaternion();
  let applied=false, yawSin=0, yawCos=1;
  function turn(bone:T.Object3D, rotation:T.Quaternion, strength:number) {
    if (!bone.parent) return;
    prev.copy(bone.quaternion);
    bone.parent.getWorldQuaternion(parent);
    bone.quaternion.premultiply(parent).premultiply(rotation).premultiply(parent.invert());
    if (strength<1) bone.quaternion.slerp(prev,1-strength);
  }
  function point(bone:T.Object3D|undefined, end:T.Object3D|undefined, x:number,y:number,z:number,weight:number) {
    if (!bone || !end) return;
    bone.getWorldPosition(start);
    end.getWorldPosition(from).sub(start).normalize();
    to.set(x*yawCos+z*yawSin,y,z*yawCos-x*yawSin).normalize();
    turn(bone,delta.setFromUnitVectors(from,to),weight);
  }
  return {
    model,
    restore(){
      if (!applied) return;
      for (const {o,q} of saved) o.quaternion.copy(q);
      applied=false;
    },
    pose(yaw:number, phase:number, motion:number, weight:number) {
      for (const {o,q} of saved) q.copy(o.quaternion);
      applied=true;
      yawCos=cos(yaw); yawSin=sin(yaw);
      xAxis.set(yawCos,0,-yawSin);
      if (spine) turn(spine,delta.setFromAxisAngle(xAxis,-.12-.18*motion),weight);
      if (head) {
        turn(head,delta.setFromAxisAngle(xAxis,-.67*motion),weight);
        turn(head,delta.setFromAxisAngle(up,.24*motion*sin(phase)),weight);
      }
      for (const joint of fingers) {
        curl.setFromQuaternion(joint.quaternion,'YXZ');
        curl.x=lerp(curl.x,.075,weight);
        joint.quaternion.setFromEuler(curl);
      }
      for (const s of sides) {
        const t=phase+(s.sign<0?Math.PI:0);
        const frame=t*8/tau;
        const sweep=sin(phase*2);
        const ax=lerp(.82+.16*sweep,sample(frame,0),motion)*s.sign;
        const ay=lerp(-.49+.12*cos(phase*2),sample(frame,1),motion);
        const az=lerp(.2-.32*sweep,sample(frame,2),motion);
        const bx=lerp(.16+.52*sweep,sample(frame,3),motion)*s.sign;
        const by=lerp(.12-.16*cos(phase*2),sample(frame,4),motion);
        const bz=lerp(.83,sample(frame,5),motion);
        point(s.upper,s.fore,ax,ay,az,weight);
        point(s.fore,s.hand,bx,by,bz,weight);
        point(s.hand,s.finger,bx,by-.16,bz,weight);
        // A six-beat kick with a delayed knee bend and trailing toes.
        const kick=sin(3*t), knee=sin(3*t-.86);
        point(s.thigh,s.calf,.09*s.sign,lerp(-.85,-.22+.23*kick,motion),lerp(.34+.2*sin(t),-1,motion),weight);
        point(s.calf,s.foot,.04*s.sign,lerp(-.8,-.02+.30*knee,motion),lerp(-.5+.21*cos(t),-1,motion),weight);
        point(s.foot,s.toe,.04*s.sign,-.55+.36*motion,lerp(.4,-1,motion),weight);
      }
    },
  };
}
