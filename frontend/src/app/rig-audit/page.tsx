'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { CURATED_3D_CATALOG, CuratedAssetItem } from '../../utils/assetCatalog';
import {
  clearUnusedModelCache,
  loadAndParseAsset,
  normalizeAndDimensionModel,
} from '../../engine/modelNormalizer';
import {
  analyzeModelForRig,
  detectHumanoidForwardYaw,
  ModelBodyFrame,
  rigPointToLocal,
} from '../../engine/autoRig';
import { RigConfig, RigPoint } from '../../types/vtt';

interface AuditMetric {
  id: string;
  name: string;
  category: string;
  url: string;
  footprint: number;
  scaleMultiplier: number;
  modelRotY: number;
  autoYawDeg: number;
  hasNativeAnim: boolean;
  rawWidth: number;
  rawHeight: number;
  rawDepth: number;
  finalHeight: number;
  rigConfig: RigConfig | null;
}

const BONE_EDGES: Array<[keyof RigConfig, keyof RigConfig, string]> = [
  ['chin', 'chest', '#facc15'],
  ['chest', 'groin', '#f59e0b'],
  ['chest', 'shoulderL', '#38bdf8'],
  ['shoulderL', 'elbowL', '#38bdf8'],
  ['elbowL', 'wristL', '#38bdf8'],
  ['wristL', 'handL', '#38bdf8'],
  ['handL', 'fingerL', '#38bdf8'],
  ['chest', 'shoulderR', '#a855f7'],
  ['shoulderR', 'elbowR', '#a855f7'],
  ['elbowR', 'wristR', '#a855f7'],
  ['wristR', 'handR', '#a855f7'],
  ['handR', 'fingerR', '#a855f7'],
  ['groin', 'kneeL', '#22c55e'],
  ['kneeL', 'ankleL', '#22c55e'],
  ['ankleL', 'toeL', '#22c55e'],
  ['groin', 'kneeR', '#ef4444'],
  ['kneeR', 'ankleR', '#ef4444'],
  ['ankleR', 'toeR', '#ef4444'],
];

const NON_HUMANOID_IDS = new Set([
  'dragon01',
  'skeleton-dragon',
  'elemental-spider',
  'gorethrax-cerberus',
  'mimic-chest-monster',
  'scourger-beast',
]);

