import { Constants } from '@babylonjs/core/Engines/constants';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { HERO_XRAY, createHeroXray } from './world-hero-xray.view';

function heroRoot(scene: Scene, name: string): TransformNode {
  const root = new TransformNode(name, scene);
  const skeleton = new Skeleton(`${name}-rig`, `${name}-rig`, scene);
  for (const [part, size] of [
    ['body', 1],
    ['head', 0.5],
  ] as const) {
    const mesh = CreateBox(`${name}-${part}`, { size }, scene);
    mesh.skeleton = skeleton;
    mesh.parent = root;
  }
  CreateBox(`${name}-contact-shadow`, { size: 0.1 }, scene).parent = root;
  return root;
}

function ghostsOf(scene: Scene) {
  return scene.meshes.filter((mesh) => mesh.name.endsWith('-xray'));
}

describe('Hero x-ray outline through the canopy', () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
  });

  afterEach(() => {
    scene.dispose();
    engine.dispose();
  });

  it('shows nothing while the camera is below the canopy', () => {
    const xray = createHeroXray(scene);
    xray.update(heroRoot(scene, 'hero'), HERO_XRAY.OVERHEAD_FROM_M - 1);
    expect(ghostsOf(scene)).toHaveLength(0);
    xray.dispose();
  });

  it('draws only the hidden part of the hero, after the world and behind what covers it', () => {
    const xray = createHeroXray(scene);
    xray.update(heroRoot(scene, 'hero'), HERO_XRAY.OVERHEAD_FROM_M + 5);

    const ghosts = ghostsOf(scene);
    expect(ghosts).toHaveLength(2);
    for (const ghost of ghosts) {
      expect(ghost.renderingGroupId).toBe(HERO_XRAY.RENDERING_GROUP);
      expect(ghost.isEnabled()).toBe(true);
      const material = ghost.material as StandardMaterial;
      expect(material.depthFunction).toBe(Constants.GREATER);
      expect(material.disableDepthWrite).toBe(true);
      expect(material.alpha).toBeLessThan(0.5);
    }

    xray.update(scene.getTransformNodeByName('hero') as TransformNode, 0);
    expect(ghosts.every((ghost) => !ghost.isEnabled())).toBe(true);
    xray.dispose();
    expect(ghostsOf(scene)).toHaveLength(0);
  });

  it('follows a new outfit when the hero model is swapped', () => {
    const xray = createHeroXray(scene);
    const overhead = HERO_XRAY.OVERHEAD_FROM_M + 2;
    xray.update(heroRoot(scene, 'hero'), overhead);
    const swapped = heroRoot(scene, 'hero-2');
    xray.update(swapped, overhead);

    expect(ghostsOf(scene).map((ghost) => ghost.parent)).toEqual([swapped, swapped]);
    xray.dispose();
  });
});
