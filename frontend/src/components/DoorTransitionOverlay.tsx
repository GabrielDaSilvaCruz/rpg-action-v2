import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { SceneEnvironment } from '../types/vtt';

export interface DoorTransitionState {
  targetName: string;
  phase: 'entering' | 'loading' | 'opening' | 'exiting';
  environment?: SceneEnvironment;
  loadedAssets?: number;
  totalAssets?: number;
}

const ENV_LIGHT_THEMES: Record<
  SceneEnvironment,
  { keyHex: number; backHex: number; rimHex: number; haloCss: string }
> = {
  sunny: {
    keyHex: 0xfff0c4,
    backHex: 0xffe49e,
    rimHex: 0x7dd3fc,
    haloCss: 'radial-gradient(circle, rgba(254, 240, 138, 0.34) 0%, rgba(56, 189, 248, 0.16) 45%, rgba(0,0,0,0) 74%)',
  },
  sunset: {
    keyHex: 0xffc692,
    backHex: 0xf97316,
    rimHex: 0xfb7185,
    haloCss: 'radial-gradient(circle, rgba(251, 146, 60, 0.38) 0%, rgba(225, 29, 72, 0.16) 46%, rgba(0,0,0,0) 74%)',
  },
  starry: {
    keyHex: 0xdbeafe,
    backHex: 0x60a5fa,
    rimHex: 0x818cf8,
    haloCss: 'radial-gradient(circle, rgba(96, 165, 250, 0.28) 0%, rgba(79, 70, 229, 0.14) 46%, rgba(0,0,0,0) 74%)',
  },
  sinister: {
    keyHex: 0xfecaca,
    backHex: 0xdc2626,
    rimHex: 0xa855f7,
    haloCss: 'radial-gradient(circle, rgba(220, 38, 38, 0.32) 0%, rgba(126, 34, 206, 0.15) 46%, rgba(0,0,0,0) 74%)',
  },
  fog: {
    keyHex: 0xe2e8f0,
    backHex: 0x94a3b8,
    rimHex: 0x67e8f9,
    haloCss: 'radial-gradient(circle, rgba(148, 163, 184, 0.28) 0%, rgba(100, 116, 139, 0.12) 48%, rgba(0,0,0,0) 74%)',
  },
  snow: {
    keyHex: 0xf0f9ff,
    backHex: 0xbae6fd,
    rimHex: 0x93c5fd,
    haloCss: 'radial-gradient(circle, rgba(186, 230, 253, 0.34) 0%, rgba(147, 197, 253, 0.15) 46%, rgba(0,0,0,0) 74%)',
  },
  volcano: {
    keyHex: 0xffedd5,
    backHex: 0xea580c,
    rimHex: 0xef4444,
    haloCss: 'radial-gradient(circle, rgba(234, 88, 12, 0.42) 0%, rgba(185, 28, 28, 0.2) 46%, rgba(0,0,0,0) 74%)',
  },
  hurricane: {
    keyHex: 0xcffafe,
    backHex: 0x38bdf8,
    rimHex: 0x64748b,
    haloCss: 'radial-gradient(circle, rgba(56, 189, 248, 0.3) 0%, rgba(51, 65, 85, 0.16) 46%, rgba(0,0,0,0) 74%)',
  },
  'interior-wood': {
    keyHex: 0xffe4b5,
    backHex: 0xf59e0b,
    rimHex: 0xd97706,
    haloCss: 'radial-gradient(circle, rgba(245, 158, 11, 0.3) 0%, rgba(146, 64, 14, 0.14) 46%, rgba(0,0,0,0) 74%)',
  },
  'interior-mansion': {
    keyHex: 0xfef3c7,
    backHex: 0xfbbf24,
    rimHex: 0x94a3b8,
    haloCss: 'radial-gradient(circle, rgba(251, 191, 36, 0.26) 0%, rgba(120, 113, 108, 0.12) 46%, rgba(0,0,0,0) 74%)',
  },
  'interior-castle': {
    keyHex: 0xfde68a,
    backHex: 0xd97706,
    rimHex: 0x64748b,
    haloCss: 'radial-gradient(circle, rgba(217, 119, 6, 0.26) 0%, rgba(71, 85, 105, 0.14) 46%, rgba(0,0,0,0) 74%)',
  },
};

