import { describe, expect, it } from 'vitest';
import atmosphere from '../services/world-atmosphere-shaders.data.json';
import grass from '../services/world-grass-shaders.data.json';
import tree from '../services/world-stylized-tree-shaders.data.json';
import terrain from '../services/world-terrain-splat-shaders.data.json';
import vista from './vista-shaders.data.json';
import {
  replaceGlslFunction,
  vistaFogFunctions,
  vistaGrassFragment,
  vistaLeafFragment,
  vistaSkyFragment,
  vistaTerrainShaders,
  withVistaCloudShadow,
} from './vista-shaders';

const count = (lines: readonly string[], text: string): number =>
  lines.join('\n').split(text).length - 1;

function expectBalanced(lines: readonly string[]): void {
  expect(count(lines, '{')).toBe(count(lines, '}'));
  expect(count(lines, '(')).toBe(count(lines, ')'));
}

describe('shaders da vista', () => {
  it('troca só o corpo da função pedida', () => {
    const lines = ['float a() {', '  return 1.0;', '}', 'float b() {', '  return 2.0;', '}'];
    const body = ['float a() {', '  return 9.0;', '}'];
    expect(replaceGlslFunction(lines, 'float a(', body)).toEqual([...body, ...lines.slice(3)]);
    expect(() => replaceGlslFunction(lines, 'float c(', body)).toThrow('float c(');
  });

  it('desligada, devolve os shaders do jogo sem tocar em nada', () => {
    expect(vistaTerrainShaders(terrain)).toBe(terrain);
    expect(vistaFogFunctions(atmosphere.fogFunctions)).toBe(atmosphere.fogFunctions);
    expect(vistaSkyFragment(grass.grassFragment)).toBe(grass.grassFragment);
    expect(vistaLeafFragment(tree.fragment)).toBe(tree.fragment);
    expect(vistaGrassFragment(grass.grassFragment)).toBe(grass.grassFragment);
  });

  it('ligada, encaixa no shader do chão sem repetir função', () => {
    const painted = vistaTerrainShaders(terrain, true);
    const definitions = painted.fragmentDefinitions;
    for (const name of [
      'vec3 terrainCarpetField(',
      'vec3 terrainMountain(',
      'float terrainSnow(',
    ]) {
      expect(definitions.filter((line) => line.startsWith(name))).toHaveLength(1);
    }
    expect(definitions).toEqual(expect.arrayContaining(vista.carpetField));
    expect(painted.fragmentDiffuse).toEqual(expect.arrayContaining(vista.extraDiffuse));
    expect(painted.fragmentDiffuse.at(-1)).toBe(terrain.fragmentDiffuse.at(-1));
    expectBalanced(definitions);
    expectBalanced(painted.fragmentDiffuse);
  });

  it('ligada, a névoa da vista cabe no lugar da névoa do jogo', () => {
    const fog = replaceGlslFunction(atmosphere.fogFunctions, 'void atmoFogTerms(', vista.fogTerms);
    expect(fog.filter((line) => line.startsWith('void atmoFogTerms('))).toHaveLength(1);
    expectBalanced(fog);
  });

  it('ligada, copa e grama de perto recebem a luz da vista', () => {
    const leaf = vistaLeafFragment(tree.fragment, true);
    expect(leaf).toEqual(expect.arrayContaining(vista.leaf));
    expectBalanced(leaf);
    const blades = vistaGrassFragment(grass.grassFragment, true);
    expect(blades).toContain('uniform vec4 vistaShadeWindow;');
    expect(blades.join('\n')).toContain('treeShade);');
    expectBalanced(blades);
  });

  it('avisa quando o shader do jogo mudou e o encaixe não existe mais', () => {
    expect(() => vistaLeafFragment(['void main(void) {', '}'], true)).toThrow('copa');
    expect(() => vistaGrassFragment(['void main(void) {', '}'], true)).toThrow('grama');
  });

  it('preenche o ruído e a sombra de nuvem', () => {
    const glsl = withVistaCloudShadow('__NOISE_VALUE_GLSL__\n__CLOUD_SHADOW_GLSL__', 'RUIDO');
    expect(glsl.startsWith('RUIDO\n')).toBe(true);
    expect(glsl).toContain('float terrainCloudShadow(');
  });
});
