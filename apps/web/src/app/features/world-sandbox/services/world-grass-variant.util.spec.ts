import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Material } from '@babylonjs/core/Materials/material';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { grassOptionsOf } from './world-grass-variant.util';
import { createGrassMaterial, createLightShaftMaterial } from './world-grass.material';

describe('grassOptionsOf', () => {
  it('devolve as opções da grama e nada para o que não é grama', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const options = { name: 'g', fade: [0, 1, 2, 3], edgeBlend: true, flowerKit: false } as const;
    expect(grassOptionsOf(createGrassMaterial(scene, options))).toEqual(options);
    expect(grassOptionsOf(createLightShaftMaterial(scene))).toBeUndefined();
    expect(grassOptionsOf(new Material('outro', scene))).toBeUndefined();
    scene.dispose();
    engine.dispose();
  });
});
