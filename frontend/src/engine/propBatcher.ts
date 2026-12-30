import * as THREE from 'three';

export interface LocalBounds {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface BatchablePropInput {
  id: string;
  group: THREE.Group;
  visual: THREE.Object3D;
}

export interface PropBatchStats {
  batchCount: number;
  batchedMeshCount: number;
  batchedPropCount: number;
  savedDrawCalls: number;
}

const DEFAULT_CHUNK_SIZE = 12;
const NOOP_RAYCAST = () => {};

/**
 * Calcula a caixa delimitadora AABB em coordenadas do mundo a partir dos limites
 * locais pré-calculados durante a normalização + posição e rotação Y do objeto.
 * Evita varrer vértices com `Box3.setFromObject()` durante corrida/movimento.
 */
export function computeWorldBoxFromLocalBounds(
  local: LocalBounds,
  x: number,
  y: number,
  z: number,
  rotY: number,
  out: THREE.Box3
): THREE.Box3 {
  const cx = (local.minX + local.maxX) * 0.5;
  const cz = (local.minZ + local.maxZ) * 0.5;
  const hx = (local.maxX - local.minX) * 0.5;
  const hz = (local.maxZ - local.minZ) * 0.5;

  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const absCos = Math.abs(cos);
  const absSin = Math.abs(sin);

  // Rotação Y padrão do Three.js (mão direita): x' = x*cos + z*sin, z' = -x*sin + z*cos
  const worldCenterX = x + cx * cos + cz * sin;
  const worldCenterZ = z - cx * sin + cz * cos;
  const extX = absCos * hx + absSin * hz;
  const extZ = absSin * hx + absCos * hz;

  out.min.set(worldCenterX - extX, y + local.minY, worldCenterZ - extZ);
  out.max.set(worldCenterX + extX, y + local.maxY, worldCenterZ + extZ);
  return out;
}

/**
 * Congela/descongela `matrixAutoUpdate` na subárvore inteira de um prop estático.
 * Quando congelado após atualizar a matriz uma vez, o Three.js pula centenas/milhares
 * de nós estáticos no `scene.updateMatrixWorld()` a cada quadro.
 */
export function setStaticSubtreeFrozen(root: THREE.Object3D, frozen: boolean): void {
  if (frozen) {
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      obj.matrixAutoUpdate = false;
    });
  } else {
    root.traverse((obj) => {
      obj.matrixAutoUpdate = true;
    });
  }
}

interface BucketItem {
  propId: string;
  mesh: THREE.Mesh;
  worldMatrix: THREE.Matrix4;
}

interface MeshBucket {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  items: BucketItem[];
}

/**
 * Agrupa automaticamente malhas repetidas de props estáticos em `THREE.InstancedMesh`
 * divididos em blocos espaciais (12x12 casas) para frustum culling eficiente na GPU.
 *
 * Mantém as malhas originais no grafo com `visible = false` (o Raycaster do Three.js
 * continua acertando cliques e medições de assento normalmente) e restaura tudo de
 * forma transparente ao editar, selecionar, aplicar fade ou remover qualquer objeto.
 */
export class StaticPropBatcher {
  readonly root: THREE.Group;
  private readonly chunkSize: number;
  private batches: THREE.InstancedMesh[] = [];
  private hiddenMeshes: THREE.Mesh[] = [];
  private batchedPropIds = new Set<string>();
  private stats: PropBatchStats = {
    batchCount: 0,
    batchedMeshCount: 0,
    batchedPropCount: 0,
    savedDrawCalls: 0,
  };

  constructor(chunkSize = DEFAULT_CHUNK_SIZE) {
    this.chunkSize = chunkSize;
    this.root = new THREE.Group();
    this.root.name = '__static_prop_batches__';
    this.root.matrixAutoUpdate = false;
    this.root.updateMatrix();
    this.root.updateMatrixWorld(true);
  }

  isPropBatched(id: string): boolean {
    return this.batchedPropIds.has(id);
  }

  getStats(): PropBatchStats {
    return this.stats;
  }

