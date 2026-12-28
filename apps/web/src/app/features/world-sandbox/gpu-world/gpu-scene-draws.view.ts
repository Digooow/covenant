import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { setWorldRenderBand } from '../services/world-render-order.model';
import { createBatchMesh } from '../services/world-scenery-batch-mesh';
import { SHADOW_ONLY_LAYER_MASK } from '../services/world-scenery-shadow.util';
import { GPU_CULL } from './gpu-cull.wgsl';
import type { GpuSlot } from './gpu-scene-catalog';

const MATRIX = { ROWS: 4, ROW_BYTES: 16, BYTES: 64 } as const;
const ARG_BYTES = GPU_CULL.ARG_INTS * 4;

export interface GpuDrawHost {
  readonly scene: Scene;
  readonly cast: (mesh: AbstractMesh) => void;
  readonly removeShadow?: (mesh: AbstractMesh) => void;
}

function readMatricesFrom(mesh: Mesh, matrices: StorageBuffer): void {
  for (let row = 0; row < MATRIX.ROWS; row += 1) {
    mesh.setVerticesBuffer(
      new VertexBuffer(mesh.getEngine(), matrices.getBuffer(), `world${row}`, {
        stride: MATRIX.BYTES,
        offset: row * MATRIX.ROW_BYTES,
        size: MATRIX.ROWS,
        instanced: true,
        divisor: 1,
        type: VertexBuffer.FLOAT,
        useBytes: true,
        takeBufferOwnership: false,
      }),
    );
  }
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
    private readonly slots: readonly GpuSlot[],
    private readonly args: StorageBuffer,
    matrices: StorageBuffer,
  ) {
    this.meshes = slots.map((slot, index) => this.createSlotMesh(slot, index));
    this.useMatrices(matrices);
  }

  useMatrices(matrices: StorageBuffer): void {
    for (const mesh of this.meshes) if (mesh) readMatricesFrom(mesh, matrices);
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
      for (const part of slot.template.subMeshes.keys()) {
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

  private createSlotMesh(slot: GpuSlot, index: number): Mesh | null {
    const name = `world-scenery-gpu-${slot.shadowOnly ? 'sombra' : 'tela'}-${index}`;
    const mesh = createBatchMesh(slot.template, name);
    if (!mesh) return null;
    mesh.isPickable = false;
    mesh.isVisible = false;
    mesh.doNotSyncBoundingInfo = true;
    // A placa já escolheu: para o Babylon a malha está sempre na tela.
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.forcedInstanceCount = 1;
    mesh.freezeWorldMatrix();
    setWorldRenderBand(mesh, slot.band);
    if (slot.shadowOnly) {
      mesh.layerMask = SHADOW_ONLY_LAYER_MASK;
      this.host.cast(mesh);
    }
    return mesh;
  }
}
