// O clipe Roll é estacionário. O deslocamento usa o mesmo intervalo da animação.
export const ROLL_SECONDS = 0.7;
const ROLL_DISTANCE = 2.5;

export function startRoll(id: string, yaw: number, forward: number, stickX: number, stickZ: number) {
  const magnitude = Math.hypot(stickX, stickZ);
  const sign = forward < 0 ? -1 : 1;
  return {
    id,
    x: magnitude ? stickX / magnitude : Math.sin(yaw) * sign,
    z: magnitude ? stickZ / magnitude : Math.cos(yaw) * sign,
    elapsed: 0,
  };
}

export function advanceRoll(roll: ReturnType<typeof startRoll>, dt: number) {
  // Integra a curva entre quadros para manter a distância em qualquer FPS.
  const progress = (t: number) => t * t * (3 - 2 * t);
  const before = roll.elapsed / ROLL_SECONDS;
  roll.elapsed = Math.min(ROLL_SECONDS, roll.elapsed + dt);
  return ROLL_DISTANCE * (progress(roll.elapsed / ROLL_SECONDS) - progress(before));
}
