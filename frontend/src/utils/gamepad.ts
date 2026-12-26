import { useEffect, useState } from 'react';

export type GamepadBrand = 'xbox' | 'playstation' | 'nintendo' | 'generic';
export type InputMode = 'keyboard' | 'gamepad';

export interface GamepadSnapshot {
  connected: boolean;
  index: number;
  id: string;
  brand: GamepadBrand;
  /** Analógico esquerdo X (-1 esquerda, +1 direita), já com deadzone aplicada. */
  lx: number;
  /** Analógico esquerdo Y (-1 cima/frente, +1 baixo/trás), já com deadzone aplicada. */
  ly: number;
  /** Analógico direito X (-1 esquerda, +1 direita), já com deadzone aplicada. */
  rx: number;
  /** Analógico direito Y (-1 cima, +1 baixo), já com deadzone aplicada. */
  ry: number;
  /** Gatilho esquerdo (0..1). */
  lt: number;
  /** Gatilho direito (0..1). */
  rt: number;
  /** Botões normalizados W3C (0..17): 0=A/X, 1=B/O, 2=X/Sq, 3=Y/Tri, 4=LB, 5=RB, 6=LT, 7=RT, 8=Select, 9=Start, 10=L3, 11=R3, 12..15=DPad, 16=Home, 17=Touchpad. */
  buttons: boolean[];
  /** Verdadeiro se qualquer eixo ou botão estiver ativo neste quadro. */
  hasActivity: boolean;
}

const EMPTY_BUTTONS = new Array<boolean>(18).fill(false);

const EMPTY_SNAPSHOT: GamepadSnapshot = {
  connected: false,
  index: -1,
  id: '',
  brand: 'generic',
  lx: 0,
  ly: 0,
  rx: 0,
  ry: 0,
  lt: 0,
  rt: 0,
  buttons: EMPTY_BUTTONS,
  hasActivity: false,
};

// Objeto reutilizável para leitura a 60/120 Hz sem alocar lixo na memória
const _sharedButtons = new Array<boolean>(18).fill(false);
const _sharedSnapshot: GamepadSnapshot = {
  connected: false,
  index: -1,
  id: '',
  brand: 'generic',
  lx: 0,
  ly: 0,
  rx: 0,
  ry: 0,
  lt: 0,
  rt: 0,
  buttons: _sharedButtons,
  hasActivity: false,
};

export const EMPTY_GAMEPAD_SNAPSHOT: GamepadSnapshot = EMPTY_SNAPSHOT;

// Guarda eixos em repouso ao detectar o controle para diferenciar D-Pad (repouso=0) de gatilhos (repouso=-1)
const _restAxesByPad = new Map<string, number[]>();
let _lastReadAt = -1;
let _lastReadConnected = false;

const STICK_DEADZONE = 0.18;
const TRIGGER_DEADZONE = 0.18;

export function detectGamepadBrand(id: string): GamepadBrand {
  const s = (id || '').toLowerCase();
  if (/dualshock|dualsense|playstation|sony|054c|ps4|ps5|wireless controller/.test(s)) {
    return 'playstation';
  }
  if (/nintendo|switch|pro controller|joy-con|057e/.test(s)) {
    return 'nintendo';
  }
  if (/xbox|xinput|microsoft|045e|360|x-box/.test(s)) {
    return 'xbox';
  }
  return 'generic';
}

function applyRadialDeadzone(rawX: number, rawY: number, deadzone = STICK_DEADZONE): [number, number] {
  const mag = Math.hypot(rawX, rawY);
  if (mag <= deadzone || !Number.isFinite(mag)) return [0, 0];
  const clampedMag = Math.min(1, mag);
  const rescaled = (clampedMag - deadzone) / (1 - deadzone);
  // Curva suave para precisão no movimento lento e agilidade no máximo
  const curved = Math.pow(rescaled, 1.3);
  const scale = curved / mag;
  return [rawX * scale, rawY * scale];
}

function getActiveBrowserGamepad(): Gamepad | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return null;
  }
  const pads = navigator.getGamepads();
  if (!pads) return null;
  let fallback: Gamepad | null = null;
  for (let i = 0; i < pads.length; i += 1) {
    const gp = pads[i];
    if (!gp || !gp.connected) continue;
    if (!fallback) fallback = gp;
    // Prefere o controle que tem atividade recente ou mapeamento padrão
    const anyBtn = gp.buttons.some((b) => b.pressed || b.value > 0.2);
    const anyAxis = gp.axes.some((a) => Math.abs(a) > 0.25);
    if (anyBtn || anyAxis) return gp;
    if (gp.mapping === 'standard' && fallback.mapping !== 'standard') {
      fallback = gp;
    }
  }
  return fallback;
}

