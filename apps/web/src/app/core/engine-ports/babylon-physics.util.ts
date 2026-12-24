import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { HavokPlugin } from '@babylonjs/core/Physics/v2/Plugins/havokPlugin';
import '@babylonjs/core/Physics/joinedPhysicsEngineComponent';
import '@babylonjs/core/Physics/v2/physicsEngineComponent';
import type { Scene } from '@babylonjs/core/scene';

type HavokFactory = typeof import('@babylonjs/havok').default;
type HavokModule = Awaited<ReturnType<HavokFactory>>;
type HavokImporter = () => Promise<{ readonly default: HavokFactory }>;

const importHavok: HavokImporter = () => import('@babylonjs/havok');

let havokModule: Promise<HavokModule> | null = null;

/** Baixar e compilar o WASM do Havok passa disto: desiste com erro em vez de travar a tela. */
export const HAVOK_LOAD_TIMEOUT_MS = 60_000;

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Havok não carregou em ${timeoutMs / 1000} s.`)),
      timeoutMs,
    );
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Instancia o WASM do Havok uma vez por aba. Cada cena nova (estúdio, mundo,
 * troca de rota) reaproveita o módulo em vez de baixar e compilar outro.
 * Uma falha (ou o tempo limite) limpa o cache para a próxima tentativa.
 */
export function loadHavokModule(
  load: HavokImporter = importHavok,
  timeoutMs: number = HAVOK_LOAD_TIMEOUT_MS,
): Promise<HavokModule> {
  havokModule ??= withTimeout(
    load().then(({ default: loadHavok }) =>
      loadHavok({ locateFile: (fileName: string) => `/assets/havok/${fileName}` }),
    ),
    timeoutMs,
  ).catch((error: unknown) => {
    havokModule = null;
    throw error;
  });
  return havokModule;
}

export async function enableStageHavokPhysics(
  scene: Scene,
  gravityY = -9.81,
): Promise<HavokPlugin | null> {
  if (scene.isDisposed) return null;
  const havok = await loadHavokModule();
  if (scene.isDisposed) return null;
  const plugin = new HavokPlugin(true, havok);
  scene.enablePhysics(new Vector3(0, gravityY, 0), plugin);
  if (!scene.getPhysicsEngine()) {
    throw new Error('Havok physics engine failed to attach to the scene.');
  }
  return plugin;
}
