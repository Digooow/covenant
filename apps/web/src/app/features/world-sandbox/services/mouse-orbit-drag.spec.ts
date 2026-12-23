import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { WORLD_FOLLOW_CAMERA, worldCameraInputMap } from './chibi-follow-camera';
import { MOUSE_ORBIT_DRAG, bindMouseOrbitDrag, orbitButtonMask } from './mouse-orbit-drag';

const SENSIBILITY = WORLD_FOLLOW_CAMERA.DRAG_SENSIBILITY;

interface PointerInit {
  readonly button: number;
  readonly buttons: number;
  readonly movementX?: number;
  readonly pointerType?: string;
}

function pointer(type: string, init: PointerInit): PointerEvent {
  const event = new MouseEvent(type, {
    button: init.button,
    buttons: init.buttons,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(event, 'pointerType', { value: init.pointerType ?? 'mouse' });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'movementX', { value: init.movementX ?? 0 });
  Object.defineProperty(event, 'movementY', { value: 0 });
  return event as PointerEvent;
}

function stubCamera() {
  return { movement: { activeInput: false, rotationAccumulatedPixels: { x: 0, y: 0 } } };
}

function mountCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas);
  return canvas;
}

const RIGHT = MOUSE_ORBIT_DRAG.RIGHT_BUTTON;
const RIGHT_HELD = MOUSE_ORBIT_DRAG.RIGHT_MASK;

function drag(canvas: HTMLCanvasElement, button: number, held: number, steps: number): void {
  canvas.dispatchEvent(pointer('pointerdown', { button, buttons: held }));
  for (let i = 0; i < steps; i++) {
    canvas.dispatchEvent(pointer('pointermove', { button: -1, buttons: held, movementX: 25 }));
  }
}

describe('Mouse orbit drag', () => {
  it('maps the right and middle buttons and nothing else', () => {
    expect(orbitButtonMask(RIGHT)).toBe(RIGHT_HELD);
    expect(orbitButtonMask(MOUSE_ORBIT_DRAG.MIDDLE_BUTTON)).toBe(MOUSE_ORBIT_DRAG.MIDDLE_MASK);
    expect(orbitButtonMask(0)).toBe(0);
  });

  it('turns the camera on the very first right drag, even if the window loses focus', () => {
    const canvas = mountCanvas();
    const camera = stubCamera();
    const release = bindMouseOrbitDrag(canvas, camera, SENSIBILITY);

    canvas.dispatchEvent(pointer('pointerdown', { button: RIGHT, buttons: RIGHT_HELD }));
    globalThis.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('pointerlockchange'));
    canvas.dispatchEvent(
      pointer('pointermove', { button: -1, buttons: RIGHT_HELD, movementX: 50 }),
    );

    expect(camera.movement.rotationAccumulatedPixels.x).toBeCloseTo(-50 / SENSIBILITY);
    expect(camera.movement.activeInput).toBe(true);
    release();
    canvas.remove();
  });

  it('stops at release, when the browser swallows the release and ignores hover', () => {
    const canvas = mountCanvas();
    const camera = stubCamera();
    const release = bindMouseOrbitDrag(canvas, camera, SENSIBILITY);
    const moved = () => camera.movement.rotationAccumulatedPixels.x;

    canvas.dispatchEvent(pointer('pointermove', { button: -1, buttons: 0, movementX: 40 }));
    expect(moved()).toBe(0);

    drag(canvas, RIGHT, RIGHT_HELD, 2);
    const afterDrag = moved();
    expect(afterDrag).toBeCloseTo(-50 / SENSIBILITY);
    canvas.dispatchEvent(pointer('pointerup', { button: RIGHT, buttons: 0 }));
    canvas.dispatchEvent(pointer('pointermove', { button: -1, buttons: 0, movementX: 40 }));
    expect(moved()).toBe(afterDrag);

    drag(canvas, RIGHT, RIGHT_HELD, 1);
    const beforeLostRelease = moved();
    canvas.dispatchEvent(pointer('pointermove', { button: -1, buttons: 0, movementX: 40 }));
    canvas.dispatchEvent(
      pointer('pointermove', { button: -1, buttons: RIGHT_HELD, movementX: 40 }),
    );
    expect(moved()).toBe(beforeLostRelease);

    release();
    drag(canvas, RIGHT, RIGHT_HELD, 3);
    expect(moved()).toBe(beforeLostRelease);
    canvas.remove();
  });

  it('turns with the middle button but not with the left button or touch', () => {
    const canvas = mountCanvas();
    const camera = stubCamera();
    const release = bindMouseOrbitDrag(canvas, camera, SENSIBILITY);

    drag(canvas, 0, 1, 3);
    canvas.dispatchEvent(pointer('pointerup', { button: 0, buttons: 0 }));
    canvas.dispatchEvent(
      pointer('pointerdown', { button: RIGHT, buttons: RIGHT_HELD, pointerType: 'touch' }),
    );
    canvas.dispatchEvent(pointer('pointermove', { button: -1, buttons: RIGHT_HELD, movementX: 9 }));
    expect(camera.movement.rotationAccumulatedPixels.x).toBe(0);

    drag(canvas, MOUSE_ORBIT_DRAG.MIDDLE_BUTTON, MOUSE_ORBIT_DRAG.MIDDLE_MASK, 1);
    expect(camera.movement.rotationAccumulatedPixels.x).toBeCloseTo(-25 / SENSIBILITY);
    release();
    canvas.remove();
  });

  it('turns a real Babylon camera once per move on the first locked drag', () => {
    const canvas = mountCanvas();
    const engine = new NullEngine();
    vi.spyOn(engine, 'getInputElement').mockReturnValue(canvas);
    const scene = new Scene(engine);
    scene.attachControl();
    const camera = new ArcRotateCamera('orbit', 0, 1, 9, Vector3.Zero(), scene);
    camera.movement.input.inputMap = worldCameraInputMap(false);
    camera.attachControl(canvas, true);
    camera.angularSensibilityX = SENSIBILITY;
    const release = bindMouseOrbitDrag(canvas, camera, SENSIBILITY);

    canvas.dispatchEvent(pointer('pointerdown', { button: RIGHT, buttons: RIGHT_HELD }));
    globalThis.dispatchEvent(new Event('blur'));
    engine.isPointerLock = true;
    for (let i = 0; i < 4; i++) {
      canvas.dispatchEvent(
        pointer('pointermove', { button: -1, buttons: RIGHT_HELD, movementX: 25 }),
      );
    }

    expect(camera.movement.rotationAccumulatedPixels.x).toBeCloseTo(-100 / SENSIBILITY);
    release();
    scene.dispose();
    engine.dispose();
    canvas.remove();
  });
});
