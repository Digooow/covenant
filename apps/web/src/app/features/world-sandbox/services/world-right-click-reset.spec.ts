import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import {
  CAMERA_ROTATE_BUTTON,
  bindWorldRightClickReset,
  hasSelectableHitAt,
  isSelectableWorldMesh,
} from './chibi-follow-camera';

describe('Reset de câmera no clique direito', () => {
  it('resets the camera on right-click only when no selectable object is hit and not dragged', () => {
    const engine = new NullEngine({
      renderWidth: 400,
      renderHeight: 300,
      textureSize: 64,
      deterministicLockstep: false,
      lockstepMaxSteps: 1,
    });
    const scene = new Scene(engine);
    const camera = new ArcRotateCamera(
      'test-cam',
      -Math.PI / 2,
      Math.PI / 2,
      10,
      Vector3.Zero(),
      scene,
    );
    scene.activeCamera = camera;
    const box = CreateBox('target-box', { size: 2 }, scene);
    scene.render();

    expect(isSelectableWorldMesh(box)).toBe(false);
    expect(hasSelectableHitAt(scene, camera, 200, 150)).toBe(false);

    const canvas = document.createElement('canvas');
    const onReset = vi.fn();
    const unbind = bindWorldRightClickReset({ scene, canvas, camera, onReset });

    const rightPointer = (
      type: string,
      coords: { clientX: number; clientY: number; offsetX: number; offsetY: number },
    ) => {
      const event = new MouseEvent(type, {
        button: CAMERA_ROTATE_BUTTON.MOUSE,
        clientX: coords.clientX,
        clientY: coords.clientY,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperties(event, {
        pointerId: { value: 9 },
        pointerType: { value: 'mouse' },
        offsetX: { value: coords.offsetX },
        offsetY: { value: coords.offsetY },
      });
      return event as PointerEvent;
    };

    const dispatchRightClick = (timeStamp: number) => {
      canvas.dispatchEvent(
        rightPointer('pointerdown', { clientX: 200, clientY: 150, offsetX: 200, offsetY: 150 }),
      );
      const up = rightPointer('pointerup', {
        clientX: 200,
        clientY: 150,
        offsetX: 200,
        offsetY: 150,
      });
      Object.defineProperty(up, 'timeStamp', { value: timeStamp });
      canvas.dispatchEvent(up);
    };

    dispatchRightClick(100);
    expect(onReset).not.toHaveBeenCalled();

    dispatchRightClick(240);
    expect(onReset).toHaveBeenCalledTimes(1);

    canvas.dispatchEvent(
      rightPointer('pointerdown', { clientX: 200, clientY: 150, offsetX: 200, offsetY: 150 }),
    );
    globalThis.dispatchEvent(
      rightPointer('pointermove', { clientX: 240, clientY: 150, offsetX: 240, offsetY: 150 }),
    );
    canvas.dispatchEvent(
      rightPointer('pointerup', { clientX: 240, clientY: 150, offsetX: 240, offsetY: 150 }),
    );
    expect(onReset).toHaveBeenCalledTimes(1);

    const group = new TransformNode('npc-root', scene);
    group.metadata = { selectable: true };
    box.parent = group;
    expect(isSelectableWorldMesh(box)).toBe(true);
    expect(hasSelectableHitAt(scene, camera, 200, 150)).toBe(true);

    dispatchRightClick(500);
    dispatchRightClick(620);
    expect(onReset).toHaveBeenCalledTimes(1);

    unbind();
    scene.dispose();
    engine.dispose();
  });
});
