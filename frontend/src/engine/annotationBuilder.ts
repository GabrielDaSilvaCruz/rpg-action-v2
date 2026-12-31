import * as THREE from 'three';
import { MapAnnotation, TILE_SIZE } from '../types/vtt';

export interface BuiltAnnotationVisual {
  group: THREE.Group;
  crystalMesh?: THREE.Mesh;
  ringMesh?: THREE.Mesh;
  portalBeamMesh?: THREE.Mesh;
  portalWispsGroup?: THREE.Group;
}

let cachedPortalRuneTex: THREE.CanvasTexture | null = null;
let cachedPortalVeilTex: THREE.CanvasTexture | null = null;

function getPortalRuneTexture(): THREE.CanvasTexture {
  if (cachedPortalRuneTex) return cachedPortalRuneTex;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  // Suave brilho radial no centro
  const radial = ctx.createRadialGradient(c, c, size * 0.04, c, c, size * 0.48);
  radial.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
  radial.addColorStop(0.32, 'rgba(255, 255, 255, 0.28)');
  radial.addColorStop(0.7, 'rgba(255, 255, 255, 0.08)');
  radial.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.42, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.34, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.22, 0, Math.PI * 2);
  ctx.stroke();

  // Marcas rúnicas / diamantes ao redor do círculo mágico
  const ticks = 12;
  for (let i = 0; i < ticks; i++) {
    const a = (i * Math.PI * 2) / ticks;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(255, 255, 255, 0.95)' : 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = i % 3 === 0 ? 4 : 2.5;
    ctx.beginPath();
    ctx.moveTo(c + cos * size * 0.34, c + sin * size * 0.34);
    ctx.lineTo(c + cos * size * 0.42, c + sin * size * 0.42);
    ctx.stroke();

    if (i % 3 === 0) {
      const dx = c + cos * size * 0.28;
      const dy = c + sin * size * 0.28;
      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate(a + Math.PI / 4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.fillRect(-6, -6, 12, 12);
      ctx.restore();
    }
  }

  // Estrela suave de 4 pontas no centro
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? size * 0.22 : size * 0.1;
    const px = c + Math.cos(a) * rad;
    const py = c + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedPortalRuneTex = tex;
  return tex;
}

function getPortalVeilTexture(): THREE.CanvasTexture {
  if (cachedPortalVeilTex) return cachedPortalVeilTex;
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Cortina vertical de luz suave que nasce da base e desaparece no alto
  const grad = ctx.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.25, 'rgba(255, 255, 255, 0.34)');
  grad.addColorStop(0.65, 'rgba(255, 255, 255, 0.08)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Feixes verticais sutis de energia subindo
  for (let i = 0; i < 16; i++) {
    const x = (i / 16) * w + 6;
    const sw = 4 + (i % 3) * 3;
    const streak = ctx.createLinearGradient(0, h, 0, h * (0.1 + (i % 4) * 0.12));
    streak.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
    streak.addColorStop(0.6, 'rgba(255, 255, 255, 0.14)');
    streak.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = streak;
    ctx.fillRect(x, 0, sw, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedPortalVeilTex = tex;
  return tex;
}

function createTextBillboard(
  label: string,
  colorHex: string,
  gmOnly: boolean,
  maxAnisotropy: number,
  compact = false
): THREE.Sprite | null {
  const cleanText = label.trim();
  if (!cleanText) return null;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const displayText = gmOnly ? `OCULTO · ${cleanText}` : cleanText;
  ctx.font = compact
    ? 'bold 29px Georgia, serif'
    : '600 32px "Plus Jakarta Sans", sans-serif';
  const measured = ctx.measureText(displayText);
  const boxW = Math.min(488, Math.max(170, measured.width + (compact ? 48 : 56)));
  const boxH = compact ? 62 : 74;
  const x = (512 - boxW) / 2;
  const y = (128 - boxH) / 2;

  // The portal plaque uses the colour of its rune on two brass fittings.
  ctx.fillStyle = compact ? 'rgba(34, 24, 27, 0.91)' : 'rgba(13, 17, 24, 0.94)';
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, compact ? 7 : 14);
  ctx.fill();

  // Subtle colored border
  ctx.strokeStyle = compact ? '#c79854' : colorHex || '#f59e0b';
  ctx.lineWidth = compact ? 2.5 : 3;
  ctx.stroke();
  if (compact) {
    ctx.fillStyle = colorHex || '#f59e0b';
    for (const px of [x, x + boxW]) {
      ctx.save();
      ctx.translate(px, 64);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-7, -7, 14, 14);
      ctx.strokeRect(-7, -7, 14, 14);
      ctx.restore();
    }
  }

  // Label text
  ctx.fillStyle = gmOnly ? '#fcd34d' : '#f5f5f4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(displayText, 256, 65, boxW - 28);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(compact ? 1.85 : 2.4, compact ? 0.45 : 0.6, 1);
  if (compact) sprite.raycast = () => {};
  return sprite;
}

