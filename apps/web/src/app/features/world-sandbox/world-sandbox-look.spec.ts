import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { addWorldSandboxLights } from './services/world-sandbox-terrain';
import { WORLD_SHADOW_RULES, createWorldShadows } from './services/world-shadows.view';
import {
  WORLD_SKY_COLORS,
  WORLD_SKY_RULES,
  applyWorldSky,
  skyColorAt,
} from './services/world-sky.view';

function createTestScene(): { readonly scene: Scene; readonly dispose: () => void } {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  return {
    scene,
    dispose: () => {
      scene.dispose();
      engine.dispose();
    },
  };
}

describe('World sky', () => {
  it('fades from the horizon haze to the zenith blue', () => {
    expect(skyColorAt(0)).toEqual(WORLD_SKY_COLORS.HORIZON);
    expect(skyColorAt(1)).toEqual(WORLD_SKY_COLORS.ZENITH);
    expect(skyColorAt(-1)).toEqual(WORLD_SKY_COLORS.NADIR);
    expect(skyColorAt(4)).toEqual(skyColorAt(1));
  });

  it('paints a fog-free dome and matches the fog to the horizon', () => {
    const { scene, dispose } = createTestScene();
    const dome = applyWorldSky(scene);
    expect(dome.infiniteDistance).toBe(true);
    expect(dome.applyFog).toBe(false);
    expect(dome.getVerticesData('color')?.length).toBe((dome.getTotalVertices() || 0) * 4);
    expect(scene.fogEnd).toBe(WORLD_SKY_RULES.FOG_END_M);
    expect(scene.fogColor.asArray()).toEqual([...WORLD_SKY_COLORS.HORIZON]);
    dispose();
  });

  it('pushes the fog and the dome out to the requested view distance', () => {
    const { scene, dispose } = createTestScene();
    const dome = applyWorldSky(scene, { fogStartM: 1200, fogEndM: 1900, domeDiameterM: 5000 });
    expect(scene.fogStart).toBe(1200);
    expect(scene.fogEnd).toBe(1900);
    const extent = dome.getBoundingInfo().boundingBox.extendSize;
    expect(extent.x).toBeCloseTo(2500, 0);
    dispose();
  });
});

describe('World shadows', () => {
  it('skips shadows on the lite tier', () => {
    const { scene, dispose } = createTestScene();
    const sun = addWorldSandboxLights(scene);
    const shadows = createWorldShadows(sun, 'lite');
    shadows.cast(CreateBox('box', {}, scene));
    expect(sun.getShadowGenerator()).toBeNull();
    dispose();
  });

  it('casts opaque meshes and keeps the sun framed on the player', () => {
    const { scene, dispose } = createTestScene();
    const sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
    const shadows = createWorldShadows(sun, 'balanced');
    const root = new TransformNode('avatar', scene);
    const body = CreateBox('body', {}, scene);
    const glow = CreateBox('glow', {}, scene);
    const glass = new StandardMaterial('glass', scene);
    glass.alpha = 0.4;
    glow.material = glass;
    body.parent = root;
    glow.parent = root;
    shadows.castTree(root);
    const rock = CreateBox('rock', {}, scene);
    shadows.cast(rock);
    const casters = sun.getShadowGenerator()?.getShadowMap()?.renderList ?? [];
    expect(casters.map((mesh) => mesh.name)).toEqual([body.name, rock.name]);
    shadows.follow(10, 2, -4);
    expect(sun.position.asArray()).toEqual([10, 2 + WORLD_SHADOW_RULES.LIGHT_DISTANCE_M, -4]);
    expect(sun.orthoRight).toBe(WORLD_SHADOW_RULES.HALF_EXTENT_M);
    shadows.dispose();
    dispose();
  });
});
