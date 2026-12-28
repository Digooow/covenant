import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { setWorldRenderBand } from '../services/world-render-order.model';
import { createBatchMesh } from '../services/world-scenery-batch-mesh';
import { SHADOW_ONLY_LAYER_MASK } from '../services/world-scenery-shadow.util';
import { GPU_CULL } from './gpu-visibility.wgsl';
import type { GpuSlot } from './gpu-scene-catalog';

const MATRIX = { ROWS: 4, ROW_BYTES: 16, BYTES: 64 } as const;
const ARG_BYTES = GPU_CULL.ARG_INTS * 4;

export interface GpuDrawHost {
  readonly scene: Scene;
  readonly cast: (mesh: AbstractMesh) => void;
  readonly removeShadow?: (mesh: AbstractMesh) => void;
}

/** Um atributo por cópia dentro do registro que as contas escreveram. */
export interface InstanceAttribute {
  readonly kind: string;
  readonly offset: number;
  readonly size: number;
  readonly type?: number;
}

/** Como a malha lê as cópias: o tamanho do registro e o que há nele. */
export interface InstanceLayout {
  readonly bytes: number;
  readonly attributes: readonly InstanceAttribute[];
}

/** Uma malha com os números de desenho escritos pela placa. */
export interface IndirectSlot {
  /** Quantas partes (materiais) a malha tem: cada uma é um desenho. */
  readonly parts: number;
  readonly shadowOnly: boolean;
  /** Ordem de desenho: as versões mais cheias estão mais perto. */
  readonly band: number;
  readonly create: (index: number) => Mesh | null;
}

const MATRIX_LAYOUT: InstanceLayout = {
  bytes: MATRIX.BYTES,
  attributes: Array.from({ length: MATRIX.ROWS }, (_, row) => ({
    kind: `world${row}`,
    offset: row * MATRIX.ROW_BYTES,
    size: MATRIX.ROWS,
  })),
};

function readInstancesFrom(mesh: Mesh, instances: StorageBuffer, layout: InstanceLayout): void {
  for (const { kind, offset, size, type = VertexBuffer.FLOAT } of layout.attributes) {
    mesh.setVerticesBuffer(
      new VertexBuffer(mesh.getEngine(), instances.getBuffer(), kind, {
        stride: layout.bytes,
        offset,
        size,
        instanced: true,
        divisor: 1,
        type,
        normalized: type !== VertexBuffer.FLOAT,
        useBytes: true,
        takeBufferOwnership: false,
      }),
    );
  }
}

/** Malhas das árvores, plantas e pedras: as cópias são matrizes, como nos lotes de sempre. */
export function sceneryDrawSlots(slots: readonly GpuSlot[]): IndirectSlot[] {
  return slots.map(({ template, shadowOnly, band }) => ({
    parts: template.subMeshes.length,
    shadowOnly,
    band,
    create: (index) => {
      const mesh = createBatchMesh(
        template,
        `world-scenery-gpu-${shadowOnly ? 'sombra' : 'tela'}-${index}`,
      );
      if (mesh) mesh.forcedInstanceCount = 1;
      return mesh;
    },
  }));
}

/** Passes de sombra da cena: cada mapa tem o número próprio e precisa da ligação dele. */
function shadowPassIds(scene: Scene): number[] {
  return scene.lights.flatMap((light) => {
    const map = light.getShadowGenerator()?.getShadowMap();
    return map ? [...map.renderPassIds] : [];
  });
}

/**
 * As malhas do mundo desenhado pela placa: uma por modelo e versão, sempre as mesmas. Quantas
 * cópias e onde elas estão vêm dos buffers que as contas escreveram.
 */
export class GpuSceneDraws {
  private readonly meshes: readonly (Mesh | null)[];
  private boundPasses = '';

  constructor(
    private readonly host: GpuDrawHost,
    private readonly slots: readonly IndirectSlot[],
    private readonly args: StorageBuffer,
    instances: StorageBuffer,
    private readonly layout: InstanceLayout = MATRIX_LAYOUT,
  ) {
    this.meshes = slots.map((slot, index) => this.createSlotMesh(slot, index));
    this.useInstances(instances);
  }

  useInstances(instances: StorageBuffer): void {
    for (const mesh of this.meshes) if (mesh) readInstancesFrom(mesh, instances, this.layout);
  }

  /** Liga cada malha aos números dela no passe da câmera e nos das sombras. */
  bindPasses(cameraPassId: number): void {
    const shadowIds = shadowPassIds(this.host.scene);
    const key = [cameraPassId, ...shadowIds].join(',');
    if (key === this.boundPasses) return;
    this.boundPasses = key;
    let draw = 0;
    for (const [index, slot] of this.slots.entries()) {
      const passes = slot.shadowOnly ? shadowIds : [cameraPassId];
      for (let part = 0; part < slot.parts; part += 1) {
        const target = this.meshes[index]?.subMeshes[part];
        const offset = draw * ARG_BYTES;
        for (const pass of passes)
          target?.setIndirectDrawBuffer(this.args.getBuffer(), offset, pass);
        draw += 1;
      }
    }
  }

  /** Só manda desenhar as malhas que algum objeto pode usar neste quadro. */
  show(wanted: Uint8Array): void {
    for (const [index, mesh] of this.meshes.entries()) {
      if (mesh) mesh.isVisible = wanted[index] === 1;
    }
  }

  dispose(): void {
    for (const [index, mesh] of this.meshes.entries()) {
      if (!mesh) continue;
      if (this.slots[index]?.shadowOnly) this.host.removeShadow?.(mesh);
      mesh.dispose(false, false);
    }
  }

  private createSlotMesh(slot: IndirectSlot, index: number): Mesh | null {
    const mesh = slot.create(index);
    if (!mesh) return null;
    mesh.isPickable = false;
    mesh.isVisible = false;
    mesh.doNotSyncBoundingInfo = true;
    // A placa já escolheu: para o Babylon a malha está sempre na tela.
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.freezeWorldMatrix();
    setWorldRenderBand(mesh, slot.band);
    if (slot.shadowOnly) {
      mesh.layerMask = SHADOW_ONLY_LAYER_MASK;
      this.host.cast(mesh);
    }
    return mesh;
  }
}