interface DoorTransitionOverlayProps {
  transition: DoorTransitionState | null;
}

function createProceduralWoodDoorTextures(): {
  colorMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = w;
  b.height = h;
  const bctx = b.getContext('2d')!;

  const planks = 7;
  const plankW = w / planks;

  for (let i = 0; i < planks; i += 1) {
    const x0 = i * plankW;
    const tone = (i % 3) * 8 - 8;
    const grad = ctx.createLinearGradient(x0, 0, x0 + plankW, 0);
    grad.addColorStop(0, `rgb(${94 + tone}, ${54 + tone}, ${24 + tone})`);
    grad.addColorStop(0.5, `rgb(${132 + tone}, ${78 + tone}, ${36 + tone})`);
    grad.addColorStop(1, `rgb(${88 + tone}, ${50 + tone}, ${22 + tone})`);
    ctx.fillStyle = grad;
    ctx.fillRect(x0, 0, plankW, h);

    bctx.fillStyle = '#a8a8a8';
    bctx.fillRect(x0, 0, plankW, h);

    // Veios verticais de carvalho
    for (let s = 0; s < 36; s += 1) {
      const gx = x0 + 3 + ((s * 17 + i * 11) % Math.max(1, Math.floor(plankW - 6)));
      ctx.fillStyle = s % 2 === 0 ? 'rgba(42, 20, 8, 0.22)' : 'rgba(195, 132, 70, 0.14)';
      ctx.fillRect(gx, 0, 1.5, h);
      bctx.fillStyle = s % 2 === 0 ? '#787878' : '#c8c8c8';
      bctx.fillRect(gx, 0, 1.5, h);
    }

    // Ranhura escura entre tábuas
    ctx.fillStyle = '#241106';
    ctx.fillRect(x0, 0, 3, h);
    bctx.fillStyle = '#141414';
    bctx.fillRect(x0, 0, 3.5, h);
  }

  const colorMap = new THREE.CanvasTexture(c);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { colorMap, bumpMap };
}

function buildArchedDoorShape(width: number, height: number): THREE.Shape {
  const hw = width / 2;
  const archR = hw;
  const straightH = Math.max(0.2, height - archR);
  const s = new THREE.Shape();
  s.moveTo(-hw, 0);
  s.lineTo(hw, 0);
  s.lineTo(hw, straightH);
  s.absarc(0, straightH, archR, 0, Math.PI, false);
  s.lineTo(-hw, 0);
  return s;
}

