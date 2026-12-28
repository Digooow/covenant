import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import type { AtmosphereFogUniforms } from '../services/world-atmosphere-fog.model';
import horizonData from '../services/world-horizon-forest.data.json';
import { skyLightState as realSkyLight } from '../services/world-sky-light.model';
import { STYLIZED_TREE_PALETTES } from '../services/world-stylized-tree.model';
import { attachVistaGround } from './vista-ground.plugin';
import { skyLightState, vistaLight } from './vista-light.model';
import { VISTA_LEAF_GLSL, VISTA_LEAVES, vistaTreePalette } from './vista-palette';
import { VALLEY_FLOOR, createVistaAir, valleyFloorAt } from './vista-valley-floor';

const LIGHT: ReturnType<typeof realSkyLight> = {
  ...({} as ReturnType<typeof realSkyLight>),
  day: 1,
  keyIntensity: 2,
  fillIntensity: 1,
  fillColor: [1, 1, 1],
};

describe('luz da vista', () => {
  it('de dia separa mais o sol da sombra; à noite e desligada não muda nada', () => {
    const lit = vistaLight(LIGHT, true);
    expect(lit.keyIntensity / lit.fillIntensity).toBeGreaterThan(2);
    expect(lit.fillColor[2]).toBeGreaterThan(lit.fillColor[0]);
    expect(vistaLight(LIGHT, false)).toBe(LIGHT);
    const night = { ...LIGHT, day: 0 };
    expect(vistaLight(night, true)).toBe(night);
  });

  it('sem o parâmetro na página, o céu devolve a luz de sempre', () => {
    const args = [
      { x: 0.2, y: 0.9, z: 0.1, altitudeDeg: 60 },
      { x: 0, y: -1, z: 0, altitudeDeg: -30 },
      0.5,
      { cloudLow: 0, cloudMid: 0 },
    ] as unknown as Parameters<typeof realSkyLight>;
    expect(skyLightState(...args)).toEqual(realSkyLight(...args));
  });
});

describe('paleta da vista', () => {
  it('tem uma cor por célula do atlas, na mesma ordem', () => {
    expect(VISTA_LEAVES.length).toBeGreaterThan(horizonData.pineCell);
    expect(VISTA_LEAF_GLSL.light.split('vec3(')).toHaveLength(VISTA_LEAVES.length + 1);
  });

  it('a árvore de perto usa a mesma cor da de longe', () => {
    const [key, palette] = Object.entries(STYLIZED_TREE_PALETTES)[0] ?? [];
    if (!key || !palette) throw new Error('paleta vazia');
    expect(vistaTreePalette(key, palette, false)).toBe(palette);
    const leaf = VISTA_LEAVES.find((row) => row.key === key);
    expect(vistaTreePalette(key, palette, true).light).toEqual(leaf?.light ?? palette.light);
  });
});

describe('altura do vale', () => {
  it('usa a média em volta, sem passar do chão debaixo do herói', () => {
    expect(valleyFloorAt(() => 400, 0, 0)).toBe(400);
    expect(valleyFloorAt(({ x, z }) => (x === 0 && z === 0 ? 50 : 900), 0, 0)).toBe(50);
    expect(valleyFloorAt(() => -30, 0, 0)).toBe(0);
  });

  it('só entrega a altura ao ar quando a vista está ligada', () => {
    const layout = getWorldMapLayout('atlas');
    const uniforms = { inAway: [0.1, 0.2, 0.3, 0] } as unknown as AtmosphereFogUniforms;
    const eye = { x: -95_000, z: -23_000 };
    expect(createVistaAir(layout, false)(eye, uniforms)).toBe(uniforms);
    const air = createVistaAir(layout, true);
    const first = air(eye, uniforms).inAway[3];
    expect(first).toBeGreaterThan(VALLEY_FLOOR.SNAP_M);
    expect(air(eye, uniforms).inAway[3]).toBeCloseTo(first);
  });
});

describe('chão da vista', () => {
  it('só entra no material com a vista ligada', () => {
    const scene = new Scene(new NullEngine());
    const plain = new StandardMaterial('a', scene);
    const painted = new StandardMaterial('b', scene);
    attachVistaGround(plain, false);
    attachVistaGround(painted, true);
    expect(plain.pluginManager?.getPlugin('VistaGround') ?? null).toBeNull();
    const plugin = painted.pluginManager?.getPlugin('VistaGround');
    const samplers: string[] = [];
    plugin?.getSamplers(samplers);
    expect(samplers).toEqual(['vistaShadeMap']);
    scene.dispose();
  });
});