export default function RigAuditPage() {
  const [status, setStatus] = useState('Aguardando início...');
  const [doneCount, setDoneCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const run = async () => {
      const items = CURATED_3D_CATALOG.filter(
        (c) => c.category === 'character' || c.category === 'monster'
      );
      setTotalCount(items.length);

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
        alpha: false,
      });
      const quad = 340;
      renderer.setPixelRatio(1);
      renderer.setSize(quad, quad, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#131926');
      scene.add(new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.35));
      const key = new THREE.DirectionalLight(0xffffff, 1.5);
      key.position.set(3, 5, 4);
      scene.add(key);
      const fill = new THREE.DirectionalLight(0xcbd5e1, 0.85);
      fill.position.set(-4, 3, -3);
      scene.add(fill);

      const batchSize = 8;
      const metrics: AuditMetric[] = [];
      const rowH = quad + 34;
      const sheetW = quad * 4;

      for (let b = 0; b < items.length; b += batchSize) {
        const slice = items.slice(b, b + batchSize);
        const batchIndex = Math.floor(b / batchSize);
        const sheet = document.createElement('canvas');
        sheet.width = sheetW;
        sheet.height = slice.length * rowH;
        const ctx = sheet.getContext('2d')!;
        ctx.fillStyle = '#0b101b';
        ctx.fillRect(0, 0, sheet.width, sheet.height);

        for (let r = 0; r < slice.length; r += 1) {
          const item: CuratedAssetItem = slice[r];
          setStatus(`[Lote ${batchIndex}] Renderizando ${item.id} (${b + r + 1}/${items.length})...`);

          const rowY = r * rowH;
          try {
            const rawObj = await loadAndParseAsset(item.format, `cat:${item.id}`, item.url);
            const hasNativeAnim = Boolean(
              Array.isArray(rawObj.userData?.animations) &&
                rawObj.userData.animations.length > 0
            );

            // Detect autoYaw before normalize
            const probeClone = rawObj.clone(true);
            let autoYawDeg = 0;
            try {
              const rotXRad =
                (((item.modelRotX || 0) * Math.PI) / 180) + (item.fixZUp ? -Math.PI / 2 : 0);
              const rotZRad = ((item.modelRotZ || 0) * Math.PI) / 180;
              autoYawDeg = Math.round(
                (detectHumanoidForwardYaw(probeClone, rotXRad, rotZRad) * 180) / Math.PI
              );
            } catch {
              autoYawDeg = 0;
            }

            const { normalizedRoot, info } = normalizeAndDimensionModel(rawObj, {
              footprint: item.footprint,
              scaleMultiplier: item.scaleMultiplier,
              fixZUp: item.fixZUp,
              modelRotX: item.modelRotX || 0,
              modelRotY: item.modelRotY || 0,
              modelRotZ: item.modelRotZ || 0,
              showBase: false,
              finish: 'original',
              color: item.color,
              isPropOnly: false,
              enableWalkAnimation: false,
              autoRig: false,
              rigConfig: null,
            });

            // Compute rig frame & analyzed rig if humanoid
            const inner = normalizedRoot.children[0] || normalizedRoot;
            let frame: ModelBodyFrame | null = null;
            let analyzedRig: RigConfig | null = item.rigConfig ?? null;
            if (!NON_HUMANOID_IDS.has(item.id) && item.autoRig !== false) {
              const invRot = new THREE.Quaternion()
                .setFromEuler(inner.rotation)
                .invert();
              const up = new THREE.Vector3(0, 1, 0).applyQuaternion(invRot);
              const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(invRot);
              const analyzed = analyzeModelForRig(inner, up, fwd);
              if (analyzed) {
                frame = analyzed.frame;
                if (!analyzedRig) analyzedRig = analyzed.config;
              }
            }

            metrics.push({
              id: item.id,
              name: item.name,
              category: item.category,
              url: item.url,
              footprint: item.footprint,
              scaleMultiplier: item.scaleMultiplier,
              modelRotY: item.modelRotY || 0,
              autoYawDeg,
              hasNativeAnim,
              rawWidth: info.rawWidth,
              rawHeight: info.rawHeight,
              rawDepth: info.rawDepth,
              finalHeight: info.finalHeight,
              rigConfig: analyzedRig,
            });

            scene.add(normalizedRoot);
            normalizedRoot.updateMatrixWorld(true);

            const box = new THREE.Box3().setFromObject(normalizedRoot);
            const size = new THREE.Vector3();
            const center = new THREE.Vector3();
            box.getSize(size);
            box.getCenter(center);
            const maxDim = Math.max(size.x, size.y, size.z, 0.2);
            const halfSpan = maxDim * 0.58;

            const ortho = new THREE.OrthographicCamera(
              -halfSpan,
              halfSpan,
              halfSpan,
              -halfSpan,
              0.05,
              40
            );
            ortho.up.set(0, 1, 0);

            const views = [
              { label: 'FRENTE (+Z)', pos: new THREE.Vector3(center.x, center.y, center.z + maxDim * 3) },
              { label: 'LADO DIR (-X)', pos: new THREE.Vector3(center.x - maxDim * 3, center.y, center.z) },
              { label: 'COSTAS (-Z)', pos: new THREE.Vector3(center.x, center.y, center.z - maxDim * 3) },
              { label: 'LADO ESQ (+X)', pos: new THREE.Vector3(center.x + maxDim * 3, center.y, center.z) },
            ];

            // Header bar for this model
            ctx.fillStyle = '#1e293b';
            ctx.fillRect(0, rowY, sheetW, 34);
            ctx.fillStyle = '#f8fafc';
            ctx.font = 'bold 16px monospace';
            const tag = hasNativeAnim
              ? ' [NATIVE-ANIM]'
              : NON_HUMANOID_IDS.has(item.id)
                ? ' [NON-HUMANOID]'
                : '';
            ctx.fillText(
              `${b + r + 1}. ${item.id} (${item.category}) | fp:${item.footprint}x${item.footprint} scale:${item.scaleMultiplier} | finalH:${info.finalHeight.toFixed(2)} | rotY:${item.modelRotY || 0}° autoYaw:${autoYawDeg}°${tag}`,
              12,
              rowY + 22
            );

            for (let v = 0; v < views.length; v += 1) {
              const view = views[v];
              ortho.position.copy(view.pos);
              ortho.lookAt(center);
              ortho.updateMatrixWorld(true);
              ortho.updateProjectionMatrix();
              renderer.render(scene, ortho);

              const ox = v * quad;
              const oy = rowY + 34;
              ctx.drawImage(renderer.domElement, ox, oy, quad, quad);

              // Subtle 0.25 Y grid lines
              ctx.strokeStyle = 'rgba(148,163,184,0.22)';
              ctx.lineWidth = 1;
              for (let gy = 0; gy <= 4; gy += 1) {
                const wy = box.min.y + (gy / 4) * size.y;
                const p = new THREE.Vector3(center.x, wy, center.z).project(ortho);
                const py = oy + (1 - (p.y * 0.5 + 0.5)) * quad;
                ctx.beginPath();
                ctx.moveTo(ox, py);
                ctx.lineTo(ox + quad, py);
                ctx.stroke();
              }

              // Draw skeleton & joints if humanoid
              if (frame && analyzedRig) {
                const proj = (rp: RigPoint) => {
                  const local = rigPointToLocal(frame!, rp);
                  const world = local.clone().applyMatrix4(inner.matrixWorld);
                  world.project(ortho);
                  return {
                    x: ox + (world.x * 0.5 + 0.5) * quad,
                    y: oy + (1 - (world.y * 0.5 + 0.5)) * quad,
                  };
                };

                ctx.lineWidth = 2.2;
                for (const [k1, k2, col] of BONE_EDGES) {
                  const p1 = analyzedRig[k1] as RigPoint | undefined;
                  const p2 = analyzedRig[k2] as RigPoint | undefined;
                  if (!p1 || !p2) continue;
                  const a = proj(p1);
                  const bPt = proj(p2);
                  ctx.strokeStyle = col;
                  ctx.beginPath();
                  ctx.moveTo(a.x, a.y);
                  ctx.lineTo(bPt.x, bPt.y);
                  ctx.stroke();
                }

                // Draw weapon/cape if enabled
                const accs: Array<[keyof RigConfig, string]> = [
                  ['weaponR', '#fb923c'],
                  ['weaponL', '#34d399'],
                  ['cape', '#f472b6'],
                ];
                for (const [ak, col] of accs) {
                  const acc = analyzedRig[ak] as
                    | { enabled?: boolean; base?: RigPoint; tip?: RigPoint }
                    | undefined;
                  if (acc?.enabled && acc.base && acc.tip) {
                    const a = proj(acc.base);
                    const bPt = proj(acc.tip);
                    ctx.strokeStyle = col;
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.moveTo(a.x, a.y);
                    ctx.lineTo(bPt.x, bPt.y);
                    ctx.stroke();
                  }
                }

                // Draw joint dots
                const keys = [
                  'chin',
                  'chest',
                  'groin',
                  'shoulderL',
                  'elbowL',
                  'wristL',
                  'handL',
                  'shoulderR',
                  'elbowR',
                  'wristR',
                  'handR',
                  'kneeL',
                  'ankleL',
                  'toeL',
                  'kneeR',
                  'ankleR',
                  'toeR',
                ] as const;
                for (const k of keys) {
                  const rp = analyzedRig[k];
                  if (!rp) continue;
                  const pt = proj(rp);
                  ctx.fillStyle = k.endsWith('L')
                    ? '#38bdf8'
                    : k.endsWith('R')
                      ? '#c084fc'
                      : '#facc15';
                  ctx.beginPath();
                  ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.strokeStyle = '#000';
                  ctx.lineWidth = 1;
                  ctx.stroke();
                }
              }

              // View label
              ctx.fillStyle = 'rgba(15,23,42,0.78)';
              ctx.fillRect(ox + 6, oy + 6, 128, 22);
              ctx.fillStyle = '#e2e8f0';
              ctx.font = 'bold 12px monospace';
              ctx.fillText(view.label, ox + 12, oy + 21);

              // Border
              ctx.strokeStyle = '#334155';
              ctx.lineWidth = 1;
              ctx.strokeRect(ox, oy, quad, quad);
            }

            scene.remove(normalizedRoot);
          } catch (err) {
            ctx.fillStyle = '#7f1d1d';
            ctx.fillRect(0, rowY, sheetW, rowH);
            ctx.fillStyle = '#fecaca';
            ctx.font = 'bold 16px monospace';
            ctx.fillText(
              `ERRO ${item.id}: ${err instanceof Error ? err.message : String(err)}`,
              16,
              rowY + 40
            );
          }

          setDoneCount(b + r + 1);
          clearUnusedModelCache({});
        }

        // Save batch PNG
        await fetch('/api/rig-audit-save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: `batch_${batchIndex}.png`,
            dataUrl: sheet.toDataURL('image/png'),
          }),
        });
      }

      await fetch('/api/rig-audit-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: 'metrics.json',
          json: metrics,
        }),
      });

      renderer.dispose();
      setStatus(`CONCLUIDO: ${metrics.length} modelos renderizados e salvos em .audit-shots/`);
    };

    void run();
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6 font-mono">
      <h1 className="text-xl font-bold mb-2">Rig Audit Batch Renderer</h1>
      <p className="text-emerald-400 mb-2" data-testid="audit-status">
        {status}
      </p>
      <p className="text-slate-400">
        Progresso: {doneCount} / {totalCount}
      </p>
    </div>
  );
}
