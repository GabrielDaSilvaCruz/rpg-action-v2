import { enhanceDragonwildsCreatureLook, isQuaterniusDragonUrl } from '../engine/dragonwildsCreature';
import { configureWorldColor, finishModel } from '../engine/surfaceFinish';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { MiniatureData } from '../types/vtt';
import {
  assembleQuaterniusCharacter,
  getDefaultModularConfig,
  getRaceUrl,
  inferRaceFromUrl,
  isQuaterniusModularUrl,
} from '../engine/modularCharacter';

const portraitCache = new Map<string, string>();
const inflightRequests = new Map<string, Promise<string | null>>();

let sharedRenderer: THREE.WebGLRenderer | null = null;
let renderQueue: Promise<void> = Promise.resolve();

function getPortraitRenderer(): THREE.WebGLRenderer | null {
  if (typeof window === 'undefined') return null;
  if (sharedRenderer) return sharedRenderer;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 160;
    sharedRenderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    sharedRenderer.setSize(160, 160, false);
    sharedRenderer.setPixelRatio(1);
    configureWorldColor(sharedRenderer);
    return sharedRenderer;
  } catch {
    return null;
  }
}

export function getMiniPortraitKey(mini?: MiniatureData): string | null {
  if (!mini) return null;
  if (mini.format === 'image' && mini.remoteUrl) return `img:${mini.remoteUrl}`;
  const url = mini.remoteUrl || '';
  if (!url && !mini.modularEquipment) return null;
  const modSig = mini.modularEquipment ? JSON.stringify(mini.modularEquipment) : '';
  return `glb:${url}|${mini.assetId || ''}|${modSig}`;
}

export function getCachedMiniPortrait(mini?: MiniatureData): string | null {
  const key = getMiniPortraitKey(mini);
  if (!key) return null;
  if (key.startsWith('img:')) return mini?.remoteUrl || null;
  return portraitCache.get(key) || null;
}

async function renderGlbHeadshot(mini: MiniatureData): Promise<string | null> {
  const renderer = getPortraitRenderer();
  if (!renderer) return null;

  try {
    const loader = new GLTFLoader();
    const loadScene = async (u: string): Promise<THREE.Object3D> => {
      const g = await loader.loadAsync(u);
      return g.scene;
    };
    let root: THREE.Object3D;
    const isModular = Boolean(mini.modularEquipment) || isQuaterniusModularUrl(mini.remoteUrl);
    if (isModular) {
      const race = mini.modularEquipment?.race || inferRaceFromUrl(mini.remoteUrl);
      const baseUrl = mini.remoteUrl || getRaceUrl(race);
      const baseRaw = await loadScene(baseUrl);
      const cfg = {
        ...getDefaultModularConfig(race),
        ...(mini.modularEquipment || {}),
        // Sem armas na mão no retrato para não cobrir o rosto
        rightHandWeapon: 'none',
        leftHandWeapon: 'none',
      };
      root = await assembleQuaterniusCharacter(baseRaw, cfg, baseUrl, loadScene, false);
    } else if (mini.remoteUrl) {
      root = await loadScene(mini.remoteUrl);
      if (isQuaterniusDragonUrl(mini.remoteUrl)) enhanceDragonwildsCreatureLook(root);
      finishModel(root, mini.remoteUrl, Boolean(mini.isPropOnly));
    } else {
      return null;
    }

    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return null;

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    // Centraliza o modelo na origem com os pés em y = 0
    root.position.set(-center.x, -box.min.y, -center.z);
    root.updateMatrixWorld(true);

    const scene = new THREE.Scene();
    scene.add(root);

    // Iluminação quente estilo retrato RPG (key dourada + fill suave + rim atrás)
    const hemi = new THREE.HemisphereLight(0xfff5e4, 0x26211c, 1.35);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffe7bd, 1.85);
    keyLight.position.set(1.6, 2.4, 2.8);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.85);
    rimLight.position.set(-2.0, 2.0, -2.0);
    scene.add(rimLight);

    // Foco bem próximo no rosto/busto (topo do personagem)
    const isTallHumanoid = isModular || size.y >= size.x * 0.95;
    const headY = isTallHumanoid ? size.y * 0.85 : size.y * 0.65;
    const frameSpan = isTallHumanoid
      ? Math.max(0.32, size.y * 0.27)
      : Math.max(0.4, Math.max(size.x, size.y) * 0.72);
    const fov = 30;
    const dist = ((frameSpan / 2) / Math.tan(THREE.MathUtils.degToRad(fov / 2))) * 1.16;

    const camera = new THREE.PerspectiveCamera(fov, 1, 0.05, 50);
    // Leve ângulo 3/4 clássico de retrato para destacar o rosto em 3D
    camera.position.set(dist * 0.16, headY + frameSpan * 0.04, dist);
    camera.lookAt(0, headY, 0);

    renderer.clear();
    renderer.render(scene, camera);
    const dataUrl = renderer.domElement.toDataURL('image/png');

    // Libera recursos temporários da cena de retrato
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          if (m) m.dispose();
        });
      }
    });

    return dataUrl;
  } catch {
    return null;
  }
}

/**
 * Gera e faz cache de um retrato 3D (rosto/busto) do modelo GLB da miniatura.
 */
export function requestMiniPortrait(mini?: MiniatureData): Promise<string | null> {
  const key = getMiniPortraitKey(mini);
  if (!key || !mini) return Promise.resolve(null);
  if (key.startsWith('img:')) return Promise.resolve(mini.remoteUrl || null);

  const cached = portraitCache.get(key);
  if (cached) return Promise.resolve(cached);

  const existing = inflightRequests.get(key);
  if (existing) return existing;

  const task = new Promise<string | null>((resolve) => {
    renderQueue = renderQueue
      .then(async () => {
        const result = await renderGlbHeadshot(mini);
        if (result) {
          portraitCache.set(key, result);
        }
        resolve(result);
      })
      .catch(() => resolve(null))
      .finally(() => {
        inflightRequests.delete(key);
      });
  });

  inflightRequests.set(key, task);
  return task;
}
