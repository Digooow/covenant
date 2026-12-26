import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, getWorldMapLayout, sampleSurfaceHeight } from '@covenant/shared';
import type { WorldSandboxSceneOptions } from '../../../core/engine-ports/world-sandbox.port';
import { isTypingTarget } from '../../../shared/dom/typing-target.util';
import type { ChibiCharacterController } from './chibi-character.controller';
import {
  type ChibiFollowCamera,
  type GroundHeightSampler,
  WORLD_FOLLOW_CAMERA,
  bindWorldRightClickReset,
  createChibiFollowCamera,
} from './chibi-follow-camera';
import { bindChibiKeyboardInput } from './chibi-keyboard-input';
import { type ChibiInputState, mergeChibiInputs } from './chibi-locomotion.model';
import { bindClickToMove, withClickToMove } from './click-to-move';
import { bindMouseOrbitDrag } from './mouse-orbit-drag';
import { bindRightButtonGuard } from './right-button-guard';
import { nextOpticalZoomFactor } from './world-optical-zoom.model';

const OPTICAL_ZOOM_KEY = 'KeyZ';

/** Atalho `Z` para alternar o zoom óptico (1× -> 2× -> 4× -> 1×) fora de campos de texto. */
export function bindOpticalZoomKey(
  target: Window,
  canvas: HTMLCanvasElement,
  followCamera: Pick<ChibiFollowCamera, 'opticalZoomFactor' | 'setOpticalZoom'>,
): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.code !== OPTICAL_ZOOM_KEY || event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!canvas.isConnected || isTypingTarget(event.target)) return;
    event.preventDefault();
    followCamera.setOpticalZoom(nextOpticalZoomFactor(followCamera.opticalZoomFactor()));
  };
  target.addEventListener('keydown', onKeyDown);
  return () => target.removeEventListener('keydown', onKeyDown);
}

function groundHeightSampler(layout: WorldMapLayout): GroundHeightSampler {
  return (x, z) => Math.max(layout.waterLevelM, sampleSurfaceHeight(layout, { x, z }));
}

export function createWorldFollowCamera(
  scene: Scene,
  options: WorldSandboxSceneOptions,
  layout: WorldMapLayout,
  spawn: Vector3,
): ChibiFollowCamera {
  return createChibiFollowCamera(
    scene,
    options.canvas,
    spawn,
    groundHeightSampler(layout),
    options.coarsePointer,
    options.tier,
  );
}

export interface WorldPlayerInput {
  readonly read: () => ChibiInputState;
  readonly dispose: () => void;
}

export function bindWorldPlayerInput(
  scene: Scene,
  options: WorldSandboxSceneOptions,
  followCamera: ChibiFollowCamera,
  character: ChibiCharacterController,
): WorldPlayerInput {
  const layout = getWorldMapLayout(options.mapId);
  const keyboard = bindChibiKeyboardInput(globalThis.window, () => options.canvas.isConnected);
  const clickToMove = bindClickToMove(
    scene,
    options.canvas,
    followCamera.camera,
    groundHeightSampler(layout),
  );
  const releaseRightButton = bindRightButtonGuard(options.canvas, clickToMove.cancel);
  const releaseOrbitDrag = options.coarsePointer
    ? () => undefined
    : bindMouseOrbitDrag(options.canvas, followCamera.camera, WORLD_FOLLOW_CAMERA.DRAG_SENSIBILITY);
  const unbindRightClickReset = bindWorldRightClickReset({
    scene,
    canvas: options.canvas,
    camera: followCamera.camera,
    onReset: () => followCamera.resetBehind(character.yaw),
  });
  const unbindOpticalZoomKey = bindOpticalZoomKey(globalThis.window, options.canvas, followCamera);
  return {
    read: () =>
      withClickToMove(
        mergeChibiInputs(keyboard.consume(), options.touchInput.consume()),
        clickToMove,
        character.feetPosition(),
        followCamera.heading(),
      ),
    dispose: () => {
      keyboard.dispose();
      clickToMove.dispose();
      releaseRightButton();
      releaseOrbitDrag();
      unbindRightClickReset();
      unbindOpticalZoomKey();
    },
  };
}
