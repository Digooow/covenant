import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { HavokPlugin } from '@babylonjs/core/Physics/v2/Plugins/havokPlugin';
import '@babylonjs/core/Physics/joinedPhysicsEngineComponent';
import '@babylonjs/core/Physics/v2/physicsEngineComponent';
import type { Scene } from '@babylonjs/core/scene';

export async function enableStageHavokPhysics(
  scene: Scene,
  gravityY = -9.81,
): Promise<HavokPlugin | null> {
  if (scene.isDisposed) return null;
  const { default: loadHavok } = await import('@babylonjs/havok');
  if (scene.isDisposed) return null;
  const havok = await loadHavok({
    locateFile: (fileName: string) => `/assets/havok/${fileName}`,
  });
  if (scene.isDisposed) return null;
  const plugin = new HavokPlugin(true, havok);
  scene.enablePhysics(new Vector3(0, gravityY, 0), plugin);
  if (!scene.getPhysicsEngine()) {
    throw new Error('Havok physics engine failed to attach to the scene.');
  }
  return plugin;
}
