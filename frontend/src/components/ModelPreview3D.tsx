import { configureWorldColor, finishModel } from '../engine/surfaceFinish';
import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Loader2 } from 'lucide-react';
import {
  BaseStyle,
  FootprintSize,
  MiniFinish,
  ModelFormat,
  ModularEquipmentConfig,
  TILE_SIZE,
} from '../types/vtt';
import {
  loadAndParseAsset,
  MiniAnimationControl,
  normalizeAndDimensionModel,
} from '../engine/modelNormalizer';
import {
  assembleQuaterniusCharacter,
  attachUalAnimationsToMonster,
  getRaceUrl,
  isQuaterniusModularUrl,
  isQuaterniusUalMonsterUrl,
} from '../engine/modularCharacter';
import { createMiniBase } from '../engine/proceduralModels';
import {
  addBatFlightToDragon,
  enhanceDragonwildsCreatureLook,
  isQuaterniusDragonUrl,
} from '../engine/dragonwildsCreature';
import { apiUrl } from '../utils/backendUrl';

// Singleton compartilhado de renderização WebGL para previews:
// Garante que NUNCA sejam criados mais de 1 contexto WebGL para prévias 3D,
// evitando que o Chrome exceda o limite de 16 contextos e derrube o tabuleiro principal.
let sharedPreviewRenderer: THREE.WebGLRenderer | null = null;

function getSharedPreviewRenderer(): THREE.WebGLRenderer {
  if (!sharedPreviewRenderer) {
    sharedPreviewRenderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: false,
      powerPreference: 'low-power',
    });
    configureWorldColor(sharedPreviewRenderer);
  }
  return sharedPreviewRenderer;
}

interface ModelPreview3DProps {
  format: ModelFormat;
  assetId?: string;
  remoteUrl?: string;
  rawObject?: THREE.Object3D | null;
  imagePreviewUrl?: string | null;
  footprint: FootprintSize;
  scaleMultiplier?: number;
  fixZUp?: boolean;
  modelRotX?: number;
  modelRotY?: number;
  modelRotZ?: number;
  showBase?: boolean;
  baseStyle?: BaseStyle;
  finish: MiniFinish;
  color: string;
  isPropOnly?: boolean;
  showFrontIndicator?: boolean;
  autoRotate?: boolean;
  showCollision?: boolean;
  collisionWidth?: number;
  collisionDepth?: number;
  label?: string;
  sizePx?: number;
  portrait?: boolean;
  rearView?: boolean;
  className?: string;
  modularEquipment?: ModularEquipmentConfig | null;
  attackNonce?: number;
  previewAnimMode?: 'idle' | 'walk' | 'run' | 'attack';
}

function createFrontLabelSprite(): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(16, 185, 129, 0.92)';
    ctx.beginPath();
    ctx.roundRect(8, 8, 240, 56, 16);
    ctx.fill();
    ctx.font = 'bold 30px sans-serif';
    ctx.fillStyle = '#052e16';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FRENTE', 128, 37);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.68, 0.19, 1);
  return sprite;
}

