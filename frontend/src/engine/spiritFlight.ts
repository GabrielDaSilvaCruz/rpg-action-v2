import * as T from 'three';
import type { AttackEffectEvent } from '../types/vtt';

const samples = 192;
const { smoothstep, lerp, clamp } = T.MathUtils;

// Sample once by arc length so each ring of the body follows the head even on slow frames.
export function spiritFlight(start: T.Vector3, end: T.Vector3, effect: AttackEffectEvent) {
  const orbit = effect.arrow?.orbit;
  const side = effect.spell === 'water' ? 1 : -1;
  const path: T.Vector3[] = [];
  const center = orbit ? new T.Vector3(orbit.x, end.y, orbit.z) : end;
  const distance = start.distanceTo(center);
  const yaw = Math.atan2(center.x - start.x, center.z - start.z);
  const right = new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const forward = new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const radius = clamp(.9 + .6*(orbit?.size ?? 1), 1.1, 2.6);
  const height = clamp(1.66*radius, 2.1, 3.8);
  // Positive depth is behind the victim as seen from the cast position.
  const behind = (x: number, y: number, z: number) => center.clone()
    .addScaledVector(right, side*x*radius).addScaledVector(forward,z*radius).setY(center.y+y*height);
  const entry = orbit ? behind(.62,-.03,-.23) : end;
  const width = Math.min(.94, distance*.13);
  const waves = Math.max(1, Math.round(distance/7));
  const steps = waves*12;
  for (let i=0; i<=steps; i++) {
    const t = i/steps;
    const point = start.clone().lerp(entry,t);
    const wave = Math.sin(t*Math.PI*2*waves);
    point.addScaledVector(right, side*width*wave*Math.sin(Math.PI*t));
    point.y += width*(orbit ? .56*Math.sin(Math.PI*t) : 0) + .36*width*wave;
    path.push(point);
  }
  const entryIndex = path.length-1;
  let riseIndex = entryIndex, peakIndex = entryIndex;
  if (orbit) {
    // Lay down the lower coil, reverse across the back and arch over the head.
    path.push(behind(1.12,.08,.46), behind(.84,.19,1.04), behind(-.35,.12,1.13),
      behind(-1.04,.24,1.38));
    riseIndex = path.length-1;
    path.push(behind(-1.03,.46,1.83), behind(-.36,.56,2.13), behind(.68,.61,2.26),
      behind(1.1,.8,2.36), behind(.97,1.13,2.29), behind(.3,1.29,2.38),
      behind(-.48,1.26,2.01), behind(-.74,1,1.28));
    peakIndex = path.length-1;
    // An oblique bite from behind, aimed at the actual server hit point.
    path.push(behind(-.52,.86,.95), behind(-.22,.46,.43), end.clone());
  }
  const curve = new T.CatmullRomCurve3(path);
  curve.arcLengthDivisions = (path.length-1)*8;
  const lengths = curve.getLengths();
  const entryD = lengths[entryIndex*8], riseD = lengths[riseIndex*8], peakD = lengths[peakIndex*8];
  const points = curve.getSpacedPoints(samples);
  const length = curve.getLength();
  const next = new T.Vector3(), prev = new T.Vector3();
  function at(d: number, out: T.Vector3) {
    const index = clamp(d/Math.max(.001,length),0,1)*samples;
    const i = Math.min(samples-1, Math.floor(index));
    return out.lerpVectors(points[i],points[i+1], index-i);
  }

  const duration = Math.max(2500, effect.arrow?.flightMs ?? 0);
  const strike = (duration-700)/duration;
  const summit = (duration-1000)/duration;
  const rise = (duration-1500)/duration;
  const flank = (duration-2050)/duration;
  const peak = path[peakIndex];
  const lookPitch = clamp(Math.atan2(peak.y-start.y,distance+radius),.06,.38);
  const bitePitch = Math.atan2(height,Math.hypot(peak.x-end.x,peak.z-end.z));
  const biteYaw = Math.atan2(.74*radius,1.28*radius+center.distanceTo(end));
  let jaw = 0;
  function move(root: T.Group, t: number) {
    let d = length*t;
    if (orbit) {
      if (t < flank) d = entryD*t/flank;
      else if (t < rise) d = lerp(entryD,riseD,(t-flank)/(rise-flank));
      else if (t < summit) {
        const u = (t-rise)/(summit-rise);
        d = lerp(riseD,peakD,u+u*u-u*u*u);
      } else if (t < strike) d = peakD;
      else {
        const u = (t-strike)/(1-strike);
        d = lerp(peakD,length,u*u*(2-u));
      }
    }
    at(d,root.position);
    if (!orbit) {
      at(d+.15,next).sub(at(d-.15,prev)).normalize();
      root.rotation.set(-Math.asin(clamp(next.y,-1,1)),Math.atan2(next.x,next.z),0,'YXZ');
      return d;
    }

    // Look ahead through both bends. Unwrap the final turn before facing the caster.
    const lead = Math.min(peakD,d+.38);
    const arc = (d-riseD)/(peakD-riseD);
    const reveal = smoothstep(arc,.5,.94);
    const lunge = smoothstep(t,strike-.02,strike+380/duration);
    at(lead+.35,next).sub(at(lead-.35,prev)).normalize();
    // Ease through the upright pose without using the undefined yaw of a vertical tangent.
    const turn = side*(Math.atan2(next.x,next.z)-yaw);
    const entry = Math.atan2(Math.sin(turn),Math.cos(turn));
    const crest = 1.45+2.63*smoothstep(arc,.33,.67);
    const heading = side*(lerp(lerp(entry,crest,smoothstep(arc,.2,.36)),Math.PI,reveal)+biteYaw*lunge);
    const lift = lerp(-Math.asin(clamp(next.y,-1,1)),-.96,smoothstep(arc,.32,.51));
    const rising = lerp(lift,lookPitch,smoothstep(arc,.48,.81));
    // Draw breath in the held pose before the bite, without shifting the impact point.
    const breath = Math.sin(Math.PI*clamp((t-summit)/(strike-summit),0,1))**2;
    root.position.y += .038*height*breath;
    const pitch = lerp(rising,bitePitch,lunge)-.075*breath;
    root.rotation.set(pitch,yaw+heading,0,'YXZ');
    jaw = smoothstep(t,rise,summit) * (1-smoothstep(t,1-135/duration,1));
    return d;
  }
  // Grow the full S behind the target, keeping the approach clear of the caster.
  function trailLength(d: number, base: number) {
    if (!orbit) return Math.min(d,base);
    const coil = peakD-entryD;
    const u = clamp((d-entryD)/coil,0,1);
    return Math.min(d,lerp(base,coil,u));
  }
  return { at, move, length, trailLength, get jaw() { return jaw; } };
}
export type SpiritFlight = ReturnType<typeof spiritFlight>;
