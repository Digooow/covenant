import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Scene } from '@babylonjs/core/scene';

/** Aparência subaquática aplicada quando a câmera desce abaixo de `waterLevelM` (MEL-72). */
export const UNDERWATER_LOOK = {
  CLEAR_COLOR: new Color4(0.03, 0.16, 0.22, 1),
  FOG_COLOR: new Color3(0.04, 0.2, 0.26),
  FOG_DENSITY: 0.045,
  FOG_MODE: Scene.FOGMODE_EXP2,
} as const;

interface SceneAtmosphereSnapshot {
  readonly clearColor: Color4;
  readonly fogMode: number;
  readonly fogDensity: number;
  readonly fogColor: Color3;
}

export interface UnderwaterController {
  readonly isSubmerged: () => boolean;
  readonly dispose: () => void;
}

export function createUnderwaterController(
  scene: Scene,
  waterLevelM: number,
): UnderwaterController {
  let submerged = false;
  let disposed = false;
  let snapshot: SceneAtmosphereSnapshot | null = null;

  const enterUnderwater = (): void => {
    snapshot = {
      clearColor: scene.clearColor.clone(),
      fogMode: scene.fogMode,
      fogDensity: scene.fogDensity,
      fogColor: scene.fogColor.clone(),
    };
    submerged = true;
    scene.clearColor = UNDERWATER_LOOK.CLEAR_COLOR.clone();
    scene.fogMode = UNDERWATER_LOOK.FOG_MODE;
    scene.fogDensity = UNDERWATER_LOOK.FOG_DENSITY;
    scene.fogColor = UNDERWATER_LOOK.FOG_COLOR.clone();
  };

  const exitUnderwater = (): void => {
    if (snapshot) {
      scene.clearColor = snapshot.clearColor;
      scene.fogMode = snapshot.fogMode;
      scene.fogDensity = snapshot.fogDensity;
      scene.fogColor = snapshot.fogColor;
      snapshot = null;
    }
    submerged = false;
  };

  const sync = (): void => {
    const eyeY = scene.activeCamera?.globalPosition.y;
    if (eyeY === undefined) return;
    const nextSubmerged = eyeY < waterLevelM;
    if (nextSubmerged === submerged) return;
    if (nextSubmerged) enterUnderwater();
    else exitUnderwater();
  };

  const renderObserver = scene.onBeforeRenderObservable.add(sync);
  const disposeObserver = scene.onDisposeObservable.add(() => {
    dispose();
  });

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    scene.onBeforeRenderObservable.remove(renderObserver);
    scene.onDisposeObservable.remove(disposeObserver);
    if (submerged) exitUnderwater();
  };

  return {
    isSubmerged: () => submerged,
    dispose,
  };
}
