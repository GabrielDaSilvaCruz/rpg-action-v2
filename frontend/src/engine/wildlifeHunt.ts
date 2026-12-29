import type { Group } from 'three';
import type { AttackEffectEvent, MiniatureData, Spell, WildlifeTarget } from '../types/vtt';
import { SPELL_STATS } from '../utils/archery';

type Point = { x: number; y: number; z: number };
type Animal = { id: string; kind: WildlifeTarget['kind']; group: Group };
type Catch = Point & { impact: number; until: number };

export function wildlifeHunt() {
  const catches = new Map<string,Catch>();
  let animals: Animal[] = [];
  let scene = '';
  let tracked: Animal | undefined;
  return {
    reset(sceneId: string, birds: {group:Group}[], fish: {group:Group}[]) {
      scene = sceneId;
      animals = [];
      tracked = undefined;
      for (const kind of ['bird','fish'] as const) {
        const entries = kind === 'bird' ? birds : fish;
        entries.forEach(({group},slot) => animals.push({ id: kind+':'+slot, kind, group }));
      }
    },
    reserve(effect: AttackEffectEvent, now: number) {
      const hit = effect.wildlifeHit;
      if (!hit || !effect.arrow?.contact || (effect.sceneId && effect.sceneId !== scene)) return;
      const impact = now+effect.arrow.flightMs;
      catches.set(scene+'/'+hit.id, {
        x: effect.toX, y: effect.arrow.toY, z: effect.toZ,
        impact, until: impact+(hit.kind==='bird' ? 28000 : 22000),
      });
    },
    update(now: number) {
      if (!catches.size) return;
      for (const animal of animals) {
        const caught = catches.get(scene+'/'+animal.id);
        if (!caught) continue;
        animal.group.visible = now < caught.impact || now >= caught.until;
        // Keep the moving animal at the validated point until the projectile arrives.
        if (now < caught.impact) {
          const p = animal.group.position;
          p.set(caught.x,animal.kind === 'fish' ? p.y : caught.y,caught.z);
        }
      }
      for (const [key, caught] of catches) if (now>=caught.until) catches.delete(key);
    },
    aim(camera:Point, dir:Point, actor:MiniatureData, fromY:number, charge:number, spell?:Spell) {
      const range = spell ? 9+(SPELL_STATS[spell].range-9)*charge : 7+18*charge;
      let best = Infinity;
      let candidate: Animal | undefined;
      for (const animal of animals) {
        const g = animal.group;
        if (!g.visible || !g.parent?.visible || (catches.size && catches.has(scene+'/'+animal.id))) continue;
        const { x,y,z } = g.position;
        const dx=x-camera.x, dy=y-camera.y, dz=z-camera.z;
        const along=dx*dir.x+dy*dir.y+dz*dir.z;
        if (along<=0) continue;
        // Allow for a moving wing or tail. Keep a little more tolerance while
        // tracking, and rank by reticle alignment when two animals overlap.
        const bird = animal.kind==='bird';
        const radius = Math.min(bird ? .94 : .69,
          (bird ? .44 : .33)+along*.024+(animal===tracked ? .14 : 0));
        const offsetSq = Math.max(0,dx*dx+dy*dy+dz*dz-along*along);
        if (offsetSq > radius*radius) continue;
        const score = offsetSq/(along*along)+along*.000002;
        if (score>=best) continue;
        const distance = Math.hypot(x-actor.x,y-fromY,z-actor.z);
        if (distance<.8 || distance>range) continue;
        best = score;
        candidate = animal;
      }
      tracked = candidate;
      if (!candidate) return;
      const { id,kind,group } = candidate;
      const {x,y,z} = group.position;
      return {id,kind,name:group.name,x,y,z};
    },
  };
}
