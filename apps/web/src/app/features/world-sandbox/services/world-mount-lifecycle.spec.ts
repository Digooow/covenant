import type { Engine } from '@babylonjs/core/Engines/engine';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Scene } from '@babylonjs/core/scene';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout, worldPeriod } from '@covenant/shared';
import type { LocalAvatarFrame } from '../../../core/engine-ports/world-sandbox.port';
import type { WorldFrameParts } from './world-frame-step';
import {
  type WorldMountCleanupHandles,
  buildWorldSceneController,
  configureWorldScene,
  createMountCleanupHandles,
  createWorldEngine,
  disposeWorldMountResources,
  watchWebGlContextLost,
} from './world-mount-lifecycle';
import type { WorldPerfProbe } from './world-perf-probe';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

function realEngineAndScene(): {
  readonly engine: Engine;
  readonly scene: Scene;
} {
  const nullEngine = new NullEngine();
  const scene = new Scene(nullEngine);
  return { engine: nullEngine as unknown as Engine, scene };
}

function recordingEngineCtor() {
  const calls: { antialias?: boolean; options?: Record<string, unknown> }[] = [];
  const { engine, scene } = realEngineAndScene();
  const scalingSpy = vi.spyOn(engine, 'setHardwareScalingLevel');
  const ctor = function (
    this: unknown,
    _canvas: HTMLCanvasElement,
    antialias?: boolean,
    options?: Record<string, unknown>,
  ) {
    calls.push({ antialias, options });
    return engine;
  } as unknown as new (
    canvas: HTMLCanvasElement,
    antialias?: boolean,
    options?: Record<string, unknown>,
  ) => Engine;
  return {
    ctor,
    calls,
    engine,
    scalingSpy,
    cleanup: () => {
      scene.dispose();
      engine.dispose();
    },
  };
}

function fakeWorld(): WorldFrameParts {
  return {
    layout,
    followCamera: { resetBehind: vi.fn(), heading: () => 0.25 },
    character: { yaw: 1.5, dispose: vi.fn() },
    stamina: { setMax: vi.fn() },
    ground: { resetPerf: vi.fn(), dispose: vi.fn(), follow: vi.fn() },
  } as unknown as WorldFrameParts;
}

function frameAt(x: number, z: number): LocalAvatarFrame {
  return {
    position: { x, y: 3, z },
    velocity: { x: 0, y: 0, z: 0 },
    yawRad: 0,
    locomotion: 'idle',
  };
}