/**
 * Lê o estado instantâneo do controle conectado (zero alocação por quadro).
 * Quando não há controle conectado, retorna `connected: false` imediatamente.
 */
export function readGamepadSnapshot(): GamepadSnapshot {
  // Compartilha a mesma leitura entre TabletopViewport e App no mesmo quadro (evita IPC duplicado a 120 FPS)
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (_lastReadAt >= 0 && now - _lastReadAt < 4) {
    return _lastReadConnected ? _sharedSnapshot : EMPTY_SNAPSHOT;
  }
  _lastReadAt = now;

  const gp = getActiveBrowserGamepad();
  if (!gp) {
    _lastReadConnected = false;
    return EMPTY_SNAPSHOT;
  }
  _lastReadConnected = true;

  const axes = gp.axes || [];
  const btns = gp.buttons || [];
  const padKey = `${gp.index}:${gp.id}:${axes.length}:${btns.length}`;
  if (!_restAxesByPad.has(padKey)) {
    _restAxesByPad.set(padKey, Array.from(axes));
  }
  const restAxes = _restAxesByPad.get(padKey) || [];

  // Controles HID Android/Linux (ex.: Zikway/GameSir 3537:1041, Ipega, Mocute, etc.)
  // reportam mapping !== 'standard' com 15-19 botões contendo lacunas BTN_C (#2) e BTN_Z (#5):
  //   0=A, 1=B, 2=C(vazio), 3=X, 4=Y, 5=Z(vazio), 6=LB, 7=RB, 8=LT, 9=RT,
  //   10=Select, 11=Start, 12=Home, 13=L3, 14=R3, e D-Pad nos eixos HAT0X/HAT0Y (axes[6/7]).
  const useAndroidHid16Layout =
    gp.mapping !== 'standard' &&
    (btns.length >= 15 || /zikway|gamesir|3537|ipega|mocute|flydigi|hid gamepad/i.test(gp.id || ''));

  // Controles compactos não-standard de 10-14 botões no Linux:
  //   0..3=A/B/X/Y, 4/5=LB/RB, 6=Select, 7=Start, 8=L3, 9=R3
  const useLinuxCompactLayout =
    !useAndroidHid16Layout && gp.mapping !== 'standard' && btns.length >= 10 && btns.length < 15;

  // Analógicos: esquerdo = axes[0/1], direito = axes[2/3]
  const rawLx = axes[0] ?? 0;
  const rawLy = axes[1] ?? 0;
  const rawRx = axes[2] ?? 0;
  const rawRy = axes[3] ?? 0;

  const [lx, ly] = applyRadialDeadzone(rawLx, rawLy);
  const [rx, ry] = applyRadialDeadzone(rawRx, rawRy);

  for (let i = 0; i < _sharedButtons.length; i += 1) {
    _sharedButtons[i] = false;
  }

  let anyBtn = false;
  const rawPressed = (idx: number) => {
    const b = btns[idx];
    return Boolean(b && (b.pressed || b.value > 0.5));
  };

  for (let i = 0; i < btns.length; i += 1) {
    if (rawPressed(i)) {
      anyBtn = true;
    }
  }

  if (useAndroidHid16Layout) {
    _sharedButtons[0] = rawPressed(0);   // A / ✕ (BTN_A)
    _sharedButtons[1] = rawPressed(1);   // B / ○ (BTN_B)
    _sharedButtons[2] = rawPressed(3);   // X / □ (BTN_X — pula lacuna BTN_C em #2)
    _sharedButtons[3] = rawPressed(4);   // Y / △ (BTN_Y)
    _sharedButtons[4] = rawPressed(6);   // LB / L1 (BTN_TL — pula lacuna BTN_Z em #5)
    _sharedButtons[5] = rawPressed(7);   // RB / R1 (BTN_TR)
    _sharedButtons[6] = rawPressed(8);   // LT / L2 (BTN_TL2)
    _sharedButtons[7] = rawPressed(9);   // RT / R2 (BTN_TR2)
    _sharedButtons[8] = rawPressed(10);  // Select / View (BTN_SELECT)
    _sharedButtons[9] = rawPressed(11);  // Start / Menu (BTN_START)
    _sharedButtons[16] = rawPressed(12); // Home (BTN_MODE)
    _sharedButtons[10] = rawPressed(13); // L3 (BTN_THUMBL — Correr Fortnite!)
    _sharedButtons[11] = rawPressed(14); // R3 (BTN_THUMBR — Câmera!)
  } else if (useLinuxCompactLayout) {
    for (let i = 0; i <= 5; i += 1) _sharedButtons[i] = rawPressed(i);
    _sharedButtons[8] = rawPressed(6);  // Select
    _sharedButtons[9] = rawPressed(7);  // Start
    _sharedButtons[10] = rawPressed(8); // L3 (Correr)
    _sharedButtons[11] = rawPressed(9); // R3 (Câmera)
    if (btns.length >= 12) {
      _sharedButtons[6] = rawPressed(10); // LT
      _sharedButtons[7] = rawPressed(11); // RT
    }
  } else {
    for (let i = 0; i < _sharedButtons.length; i += 1) {
      _sharedButtons[i] = rawPressed(i);
    }
  }

  // D-Pad por eixos hat (ABS_HAT0X/ABS_HAT0Y) em controles não-standard (inclui Zikway/GameSir 16 botões!)
  if (gp.mapping !== 'standard') {
    if (axes.length >= 8 && Math.abs(restAxes[6] ?? 0) < 0.3 && Math.abs(restAxes[7] ?? 0) < 0.3) {
      const hatX = axes[6] ?? 0;
      const hatY = axes[7] ?? 0;
      if (hatY < -0.5) { _sharedButtons[12] = true; anyBtn = true; }
      if (hatY > 0.5) { _sharedButtons[13] = true; anyBtn = true; }
      if (hatX < -0.5) { _sharedButtons[14] = true; anyBtn = true; }
      if (hatX > 0.5) { _sharedButtons[15] = true; anyBtn = true; }
    } else if (
      !useAndroidHid16Layout &&
      axes.length >= 6 &&
      Math.abs(restAxes[4] ?? 0) < 0.3 &&
      Math.abs(restAxes[5] ?? 0) < 0.3
    ) {
      const hatX = axes[4] ?? 0;
      const hatY = axes[5] ?? 0;
      if (hatY < -0.5) { _sharedButtons[12] = true; anyBtn = true; }
      if (hatY > 0.5) { _sharedButtons[13] = true; anyBtn = true; }
      if (hatX < -0.5) { _sharedButtons[14] = true; anyBtn = true; }
      if (hatX > 0.5) { _sharedButtons[15] = true; anyBtn = true; }
    }
  }

  // Gatilhos LT/RT:
  // Em HID 16 botões (ABS_GAS=axes[4]=RT, ABS_BRAKE=axes[5]=LT), lê o analógico se descansar em -1, mais botão digital
  const hasHidTriggers45 =
    axes.length >= 6 && (restAxes[4] ?? 0) < -0.8 && (restAxes[5] ?? 0) < -0.8;
  const ltAnalog = hasHidTriggers45
    ? ((useAndroidHid16Layout ? (axes[5] ?? -1) : (axes[4] ?? -1)) + 1) * 0.5
    : 0;
  const rtAnalog = hasHidTriggers45
    ? ((useAndroidHid16Layout ? (axes[4] ?? -1) : (axes[5] ?? -1)) + 1) * 0.5
    : 0;
  const ltRaw = Math.max(
    ltAnalog,
    useAndroidHid16Layout || useLinuxCompactLayout
      ? (_sharedButtons[6] ? 1 : 0)
      : (btns[6]?.value ?? (_sharedButtons[6] ? 1 : 0))
  );
  const rtRaw = Math.max(
    rtAnalog,
    useAndroidHid16Layout || useLinuxCompactLayout
      ? (_sharedButtons[7] ? 1 : 0)
      : (btns[7]?.value ?? (_sharedButtons[7] ? 1 : 0))
  );
  const lt = ltRaw > TRIGGER_DEADZONE ? Math.min(1, (ltRaw - TRIGGER_DEADZONE) / (1 - TRIGGER_DEADZONE)) : 0;
  const rt = rtRaw > TRIGGER_DEADZONE ? Math.min(1, (rtRaw - TRIGGER_DEADZONE) / (1 - TRIGGER_DEADZONE)) : 0;

  _sharedSnapshot.connected = true;
  _sharedSnapshot.index = gp.index;
  _sharedSnapshot.id = gp.id || 'Controle';
  _sharedSnapshot.brand = detectGamepadBrand(gp.id || '');
  _sharedSnapshot.lx = lx;
  _sharedSnapshot.ly = ly;
  _sharedSnapshot.rx = rx;
  _sharedSnapshot.ry = ry;
  _sharedSnapshot.lt = lt;
  _sharedSnapshot.rt = rt;
  _sharedSnapshot.hasActivity = anyBtn || lx !== 0 || ly !== 0 || rx !== 0 || ry !== 0 || lt > 0 || rt > 0;

  return _sharedSnapshot;
}