export const DoorTransitionOverlay: React.FC<DoorTransitionOverlayProps> = ({ transition }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<DoorTransitionState['phase']>('entering');
  phaseRef.current = transition?.phase || 'entering';

  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const isVisible = Boolean(transition);
  const envKey: SceneEnvironment = transition?.environment || 'sunny';
  const envTheme = ENV_LIGHT_THEMES[envKey] || ENV_LIGHT_THEMES.sunny;
  const envThemeRef = useRef(envTheme);
  envThemeRef.current = envTheme;

  useEffect(() => {
    if (!isVisible) return;
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 30);
    camera.position.set(0, 1.24, 3.25);
    camera.lookAt(0, 1.18, 0);

    // Iluminação dramática adaptada ao clima/ambiente do cenário destino para destacar a porta no fundo escuro
    const theme = envThemeRef.current;
    const ambient = new THREE.AmbientLight(0x2a1d14, 0.6);
    scene.add(ambient);

    const keyLight = new THREE.SpotLight(theme.keyHex, 10.5, 14, Math.PI / 4, 0.55, 1.4);
    keyLight.position.set(1.4, 3.2, 4.2);
    keyLight.target.position.set(0, 1.2, 0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(512, 512);
    keyLight.shadow.bias = -0.0006;
    scene.add(keyLight, keyLight.target);

    const rimLight = new THREE.DirectionalLight(theme.rimHex, 0.85);
    rimLight.position.set(-2.5, 2.2, 1.8);
    scene.add(rimLight);

    const backGlowLight = new THREE.PointLight(theme.backHex, 0.5, 8, 1.6);
    backGlowLight.position.set(-0.3, 1.25, -0.8);
    scene.add(backGlowLight);

    // Dimensões reais 3D da porta arqueada (sem nenhum bloco de concreto ao redor)
    const doorW = 1.62;
    const doorH = 2.42;
    const doorDepth = 0.16;

    const { colorMap, bumpMap } = createProceduralWoodDoorTextures();
    const woodMat = new THREE.MeshStandardMaterial({
      map: colorMap,
      bumpMap,
      bumpScale: 0.04,
      roughness: 0.78,
      metalness: 0.06,
    });
    const beamMat = new THREE.MeshStandardMaterial({
      map: colorMap,
      bumpMap,
      bumpScale: 0.045,
      color: new THREE.Color('#c99562'),
      roughness: 0.72,
      metalness: 0.06,
    });
    const ironMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1d2026'),
      roughness: 0.45,
      metalness: 0.88,
    });

    // Grupo pivô na dobradiça DIREITA (x = +doorW/2) para a porta girar abrindo para a escuridão (estilo Resident Evil)
    const doorPivot = new THREE.Group();
    doorPivot.position.set(doorW / 2, 0, 0);
    scene.add(doorPivot);

    const doorLocal = new THREE.Group();
    doorLocal.position.set(-doorW / 2, 0, 0);
    doorPivot.add(doorLocal);

    // 1. Folha 3D extrudada com volume real e chanfro
    const doorShape = buildArchedDoorShape(doorW, doorH);
    const doorGeo = new THREE.ExtrudeGeometry(doorShape, {
      depth: doorDepth,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.018,
      bevelSegments: 2,
      curveSegments: 28,
    });
    // Normaliza UVs da folha extrudada para as 7 tábuas ficarem perfeitas na frente/verso
    const posAttr = doorGeo.attributes.position;
    const uvAttr = doorGeo.attributes.uv;
    for (let i = 0; i < posAttr.count; i += 1) {
      const px = posAttr.getX(i);
      const py = posAttr.getY(i);
      uvAttr.setXY(i, (px + doorW / 2) / doorW, py / doorH);
    }
    uvAttr.needsUpdate = true;
    doorGeo.translate(0, 0, -doorDepth / 2);

    const doorMesh = new THREE.Mesh(doorGeo, woodMat);
    doorMesh.castShadow = true;
    doorMesh.receiveShadow = true;
    doorLocal.add(doorMesh);

    // 2. Duas travessas horizontais espessas de madeira em 3D (meio e base, iguais à porta do jogo)
    const beamGeo = new THREE.BoxGeometry(doorW * 0.94, 0.28, 0.11);
    const topBeam = new THREE.Mesh(beamGeo, beamMat);
    topBeam.position.set(0, 1.24, doorDepth / 2 + 0.045);
    topBeam.castShadow = true;
    topBeam.receiveShadow = true;
    doorLocal.add(topBeam);

    const botBeam = new THREE.Mesh(beamGeo, beamMat);
    botBeam.position.set(0, 0.34, doorDepth / 2 + 0.045);
    botBeam.castShadow = true;
    botBeam.receiveShadow = true;
    doorLocal.add(botBeam);

    // 3. Cravos / pregos de ferro em 3D nas tábuas
    const studGeo = new THREE.SphereGeometry(0.022, 8, 6);
    const studRows = [1.85, 1.56, 0.95, 0.62];
    for (const sy of studRows) {
      for (let col = -3; col <= 3; col += 1) {
        const sx = col * (doorW / 7.5);
        // Garante que o cravo fique dentro do arco superior
        const archCenterY = doorH - doorW / 2;
        if (sy > archCenterY) {
          const dy = sy - archCenterY;
          if (sx * sx + dy * dy > (doorW / 2 - 0.1) ** 2) continue;
        }
        const stud = new THREE.Mesh(studGeo, ironMat);
        stud.position.set(sx, sy, doorDepth / 2 + 0.018);
        doorLocal.add(stud);
      }
    }

    // 3b. Dobradiças de ferro forjado na lateral DIREITA (onde a porta gira)
    const hingeGeo = new THREE.BoxGeometry(0.34, 0.11, 0.04);
    const hingeTop = new THREE.Mesh(hingeGeo, ironMat);
    hingeTop.position.set(doorW / 2 - 0.18, 1.52, doorDepth / 2 + 0.025);
    hingeTop.castShadow = true;
    doorLocal.add(hingeTop);

    const hingeBot = new THREE.Mesh(hingeGeo, ironMat);
    hingeBot.position.set(doorW / 2 - 0.18, 0.56, doorDepth / 2 + 0.025);
    hingeBot.castShadow = true;
    doorLocal.add(hingeBot);

    // 4. Grande argola 3D de ferro forjado preto/oxidado à ESQUERDA (entre as duas travessas)
    const handleGroup = new THREE.Group();
    handleGroup.position.set(-doorW * 0.28, 0.84, doorDepth / 2 + 0.03);
    doorLocal.add(handleGroup);

    // Base / gancho superior preso na madeira
    const mountLoopGeo = new THREE.TorusGeometry(0.095, 0.036, 10, 18);
    const mountLoop = new THREE.Mesh(mountLoopGeo, ironMat);
    mountLoop.rotation.y = Math.PI / 2;
    mountLoop.position.set(0, 0.08, 0.045);
    mountLoop.castShadow = true;
    handleGroup.add(mountLoop);

    // Argola grande circular pesada em 3D
    const bigRingGeo = new THREE.TorusGeometry(0.19, 0.058, 12, 24);
    const bigRing = new THREE.Mesh(bigRingGeo, ironMat);
    bigRing.position.set(0, -0.07, 0.11);
    bigRing.rotation.x = 0.18;
    bigRing.castShadow = true;
    handleGroup.add(bigRing);

    let frameId = 0;
    let disposed = false;
    let openProgress = 0;
    let lastTime = performance.now();

    const animate = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const phase = phaseRef.current;
      const targetOpen = phase === 'opening' || phase === 'exiting' ? 1 : 0;
      openProgress = THREE.MathUtils.damp(openProgress, targetOpen, targetOpen > 0 ? 3.8 : 6, dt);

      // Porta gira abrindo para dentro/fora com peso real de madeira maciça
      doorPivot.rotation.y = -openProgress * (Math.PI * 0.48);

      // Argola balança levemente ao abrir
      bigRing.rotation.x = 0.18 + Math.sin(openProgress * Math.PI) * 0.35;

      // Brilho atmosférico do cenário destino realçando as bordas 3D da porta contra o fundo escuro
      backGlowLight.intensity = 0.5 + openProgress * 4.2;

      // Câmera avança dramaticamente atravessando o vão grande da porta (estilo Resident Evil)
      camera.position.z = THREE.MathUtils.lerp(3.25, 1.45, openProgress);
      camera.position.x = THREE.MathUtils.lerp(0, -0.22, openProgress);
      camera.lookAt(0, 1.18, 0);

      renderer.render(scene, camera);
      frameId = requestAnimationFrame(animate);
    };

    const handleResize = () => {
      const nw = container.clientWidth || window.innerWidth;
      const nh = container.clientHeight || window.innerHeight;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', handleResize);

    frameId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', handleResize);
      doorGeo.dispose();
      beamGeo.dispose();
      studGeo.dispose();
      hingeGeo.dispose();
      mountLoopGeo.dispose();
      bigRingGeo.dispose();
      colorMap.dispose();
      bumpMap.dispose();
      woodMat.dispose();
      beamMat.dispose();
      ironMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [isVisible]);

  if (!transition) return null;

  const isLoading = transition.phase === 'entering' || transition.phase === 'loading';
  const isOpening = transition.phase === 'opening' || transition.phase === 'exiting';
  const isExiting = transition.phase === 'exiting';
  const loadedCount = transition.loadedAssets ?? 0;
  const totalCount = transition.totalAssets ?? 0;
  const progressPct =
    totalCount > 0
      ? Math.min(100, Math.round((loadedCount / totalCount) * 100))
      : isOpening
      ? 100
      : 35;

  return (
    <div
      className={`fixed inset-0 z-[200] flex flex-col items-center justify-center transition-opacity duration-300 ${
        isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      aria-live="polite"
    >
      {/* Fundo preto estilo Resident Evil com recorte arqueado proporcional à porta 3D gigante:
          acompanha 100% o tamanho real da porta em qualquer tela */}
      {(() => {
        const cutoutH = Math.round(viewport.h * 0.96);
        const cutoutW = Math.round(cutoutH * (1.66 / 2.42));
        const archR = Math.round(cutoutW / 2);
        const cx = Math.round(viewport.w / 2);
        const cy = Math.round(viewport.h / 2);
        const x0 = cx - archR;
        const y0 = cy - Math.round(cutoutH / 2);
        return (
          <svg
            className="absolute inset-0 w-full h-full pointer-events-none"
            viewBox={`0 0 ${viewport.w} ${viewport.h}`}
            preserveAspectRatio="none"
          >
            <defs>
              <mask id="re-door-cutout-mask">
                <rect width={viewport.w} height={viewport.h} fill="white" />
                {isOpening && (
                  <g
                    style={{
                      transformOrigin: `${cx}px ${cy}px`,
                      transition: 'transform 950ms ease-in-out',
                      transform: isExiting ? 'scale(3.4)' : 'scale(1.16)',
                    }}
                  >
                    <rect
                      x={x0}
                      y={y0}
                      width={cutoutW}
                      height={cutoutH}
                      rx={archR}
                      ry={archR}
                      fill="black"
                    />
                    <rect
                      x={x0}
                      y={y0 + archR}
                      width={cutoutW}
                      height={cutoutH - archR}
                      fill="black"
                    />
                  </g>
                )}
              </mask>
            </defs>
            <rect
              width={viewport.w}
              height={viewport.h}
              fill="#000000"
              mask="url(#re-door-cutout-mask)"
            />
          </svg>
        );
      })()}

      {/* Halo atmosférico suave atrás da porta para contraste cinematográfico contra o preto */}
      <div
        className="absolute left-1/2 top-[48%] -translate-x-1/2 -translate-y-1/2 w-[560px] h-[640px] rounded-full pointer-events-none transition-opacity duration-700"
        style={{
          background: envTheme.haloCss,
          opacity: isOpening ? 0.55 : 0.42,
        }}
      />

      {/* Canvas Three.js 3D em tela cheia para a porta gigante abrir sem cortar nas bordas */}
      <div
        ref={mountRef}
        className="absolute inset-0 z-10 w-full h-full pointer-events-none"
      />

      {/* Status real de carregamento fixo na base sem atrapalhar a porta gigante */}
      <div className="fixed bottom-7 left-1/2 -translate-x-1/2 z-20 w-72 text-center space-y-1.5 px-4 py-2.5 rounded-2xl bg-black/75 border border-stone-800/80 backdrop-blur-sm">
        <p className="text-[11px] uppercase tracking-[0.26em] text-amber-400/85 font-semibold">
          {isLoading ? 'Carregando cenário' : 'Abrindo passagem'}
        </p>
        <h2 className="text-base sm:text-lg font-bold text-stone-100 tracking-wide truncate">
          {transition.targetName}
        </h2>

        <div className="w-full h-1.5 rounded-full bg-stone-900 border border-stone-800 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-amber-600 via-amber-400 to-yellow-200 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <p className="text-[11px] text-stone-400">
          {isLoading
            ? totalCount > 0
              ? `Preparando modelos 3D (${loadedCount}/${totalCount})...`
              : 'Limpando memória e preparando cenário...'
            : 'Cenário pronto!'}
        </p>
      </div>
    </div>
  );
};