export const ModelPreview3D: React.FC<ModelPreview3DProps> = ({
  format,
  assetId,
  remoteUrl,
  rawObject,
  imagePreviewUrl,
  footprint,
  scaleMultiplier = 1,
  fixZUp = false,
  modelRotX = 0,
  modelRotY = 0,
  modelRotZ = 0,
  showBase = true,
  baseStyle = 'rune',
  finish,
  color,
  isPropOnly = false,
  showFrontIndicator = false,
  autoRotate = true,
  showCollision = false,
  collisionWidth,
  collisionDepth,
  label,
  sizePx = 128,
  portrait = false,
  rearView = false,
  className = '',
  modularEquipment,
  previewAnimMode = 'idle',
  attackNonce = 0,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const animControlRef = useRef<MiniAnimationControl | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modularSig = modularEquipment ? JSON.stringify(modularEquipment) : '';

  useEffect(() => {
    const ctrl = animControlRef.current;
    if (!ctrl) return;
    if (previewAnimMode === 'attack') {
      ctrl.setWalking(false);
      ctrl.setRunning(false);
      ctrl.setAlert(true);
      ctrl.playAttack();
    } else if (previewAnimMode === 'run') {
      ctrl.setAlert(false);
      ctrl.setWalking(true);
      ctrl.setRunning(true);
    } else if (previewAnimMode === 'walk') {
      ctrl.setAlert(false);
      ctrl.setRunning(false);
      ctrl.setWalking(true);
    } else {
      ctrl.setWalking(false);
      ctrl.setRunning(false);
      ctrl.setAlert(false);
    }
  }, [previewAnimMode, attackNonce]);

  useEffect(() => {
    if (format === 'image' || imagePreviewUrl) {
      setLoading(false);
      setError(null);
      return;
    }

    const host = hostRef.current;
    if (!host) return;
    if (!rawObject && !assetId && !remoteUrl) return;

    let cancelled = false;
    let animId = 0;

    const scene = new THREE.Scene();
    const hero = !isPropOnly && isQuaterniusModularUrl(remoteUrl || assetId);
    scene.background = new THREE.Color(hero ? '#212e41' : '#0c1018');

    const studio = hero && !autoRotate && !showFrontIndicator;
    if (studio) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 512;
      const ctx = canvas.getContext('2d')!;
      const glow = ctx.createRadialGradient(256,220,10,256,230,326);
      glow.addColorStop(0, '#506565');
      glow.addColorStop(.6, '#263737');
      glow.addColorStop(1, '#10191a');
      ctx.fillStyle = glow;
      ctx.fillRect(0,0,512,512);
      ctx.strokeStyle = '#d8b97955';
      for (const radius of [171,180]) {
        ctx.beginPath();
        ctx.arc(256,222,radius,0,Math.PI * 2);
        ctx.stroke();
      }
      scene.background = new THREE.CanvasTexture(canvas);
      scene.background.colorSpace = THREE.SRGBColorSpace;
    }
    const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 60);
    const renderer = getSharedPreviewRenderer();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.setSize(sizePx, sizePx, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    if (renderer.domElement.parentElement && renderer.domElement.parentElement !== host) {
      renderer.domElement.parentElement.removeChild(renderer.domElement);
    }
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    // Studio lighting tailored for carved gray chess-stone detail
    const hemi = new THREE.HemisphereLight('#dce7f7', '#262b36', 1.15);
    scene.add(hemi);

    const key = new THREE.DirectionalLight('#fff6e6', 2.0);
    key.position.set(3.2, 5.2, 4.0);
    scene.add(key);

    const rim = new THREE.DirectionalLight('#7cc4fa', 0.95);
    rim.position.set(-3.5, 2.8, -3.2);
    if (hero) {
      hemi.groundColor.setHex(0xe7b794);
      hemi.intensity = 1.42;
      key.position.set(3.2, 3.8, 4.6);
      rim.intensity = 2.4;
    }
    scene.add(rim);

    // Reference tabletop tile pad underneath so user sees footprint proportion
    const previewFootprint = isQuaterniusDragonUrl(remoteUrl || assetId)
      ? (Math.max(4, footprint) as FootprintSize)
      : footprint;
    const fpUnits = Math.max(0.5, previewFootprint || 1) * TILE_SIZE;
    const tilePad = new THREE.Mesh(
      new THREE.BoxGeometry(fpUnits, 0.04, fpUnits),
      new THREE.MeshStandardMaterial({
        color: '#202633',
        roughness: 0.88,
        metalness: 0.06,
      })
    );
    tilePad.position.y = -0.02;
    scene.add(tilePad);

    const gridEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(fpUnits, 0.042, fpUnits)),
      new THREE.LineBasicMaterial({ color: '#475569', transparent: true, opacity: 0.6 })
    );
    gridEdges.position.y = -0.02;
    scene.add(gridEdges);
    if (studio) gridEdges.visible = tilePad.visible = false;

    const turret = new THREE.Group();
    scene.add(turret);

    // Optional front-direction arrow (+Z) so the user can align the character/object's real front
    if (showFrontIndicator) {
      const frontGroup = new THREE.Group();
      frontGroup.userData.isPreviewOwned = true;
      const arrowStart = fpUnits * 0.42;
      const shaftLen = Math.max(0.35, fpUnits * 0.32);
      const arrowMat = new THREE.MeshStandardMaterial({
        color: '#10b981',
        emissive: '#059669',
        emissiveIntensity: 0.65,
        roughness: 0.3,
      });
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, shaftLen), arrowMat);
      shaft.position.set(0, 0.03, arrowStart + shaftLen * 0.5);
      frontGroup.add(shaft);

      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.28, 12), arrowMat);
      cone.rotation.x = Math.PI / 2;
      cone.position.set(0, 0.04, arrowStart + shaftLen + 0.14);
      frontGroup.add(cone);

      const frontSprite = createFrontLabelSprite();
      frontSprite.position.set(0, 0.24, arrowStart + shaftLen + 0.36);
      frontGroup.add(frontSprite);
      turret.add(frontGroup);
    }

    // Optional collision footprint wireframe preview
    if (showCollision) {
      const colW = Math.max(0.5, collisionWidth || footprint || 1) * TILE_SIZE;
      const colD = Math.max(0.5, collisionDepth || footprint || 1) * TILE_SIZE;
      const colH = Math.max(0.85, fpUnits * 0.85);
      const colGeo = new THREE.BoxGeometry(colW, colH, colD);
      const colFill = new THREE.Mesh(
        colGeo,
        new THREE.MeshBasicMaterial({
          color: '#f43f5e',
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
        })
      );
      colFill.userData.isPreviewOwned = true;
      colFill.position.y = colH / 2;
      turret.add(colFill);

      const colWire = new THREE.LineSegments(
        new THREE.EdgesGeometry(colGeo),
        new THREE.LineBasicMaterial({ color: '#fb7185', transparent: true, opacity: 0.85 })
      );
      colWire.userData.isPreviewOwned = true;
      colWire.position.y = colH / 2;
      turret.add(colWire);
    }

    let dragActive = false;
    let lastX = 0;
    let lastY = 0;
    let userYaw = rearView ? Math.PI : showFrontIndicator ? 0.32 : portrait ? -0.14 : studio ? -.22 : 0.38;
    let userPitch = 0.0;

    const onPointerDown = (e: PointerEvent) => {
      dragActive = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragActive) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      userYaw += dx * 0.014;
      if (showFrontIndicator) {
        userPitch = THREE.MathUtils.clamp(userPitch + dy * 0.009, -0.45, 0.75);
      }
    };
    const onPointerUp = () => {
      dragActive = false;
    };

    const canvasEl = renderer.domElement;
    canvasEl.style.cursor = 'grab';
    canvasEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    let activeAnimControl: MiniAnimationControl | null = null;
    let isModularModel = false;

    const mountModel = async () => {
      setLoading(true);
      setError(null);
      try {
        const effectiveUrl =
          modularEquipment?.race && isQuaterniusModularUrl(remoteUrl || assetId)
            ? getRaceUrl(modularEquipment.race)
            : remoteUrl;
        const isDragon = isQuaterniusDragonUrl(effectiveUrl || assetId);
        let sourceObj = rawObject || null;
        if (!sourceObj) {
          const dragonSourceUrl = isDragon
            ? '/models/quaternius/monsters/dragon.glb'
            : effectiveUrl;
          sourceObj = await loadAndParseAsset(
            isDragon ? 'glb' : format,
            assetId,
            dragonSourceUrl
          );
        }
        if (cancelled || !sourceObj) return;
        if (isDragon) {
          const bat = await loadAndParseAsset('glb', undefined, '/models/quaternius/monsters/bat.glb');
          addBatFlightToDragon(sourceObj, bat);
          if (cancelled) return;
        }

        const srcStr = effectiveUrl || assetId || '';
        if (!isPropOnly && isQuaterniusModularUrl(srcStr)) {
          isModularModel = true;
          sourceObj = await assembleQuaterniusCharacter(
            sourceObj,
            modularEquipment,
            srcStr,
            (url) => loadAndParseAsset('glb', undefined, url),
            true
          );
          if (cancelled) return;
        } else if (!isPropOnly && isQuaterniusUalMonsterUrl(srcStr)) {
          isModularModel = true;
          sourceObj = await attachUalAnimationsToMonster(sourceObj, (url) =>
            loadAndParseAsset('glb', undefined, url)
          );
          if (cancelled) return;
        }

        if (showBase && !isPropOnly) {
          const base = createMiniBase(
            previewFootprint,
            color,
            baseStyle || 'rune'
          );
          base.userData.isPreviewOwned = true;
          turret.add(base);
        }

        const { normalizedRoot } = normalizeAndDimensionModel(sourceObj, {
          footprint: previewFootprint,
          scaleMultiplier,
          fixZUp,
          modelRotX,
          modelRotY,
          modelRotZ,
          showBase,
          finish,
          color,
          isPropOnly,
          enableWalkAnimation: isModularModel || isDragon,
        });
        if (isDragon) enhanceDragonwildsCreatureLook(normalizedRoot);
        finishModel(normalizedRoot, srcStr, Boolean(isPropOnly));
        turret.add(normalizedRoot);
        activeAnimControl = (normalizedRoot.userData?.animControl as MiniAnimationControl) || null;
        animControlRef.current = activeAnimControl;
        if (activeAnimControl) {
          if (previewAnimMode === 'attack') {
            activeAnimControl.setAlert(true);
            activeAnimControl.playAttack();
          } else if (previewAnimMode === 'run') {
            activeAnimControl.setWalking(true);
            activeAnimControl.setRunning(true);
          } else if (previewAnimMode === 'walk') {
            activeAnimControl.setWalking(true);
            activeAnimControl.setRunning(false);
          }
        }

        // Fit camera cleanly to the normalized bounding box
        turret.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(turret);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const maxDim = Math.max(fpUnits * (showFrontIndicator ? 1.3 : 1.05), size.x, size.y, size.z, 0.85);
        const dist = maxDim * 1.95;
        const height = normalizedRoot.userData.heroHeight || normalizedRoot.userData.normalizedHeight;
        if (hero && height && !showFrontIndicator && (portrait || !autoRotate)) {
          // Keep the face in frame regardless of weapon length and stature.
          const tall = ['antlers','astral','crimson','bone','eclipse','sun','skull','frost'].includes(modularEquipment?.adornment || '') || modularEquipment?.race?.startsWith('tiefling');
          const y = (showBase ? 0.085 : 0) + height * (portrait ? (tall ? 0.94 : 0.89) : tall ? .56 : .50);
          camera.position.set(0, y + height * (portrait ? 0.04 : 0.17), height * (portrait ? 0.76 : tall ? 2.23 : 2.12));
          camera.lookAt(0, y, 0);
        } else {
          camera.position.set(0, center.y + maxDim * 0.72, dist);
          camera.lookAt(0, Math.max(0.28, center.y * 0.92), 0);
        }
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        console.error('Erro no preview 3D:', err);
        setLoading(false);
        setError('Preview indisponivel');
      }
    };

    void mountModel();

    let lastRenderTime = 0;
    const animate = (time: number) => {
      if (cancelled) return;
      animId = requestAnimationFrame(animate);
      if (renderer.domElement.parentElement !== host) return;
      const dtMs = time - lastRenderTime;
      if (dtMs < 33) return; // Cap previews at ~30 FPS to save GPU
      lastRenderTime = time;
      if (activeAnimControl) {
        const dt = Math.min(0.08, dtMs / 1000);
        if (activeAnimControl.stepMixer) activeAnimControl.stepMixer(dt);
        else activeAnimControl.mixer.update(dt);
      }
      if (!dragActive && autoRotate && !showFrontIndicator) {
        userYaw += 0.01;
      }
      turret.rotation.y = userYaw;
      turret.rotation.x = showFrontIndicator ? userPitch : 0;
      renderer.render(scene, camera);
    };
    animId = requestAnimationFrame(animate);

    return () => {
      cancelled = true;
      animControlRef.current = null;
      cancelAnimationFrame(animId);
      canvasEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      if (activeAnimControl) {
        activeAnimControl.mixer.stopAllAction();
        activeAnimControl.mixer.uncacheRoot(turret);
      }
      const disposePreviewOwned = (obj: THREE.Object3D, inheritedOwned = false) => {
        const ownedHere = inheritedOwned || Boolean(obj.userData.isPreviewOwned);
        if (obj instanceof THREE.Sprite) {
          const mat = obj.material as THREE.SpriteMaterial;
          mat.map?.dispose();
          mat.dispose();
          return;
        }
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
          // Nunca descarta geometria/material compartilhado de parsedModelCache
          if (ownedHere) {
            obj.geometry?.dispose();
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            if (m && (ownedHere || m.userData?.__clonedMaterial)) {
              m.dispose();
            }
          });
        }
        for (const ch of obj.children) {
          disposePreviewOwned(ch, ownedHere);
        }
      };
      if (scene.background instanceof THREE.Texture) scene.background.dispose();
      disposePreviewOwned(turret);
      tilePad.geometry.dispose();
      (tilePad.material as THREE.Material).dispose();
      gridEdges.geometry.dispose();
      (gridEdges.material as THREE.Material).dispose();
      hemi.dispose();
      key.dispose();
      rim.dispose();
      if (host.contains(canvasEl)) {
        host.removeChild(canvasEl);
      }
    };
  }, [
    format,
    assetId,
    remoteUrl,
    rawObject,
    imagePreviewUrl,
    footprint,
    scaleMultiplier,
    fixZUp,
    modelRotX,
    modelRotY,
    modelRotZ,
    showBase,
    baseStyle,
    finish,
    color,
    isPropOnly,
    showFrontIndicator,
    autoRotate,
    showCollision,
    collisionWidth,
    collisionDepth,
    sizePx,
    portrait,
    rearView,
    modularSig,
  ]);

  if (format === 'image' || imagePreviewUrl) {
    const imgSrc =
      imagePreviewUrl ||
      (remoteUrl
        ? remoteUrl.startsWith('http')
          ? apiUrl(`/api/assets/proxy?url=${encodeURIComponent(remoteUrl)}`)
          : apiUrl(remoteUrl)
        : assetId
        ? apiUrl(`/api/assets/${encodeURIComponent(assetId)}`)
        : null);

    return (
      <div
        className={`relative flex items-center justify-center rounded-xl bg-[#0c1018] border border-stone-700/80 overflow-hidden shrink-0 ${className}`}
        style={{ width: `min(100%, ${sizePx}px)`, maxWidth: sizePx, aspectRatio: '1 / 1' }}
        title={label || 'Previa do Tazo'}
      >
        {imgSrc ? (
          <img
            src={imgSrc}
            alt={label || 'Tazo'}
            className="w-4/5 h-4/5 rounded-full object-cover border-[3px] shadow-lg bg-[#141923]"
            style={{ borderColor: color || '#d97706' }}
          />
        ) : (
          <span className="text-[10px] text-stone-500 px-2 text-center">Tazo</span>
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative rounded-xl bg-[#0c1018] border border-stone-700/80 overflow-hidden shrink-0 select-none ${className}`}
      style={{ width: `min(100%, ${sizePx}px)`, maxWidth: sizePx, aspectRatio: '1 / 1' }}
      title={label ? `${label} (arraste para girar)` : 'Arraste para girar o preview 3D'}
    >
      <div ref={hostRef} className="w-full h-full" />
      {loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0c1018]/80 text-[10px] text-amber-300 gap-1 pointer-events-none">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Carregando 3D...</span>
        </div>
      )}
      {error && !loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0c1018]/90 text-[10px] text-rose-300 px-2 text-center pointer-events-none">
          {error}
        </div>
      )}
      {!loading && !error && (autoRotate || showFrontIndicator || isPropOnly) && (
        <span className="absolute bottom-1 right-1.5 text-[9px] font-mono-tabular px-1.5 py-0.5 rounded bg-black/60 text-stone-300 pointer-events-none">
          {footprint}x{footprint} · 3D
        </span>
      )}
    </div>
  );
};
