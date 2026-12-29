export type GameHudMode = 'ready' | 'moving' | 'aiming' | 'busy';

// O movimento local é atualizado antes da posição da sala. Espere a parada
// para escolher o alvo e evite piscar avisos entre passos ou trocas de direção.
export class GameHud {
  private mode: GameHudMode = 'ready';
  private showAfter = 0;

  constructor(private notify: (mode: GameHudMode) => void) {}

  update(now: number, next: GameHudMode) {
    if (next === 'moving') this.showAfter = now + 150;
    if (next === 'ready' && now < this.showAfter) next = 'moving';
    if (next === this.mode) return;
    this.mode = next;
    this.notify(next);
  }
}
