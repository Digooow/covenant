import type { Scene } from '@babylonjs/core/scene';
import type { WorldLoadCount } from './world-load-gate.model';

export interface WorldSceneReadiness {
  readonly textures: WorldLoadCount;
  readonly shaders: WorldLoadCount;
}

/** Conferir as malhas compila os shaders delas; a cada poucos quadros basta. */
const SCENE_READINESS_EVERY_TICKS = 8;

/**
 * Texturas decodificadas e enviadas à placa e shaders compilados de tudo o que
 * está visível. `mesh.isReady(true)` também dispara a compilação que faltar,
 * então chamar isto durante a tela de carregamento aquece os shaders.
 */
export function measureSceneReadiness(scene: Scene): WorldSceneReadiness {
  let texturesReady = 0;
  for (const texture of scene.textures) if (texture.isReady()) texturesReady += 1;
  let shaderTotal = 0;
  let shadersReady = 0;
  for (const mesh of scene.meshes) {
    if (!mesh.isEnabled() || !mesh.isVisible || !mesh.material || mesh.getTotalVertices() === 0) {
      continue;
    }
    shaderTotal += 1;
    if (mesh.isReady(true)) shadersReady += 1;
  }
  return {
    textures: { done: texturesReady, total: scene.textures.length },
    shaders: { done: shadersReady, total: shaderTotal },
  };
}

export function createSceneReadinessReader(
  scene: Scene,
  measure: (target: Scene) => WorldSceneReadiness = measureSceneReadiness,
): () => WorldSceneReadiness {
  let ticks = 0;
  let cached: WorldSceneReadiness | null = null;
  return () => {
    if (!cached || ticks % SCENE_READINESS_EVERY_TICKS === 0) cached = measure(scene);
    ticks += 1;
    return cached;
  };
}