export interface GamepadButtonLabels {
  confirm: string;
  cancel: string;
  actionX: string;
  actionY: string;
  lb: string;
  rb: string;
  lt: string;
  rt: string;
  back: string;
  start: string;
}

export function getGamepadLabels(brand: GamepadBrand): GamepadButtonLabels {
  if (brand === 'playstation') {
    return {
      confirm: '✕',
      cancel: '○',
      actionX: '□',
      actionY: '△',
      lb: 'L1',
      rb: 'R1',
      lt: 'L2',
      rt: 'R2',
      back: 'Share',
      start: 'Options',
    };
  }
  if (brand === 'nintendo') {
    return {
      confirm: 'B',
      cancel: 'A',
      actionX: 'Y',
      actionY: 'X',
      lb: 'L',
      rb: 'R',
      lt: 'ZL',
      rt: 'ZR',
      back: '−',
      start: '+',
    };
  }
  return {
    confirm: 'A',
    cancel: 'B',
    actionX: 'X',
    actionY: 'Y',
    lb: 'LB',
    rb: 'RB',
    lt: 'LT',
    rt: 'RT',
    back: 'View',
    start: 'Menu',
  };
}

export interface GamepadStatus {
  connected: boolean;
  name: string;
  brand: GamepadBrand;
  inputMode: InputMode;
}