describe('configureWorldScene', () => {
  it('keeps proceduralTexturesEnabled true so atmosphere LUTs render while disabling unused subsystems', () => {
    const { engine, scene } = realEngineAndScene();
    try {
      configureWorldScene(scene);
      expect(scene.proceduralTexturesEnabled).toBe(true);
      expect(scene.particlesEnabled).toBe(false);
      expect(scene.spritesEnabled).toBe(false);
      expect(scene.lensFlaresEnabled).toBe(false);
      expect(scene.probesEnabled).toBe(false);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });
});

describe('configureWorldScene and what is out of the screen', () => {
  it('leaves new meshes to the frustum test, so the world behind the camera is not drawn', () => {
    const { engine, scene } = realEngineAndScene();
    configureWorldScene(scene);
    const camera = new FreeCamera('camera', Vector3.Zero(), scene);
    camera.setTarget(new Vector3(0, 0, 10));
    MeshBuilder.CreateBox('na-frente', {}, scene).position.set(0, 0, 10);
    MeshBuilder.CreateBox('atras', {}, scene).position.set(0, 0, -10);
    scene.render();
    const drawn = scene.getActiveMeshes();
    const names = drawn.data.slice(0, drawn.length).map((mesh) => mesh.name);
    expect(names).toEqual(['na-frente']);
    scene.dispose();
    engine.dispose();
  });
});

describe('watchWebGlContextLost', () => {
  it('tells the page when the WebGL context is lost and stops listening once the engine goes', () => {
    const engine = new NullEngine();
    const canvas = document.createElement('canvas');
    const onLost = vi.fn();
    watchWebGlContextLost(engine, canvas, onLost);
    const event = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(event);
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    engine.dispose();
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(onLost).toHaveBeenCalledTimes(1);
  });
});

describe('createWorldEngine', () => {
  const canvas = {} as HTMLCanvasElement;

  it('asks for a high performance GPU and an antialiased, opaque screen on desktop tiers', () => {
    const rec = recordingEngineCtor();
    try {
      createWorldEngine(canvas, 'ultra', rec.ctor);
      expect(rec.calls[0]?.antialias).toBe(true);
      expect(rec.calls[0]?.options).toMatchObject({
        alpha: false,
        powerPreference: 'high-performance',
        audioEngine: false,
        stencil: false,
        doNotHandleContextLost: true,
      });
    } finally {
      rec.cleanup();
    }
  });

  it('keeps the default GPU and no antialias on the lite tier', () => {
    const rec = recordingEngineCtor();
    try {
      createWorldEngine(canvas, 'lite', rec.ctor);
      expect(rec.calls[0]?.antialias).toBe(false);
      expect(rec.calls[0]?.options?.['powerPreference']).toBe('default');
    } finally {
      rec.cleanup();
    }
  });

  it('keeps the default GPU on touch screens', () => {
    const rec = recordingEngineCtor();
    try {
      createWorldEngine(canvas, 'balanced', rec.ctor, true);
      expect(rec.calls[0]?.options?.['powerPreference']).toBe('default');
    } finally {
      rec.cleanup();
    }
  });

  it('caps the pixel ratio per tier', () => {
    const original = globalThis.devicePixelRatio;
    Object.defineProperty(globalThis, 'devicePixelRatio', { value: 3, configurable: true });
    const lite = recordingEngineCtor();
    const balanced = recordingEngineCtor();
    try {
      createWorldEngine(canvas, 'lite', lite.ctor);
      expect(lite.scalingSpy).toHaveBeenCalledWith(1);
      createWorldEngine(canvas, 'balanced', balanced.ctor);
      expect(balanced.scalingSpy).toHaveBeenCalledWith(1 / 1.25);
    } finally {
      lite.cleanup();
      balanced.cleanup();
      Object.defineProperty(globalThis, 'devicePixelRatio', {
        value: original,
        configurable: true,
      });
    }
  });
});

describe('world mount cleanup', () => {
  it('starts with no attached parts', () => {
    const { engine, scene } = realEngineAndScene();
    try {
      const handles = createMountCleanupHandles(engine, scene);
      expect(handles).toEqual({
        engine,
        scene,
        world: null,
        playerInput: null,
        suspension: null,
        resizeObserver: null,
        perfProbe: null,
        look: null,
      });
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('disposes every attached part and then the scene and engine', () => {
    const order: string[] = [];
    const track = (name: string) => ({ dispose: vi.fn(() => order.push(name)) });
    const { engine, scene } = realEngineAndScene();
    const stopLoopSpy = vi.spyOn(engine, 'stopRenderLoop');
    const origSceneDispose = scene.dispose.bind(scene);
    vi.spyOn(scene, 'dispose').mockImplementation(() => {
      order.push('scene');
      origSceneDispose();
    });
    const origEngineDispose = engine.dispose.bind(engine);
    vi.spyOn(engine, 'dispose').mockImplementation(() => {
      order.push('engine');
      origEngineDispose();
    });
    const handles: WorldMountCleanupHandles = {
      engine,
      scene,
      world: {
        heroXray: track('heroXray'),
        remotes: track('remotes'),
        ground: track('ground'),
        character: track('character'),
        local: track('local'),
        kit: track('kit'),
      } as unknown as WorldMountCleanupHandles['world'],
      sky: track('sky'),
      playerInput: track('input'),
      suspension: { set: vi.fn(), suspended: () => false, ...track('suspension') },
      resizeObserver: { disconnect: vi.fn() } as unknown as ResizeObserver,
      perfProbe: track('probe') as unknown as WorldPerfProbe,
      look: track('look'),
    };
    disposeWorldMountResources(handles);
    expect(handles.resizeObserver?.disconnect).toHaveBeenCalled();
    expect(stopLoopSpy).toHaveBeenCalled();
    expect(scene.isDisposed).toBe(true);
    expect(order).toEqual([
      'probe',
      'sky',
      'look',
      'input',
      'suspension',
      'heroXray',
      'remotes',
      'ground',
      'character',
      'local',
      'kit',
      'scene',
      'engine',
    ]);
  });

  it('still disposes the scene and engine before the world is assembled', () => {
    const { engine, scene } = realEngineAndScene();
    const sceneDisposeSpy = vi.spyOn(scene, 'dispose');
    const engineDisposeSpy = vi.spyOn(engine, 'dispose');
    disposeWorldMountResources(createMountCleanupHandles(engine, scene));
    expect(sceneDisposeSpy).toHaveBeenCalledTimes(1);
    expect(scene.isDisposed).toBe(true);
    expect(engineDisposeSpy).toHaveBeenCalledTimes(1);
  });
});

describe('buildWorldSceneController', () => {
  const activeHandles: WorldMountCleanupHandles[] = [];

  afterEach(() => {
    while (activeHandles.length > 0) {
      const handles = activeHandles.pop();
      if (handles && !handles.scene.isDisposed) {
        handles.scene.dispose();
        handles.engine.dispose();
      }
    }
  });

  function setup(lastFrame: LocalAvatarFrame | null = null) {
    const { engine, scene } = realEngineAndScene();
    const handles = createMountCleanupHandles(engine, scene);
    activeHandles.push(handles);
    const world = fakeWorld();
    const actions = {
      resize: vi.fn(),
      setReducedMotion: vi.fn(),
      setLook: vi.fn(),
      lastFrame: () => lastFrame,
    };
    return { handles, world, controller: buildWorldSceneController(handles, world, actions) };
  }

  it('reports no position before the first frame', () => {
    expect(setup().controller.localPosition()).toBeNull();
  });

  it('reports the planar position wrapped into the map', () => {
    const period = worldPeriod(layout);
    const { controller } = setup(frameAt(period.x + 4, period.z - 2));
    const point = controller.localPosition();
    expect(point?.x).toBeCloseTo(4);
    expect(point?.z).toBeCloseTo(-2);
  });

  it('turns the camera behind the character', () => {
    const { controller, world } = setup();
    controller.resetCamera();
    expect(world.followCamera.resetBehind).toHaveBeenCalledWith(1.5);
  });

  it('reports where the camera and the character are facing for the compass', () => {
    expect(setup().controller.localHeading?.()).toEqual({ cameraRad: 0.25, facingRad: 1.5 });
  });

  it('fails to read perf before the probe is attached', () => {
    expect(() => setup().controller.readPerfSnapshot?.()).toThrow('Perf probe not attached');
  });

  it('reads and resets perf through the attached probe', () => {
    const { controller, handles, world } = setup();
    const probe = {
      snapshot: vi.fn(() => ({ fps: 60 })),
      resetSession: vi.fn(),
      setCapturing: vi.fn(),
    };
    handles.perfProbe = probe as unknown as WorldPerfProbe;
    expect(controller.readPerfSnapshot?.()).toEqual({ fps: 60 });
    controller.resetPerfSession?.();
    expect(probe.resetSession).toHaveBeenCalled();
    expect(world.ground.resetPerf).toHaveBeenCalled();
    controller.setPerfCapture?.(true);
    expect(probe.setCapturing).toHaveBeenCalledWith(true);
  });

  it('passes suspension to the attached handle', () => {
    const { controller, handles } = setup();
    const set = vi.fn();
    handles.suspension = { set, suspended: () => false, dispose: vi.fn() };
    controller.setSuspended(true);
    expect(set).toHaveBeenCalledWith(true);
  });
});