export function createAnnotationVisual(
  ann: MapAnnotation,
  maxAnisotropy: number,
  isSelected: boolean
): BuiltAnnotationVisual {
  const group = new THREE.Group();
  const color = new THREE.Color(ann.color || '#f59e0b');
  const r = Math.max(0.5, ann.radius || 1) * TILE_SIZE;

  const areaMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isSelected ? 0.28 : 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const edgeMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isSelected ? 0.95 : 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  let crystalMesh: THREE.Mesh | undefined;
  let ringMesh: THREE.Mesh | undefined;
  let portalBeamMesh: THREE.Mesh | undefined;
  let portalWispsGroup: THREE.Group | undefined;
  let labelY = 1.05;

  if (ann.kind === 'marker') {
    // Ground ring
    const ringGeo = new THREE.RingGeometry(0.24, 0.34, 24);
    ringGeo.rotateX(-Math.PI / 2);
    ringMesh = new THREE.Mesh(ringGeo, edgeMat);
    ringMesh.position.y = 0.03;
    group.add(ringMesh);

    // Vertical thin beacon rod
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.62, 8),
      new THREE.MeshStandardMaterial({
        color: 0x333842,
        metalness: 0.8,
        roughness: 0.3,
      })
    );
    rod.position.y = 0.31;
    group.add(rod);

    // Floating glowing crystal pin
    crystalMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: isSelected ? 1.5 : 0.95,
        roughness: 0.18,
        metalness: 0.3,
      })
    );
    crystalMesh.position.y = 0.82;
    group.add(crystalMesh);
    labelY = 1.32;
  } else if (ann.kind === 'circle') {
    const discGeo = new THREE.CircleGeometry(r, 40);
    discGeo.rotateX(-Math.PI / 2);
    const disc = new THREE.Mesh(discGeo, areaMat);
    disc.position.y = 0.03;

    const ringGeo = new THREE.RingGeometry(Math.max(0.1, r - 0.07), r, 40);
    ringGeo.rotateX(-Math.PI / 2);
    ringMesh = new THREE.Mesh(ringGeo, edgeMat);
    ringMesh.position.y = 0.035;

    group.add(disc, ringMesh);
    labelY = 0.72;
  } else if (ann.kind === 'square') {
    const size = r;
    const planeGeo = new THREE.PlaneGeometry(size, size);
    planeGeo.rotateX(-Math.PI / 2);
    const plane = new THREE.Mesh(planeGeo, areaMat);
    plane.position.y = 0.03;
    group.add(plane);

    const thickness = 0.07;
    const half = size / 2;
    const barNS = new THREE.PlaneGeometry(size, thickness);
    barNS.rotateX(-Math.PI / 2);
    const barEW = new THREE.PlaneGeometry(thickness, size);
    barEW.rotateX(-Math.PI / 2);

    const n = new THREE.Mesh(barNS, edgeMat);
    n.position.set(0, 0.035, -half + thickness / 2);
    const s = new THREE.Mesh(barNS, edgeMat);
    s.position.set(0, 0.035, half - thickness / 2);
    const w = new THREE.Mesh(barEW, edgeMat);
    w.position.set(-half + thickness / 2, 0.035, 0);
    const e = new THREE.Mesh(barEW, edgeMat);
    e.position.set(half - thickness / 2, 0.035, 0);

    group.add(n, s, w, e);
    labelY = 0.72;
  } else if (ann.kind === 'cone') {
    const sectorAngle = Math.PI / 3; // 60-degree D&D cone
    const coneGeo = new THREE.CircleGeometry(r, 24, -sectorAngle / 2 + Math.PI / 2, sectorAngle);
    coneGeo.rotateX(-Math.PI / 2);
    const coneMesh = new THREE.Mesh(coneGeo, areaMat);
    coneMesh.position.y = 0.03;

    const arcGeo = new THREE.RingGeometry(
      Math.max(0.1, r - 0.07),
      r,
      24,
      1,
      -sectorAngle / 2 + Math.PI / 2,
      sectorAngle
    );
    arcGeo.rotateX(-Math.PI / 2);
    const arcMesh = new THREE.Mesh(arcGeo, edgeMat);
    arcMesh.position.y = 0.035;

    // Side edges of the cone
    const sideGeo = new THREE.PlaneGeometry(0.06, r);
    sideGeo.rotateX(-Math.PI / 2);
    const sideL = new THREE.Mesh(sideGeo, edgeMat);
    sideL.rotation.y = -sectorAngle / 2;
    sideL.position.set(Math.sin(-sectorAngle / 2) * (r / 2), 0.035, Math.cos(-sectorAngle / 2) * (r / 2));
    const sideR = new THREE.Mesh(sideGeo, edgeMat);
    sideR.rotation.y = sectorAngle / 2;
    sideR.position.set(Math.sin(sectorAngle / 2) * (r / 2), 0.035, Math.cos(sectorAngle / 2) * (r / 2));

    group.add(coneMesh, arcMesh, sideL, sideR);
    labelY = 0.72;
  } else if (ann.kind === 'line') {
    const beamLen = r;
    const beamWidth = 0.56;
    const beamGeo = new THREE.PlaneGeometry(beamWidth, beamLen);
    beamGeo.rotateX(-Math.PI / 2);
    const beam = new THREE.Mesh(beamGeo, areaMat);
    beam.position.set(0, 0.03, beamLen / 2);

    const borderGeo = new THREE.PlaneGeometry(0.07, beamLen);
    borderGeo.rotateX(-Math.PI / 2);
    const leftB = new THREE.Mesh(borderGeo, edgeMat);
    leftB.position.set(-beamWidth / 2, 0.035, beamLen / 2);
    const rightB = new THREE.Mesh(borderGeo, edgeMat);
    rightB.position.set(beamWidth / 2, 0.035, beamLen / 2);

    group.add(beam, leftB, rightB);
    labelY = 0.72;
  } else if (ann.kind === 'portal') {
    // Portal elegante estilo RPG moderno: círculo rúnico brilhante no chão +
    // cortina translúcida de luz ascendente + pequenos orbes orbitando.
    const portalRadius = Math.max(0.55, Math.min(2.2, (ann.radius || 1.1) * 0.68)) * TILE_SIZE;
    const portalColor = new THREE.Color(ann.color || '#38bdf8');
    const brightColor = portalColor.clone().lerp(new THREE.Color('#ffffff'), 0.35);

    // 1. Círculo rúnico giratório no chão (suave, sem bordas serrilhadas)
    const runeGeo = new THREE.PlaneGeometry(portalRadius * 2.15, portalRadius * 2.15);
    runeGeo.rotateX(-Math.PI / 2);
    const runeMat = new THREE.MeshBasicMaterial({
      color: brightColor,
      map: getPortalRuneTexture(),
      transparent: true,
      opacity: isSelected ? 0.96 : 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    ringMesh = new THREE.Mesh(runeGeo, runeMat);
    ringMesh.position.y = 0.036;
    group.add(ringMesh);

    // 2. Cortina translúcida de luz vertical (sem arco sólido feio bloqueando portas)
    const beamH = .86;
    const beamGeo = new THREE.CylinderGeometry(
      portalRadius * 0.56,
      portalRadius * 0.72,
      beamH,
      28,
      1,
      true
    );
    const beamMat = new THREE.MeshBasicMaterial({
      color: portalColor,
      map: getPortalVeilTexture(),
      transparent: true,
      opacity: isSelected ? 0.78 : 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    portalBeamMesh = new THREE.Mesh(beamGeo, beamMat);
    portalBeamMesh.position.y = beamH / 2 + 0.03;
    portalBeamMesh.raycast = () => {};
    group.add(portalBeamMesh);

    // 3. Orbes luminosos delicados orbitando no feixe de luz
    portalWispsGroup = new THREE.Group();
    const wispGeo = new THREE.SphereGeometry(.029, 8, 8);
    const wispMat = new THREE.MeshBasicMaterial({
      color: brightColor,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const haloGeo = new THREE.SphereGeometry(.062, 8, 8);
    const haloMat = new THREE.MeshBasicMaterial({
      color: portalColor,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3;
      const rad = portalRadius * 0.64;
      const wisp = new THREE.Mesh(wispGeo, wispMat);
      wisp.position.set(Math.cos(ang) * rad, 0.25 + i * 0.22, Math.sin(ang) * rad);
      wisp.raycast = () => {};
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.position.copy(wisp.position);
      halo.raycast = () => {};
      portalWispsGroup.add(halo, wisp);
    }
    group.add(portalWispsGroup);

    labelY = 2.09;
  }

  const portalLabel =
    ann.kind === 'portal'
      ? (ann.label || ann.targetMapName || 'Passagem').trim()
      : ann.label;
  const billboard = createTextBillboard(
    portalLabel,
    ann.color,
    ann.gmOnly,
    maxAnisotropy,
    ann.kind === 'portal'
  );
  if (billboard) {
    billboard.position.y = labelY;
    group.add(billboard);
  }

  group.rotation.y = ann.rotationY || 0;
  return { group, crystalMesh, ringMesh, portalBeamMesh, portalWispsGroup };
}