/**
 * Monitora conexão/desconexão de controles e alterna automaticamente os prompts
 * entre teclado/mouse e controle conforme o último dispositivo usado.
 */
export function useGamepadStatus(): GamepadStatus {
  const [status, setStatus] = useState<GamepadStatus>({
    connected: false,
    name: '',
    brand: 'generic',
    inputMode: 'keyboard',
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const syncConnected = (forceGamepadMode = false) => {
      const snap = readGamepadSnapshot();
      if (snap.connected) {
        const cleanName = (snap.id || 'Controle').replace(/\s*\(STANDARD GAMEPAD.*?\)\s*/i, '').trim();
        setStatus((prev) => ({
          connected: true,
          name: cleanName || 'Controle',
          brand: snap.brand,
          inputMode: forceGamepadMode ? 'gamepad' : prev.inputMode,
        }));
      } else {
        setStatus((prev) =>
          prev.connected || prev.inputMode !== 'keyboard'
            ? { connected: false, name: '', brand: 'generic', inputMode: 'keyboard' }
            : prev
        );
      }
    };

    const onConnected = () => syncConnected(true);
    const onDisconnected = () => syncConnected(false);
    const onKeyboardOrMouse = () => {
      setStatus((prev) => (prev.inputMode === 'gamepad' ? { ...prev, inputMode: 'keyboard' } : prev));
    };

    syncConnected(false);
    window.addEventListener('gamepadconnected', onConnected);
    window.addEventListener('gamepaddisconnected', onDisconnected);
    window.addEventListener('keydown', onKeyboardOrMouse, { passive: true });
    window.addEventListener('pointerdown', onKeyboardOrMouse, { passive: true });

    // Alguns navegadores só expõem o controle em getGamepads() após apertar algum botão
    const pollId = window.setInterval(() => {
      const snap = readGamepadSnapshot();
      if (snap.connected) {
        const cleanName = (snap.id || 'Controle').replace(/\s*\(STANDARD GAMEPAD.*?\)\s*/i, '').trim();
        setStatus((prev) => {
          const nextMode: InputMode = snap.hasActivity ? 'gamepad' : prev.inputMode;
          if (
            prev.connected &&
            prev.brand === snap.brand &&
            prev.name === (cleanName || 'Controle') &&
            prev.inputMode === nextMode
          ) {
            return prev;
          }
          return {
            connected: true,
            name: cleanName || 'Controle',
            brand: snap.brand,
            inputMode: nextMode,
          };
        });
      } else {
        setStatus((prev) =>
          prev.connected
            ? { connected: false, name: '', brand: 'generic', inputMode: 'keyboard' }
            : prev
        );
      }
    }, 250);

    return () => {
      window.clearInterval(pollId);
      window.removeEventListener('gamepadconnected', onConnected);
      window.removeEventListener('gamepaddisconnected', onDisconnected);
      window.removeEventListener('keydown', onKeyboardOrMouse);
      window.removeEventListener('pointerdown', onKeyboardOrMouse);
    };
  }, []);

  return status;
}
