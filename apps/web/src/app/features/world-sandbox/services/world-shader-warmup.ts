import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { WorldLoadCount } from './world-load-gate.model';

/**
 * Efeitos visuais de tudo que pode aparecer no jogo (árvores, pedras e flores de
 * todos os biomas, toda grama, chuva, neve, tornado) são compilados na entrada,
 * com a tela de carregamento na frente. Sem isso, entrar num bioma novo ou começar
 * a chover travava um instante para a placa compilar o efeito.
 */
export interface ShaderWarmTarget {
  /** Malha montada como no jogo (mesmo material e o mesmo tipo de instância), escondida. */
  readonly mesh: Mesh;
  /** Chamado uma vez quando o efeito ficou pronto (ou ao desmontar). */
  readonly release: () => void;
}

export interface ShaderWarmup {
  readonly readiness: () => WorldLoadCount;
  readonly dispose: () => void;
}

export const WARMUP_IDENTITY_MATRIX = new Float32Array([
  1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
]);

/** Monta os alvos na primeira leitura e conta quantos já compilaram; cada pronto é solto. */
export function createShaderWarmup(build: () => readonly ShaderWarmTarget[]): ShaderWarmup {
  let pending: ShaderWarmTarget[] | null = null;
  let total = 0;
  let done = 0;
  return {
    readiness: () => {
      if (!pending) {
        pending = [...build()];
        total = pending.length;
      }
      pending = pending.filter((target) => {
        if (!target.mesh.isDisposed() && !target.mesh.isReady(true)) return true;
        target.release();
        done += 1;
        return false;
      });
      return { done, total };
    },
    dispose: () => {
      for (const target of pending ?? []) target.release();
      pending = [];
    },
  };
}

/** Efeitos que começam escondidos (chuva, neve, tornado): compilam como estão. */
export function hiddenEffectTargets(scene: Scene): ShaderWarmTarget[] {
  const targets: ShaderWarmTarget[] = [];
  for (const mesh of scene.meshes) {
    if (mesh.isVisible || !mesh.isEnabled() || mesh.getTotalVertices() === 0) continue;
    if (!(mesh.material instanceof ShaderMaterial) || mesh.hasThinInstances) continue;
    targets.push({ mesh: mesh as Mesh, release: () => undefined });
  }
  return targets;
}
