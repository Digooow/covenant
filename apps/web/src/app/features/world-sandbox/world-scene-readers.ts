import type { WorldSandboxSceneController } from '../../core/engine-ports/world-sandbox.port';

/**
 * O que o HUD lê e pede da cena montada: posição dos pés (mapa), direção da câmera e do
 * herói (bússola e setinha do mapa) e recentrar a câmera. Antes da montagem, tudo é nulo.
 */
export function worldSceneReaders(controller: () => WorldSandboxSceneController | null) {
  return {
    locate: () => controller()?.localFeet?.() ?? null,
    heading: () => controller()?.localHeading?.() ?? null,
    fixedObjects: () => controller()?.fixedObjects ?? null,
    resetCamera: (): void => controller()?.resetCamera(),
  } as const;
}