  /**
   * Restaura a visibilidade das malhas originais e descarta os InstancedMeshes
   * (sem tocar nas geometrias ou materiais compartilhados).
   */
  clear(): void {
    for (let i = 0; i < this.hiddenMeshes.length; i += 1) {
      const mesh = this.hiddenMeshes[i];
      if (mesh.userData.__batchedHidden) {
        mesh.visible = true;
        delete mesh.userData.__batchedHidden;
      }
    }
    this.hiddenMeshes.length = 0;
    this.batchedPropIds.clear();

    for (let i = 0; i < this.batches.length; i += 1) {
      const batch = this.batches[i];
      this.root.remove(batch);
      batch.dispose();
    }
    this.batches.length = 0;
    this.stats = {
      batchCount: 0,
      batchedMeshCount: 0,
      batchedPropCount: 0,
      savedDrawCalls: 0,
    };
  }

  /**
   * Reconstrói os lotes instanciados a partir da lista atual de props estáticos elegíveis.
   */
  rebuild(candidates: Iterable<BatchablePropInput>): PropBatchStats {
    this.clear();

    const buckets = new Map<string, MeshBucket>();
    const chunkSize = this.chunkSize;

    for (const candidate of candidates) {
      const { id, group, visual } = candidate;
      // Garante matrizes do mundo atualizadas antes de capturar matrixWorld das malhas filhas
      group.updateMatrixWorld(true);

      const chunkX = Math.floor(group.position.x / chunkSize);
      const chunkZ = Math.floor(group.position.z / chunkSize);

      visual.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
        if ((mesh as THREE.InstancedMesh).isInstancedMesh) return;
        if (!mesh.visible && !mesh.userData.__batchedHidden) return;
        if (!mesh.geometry || !mesh.material || Array.isArray(mesh.material)) return;
        if (mesh.userData?.isShadow || mesh.userData?.isSelectionRing || mesh.userData?.isHitbox) {
          return;
        }
        // Materiais transparentes ordenados por profundidade podem exigir ordenação por objeto
        if (mesh.material.transparent && mesh.material.depthWrite === false) return;

        const key = `${mesh.geometry.uuid}|${mesh.material.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}|${chunkX},${chunkZ}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = {
            geometry: mesh.geometry,
            material: mesh.material,
            castShadow: mesh.castShadow,
            receiveShadow: mesh.receiveShadow,
            items: [],
          };
          buckets.set(key, bucket);
        }
        bucket.items.push({
          propId: id,
          mesh,
          worldMatrix: mesh.matrixWorld.clone(),
        });
      });
    }

    let batchedMeshCount = 0;

    buckets.forEach((bucket) => {
      const count = bucket.items.length;
      if (count < 2) return;

      const inst = new THREE.InstancedMesh(bucket.geometry, bucket.material, count);
      inst.castShadow = bucket.castShadow;
      inst.receiveShadow = bucket.receiveShadow;
      inst.frustumCulled = true;
      inst.matrixAutoUpdate = false;
      inst.raycast = NOOP_RAYCAST;

      for (let i = 0; i < count; i += 1) {
        const item = bucket.items[i];
        inst.setMatrixAt(i, item.worldMatrix);
        item.mesh.visible = false;
        item.mesh.userData.__batchedHidden = true;
        this.hiddenMeshes.push(item.mesh);
        this.batchedPropIds.add(item.propId);
      }

      inst.instanceMatrix.needsUpdate = true;
      inst.updateMatrix();
      inst.updateMatrixWorld(true);
      inst.computeBoundingSphere();

      this.root.add(inst);
      this.batches.push(inst);
      batchedMeshCount += count;
    });

    const batchCount = this.batches.length;
    this.stats = {
      batchCount,
      batchedMeshCount,
      batchedPropCount: this.batchedPropIds.size,
      savedDrawCalls: Math.max(0, batchedMeshCount - batchCount),
    };
    return this.stats;
  }

  dispose(): void {
    this.clear();
  }
}
