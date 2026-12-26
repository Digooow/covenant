import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { NATURE_KIT_CATALOG } from './world-nature-kit.catalog';
import {
  PLANT_CARD_KINDS,
  createPlantCardTemplates,
  plantCardGeometry,
  plantCardModels,
} from './world-plant-cards.view';
import cardsData from './world-plant-cards.data.json';

describe('world-plant-cards.view', () => {
  it('has a baked card for every small plant model of the card kinds', () => {
    const models = plantCardModels();
    for (const kind of PLANT_CARD_KINDS) {
      for (const model of NATURE_KIT_CATALOG[kind]) expect(models.has(model)).toBe(true);
    }
    expect(NATURE_KIT_CATALOG.tree.some((model) => models.has(model))).toBe(false);
  });

  it('crosses two photos of the plant, standing on the ground, in 4 triangles', () => {
    const card = { cells: [0, 1], halfRatio: 0.6 };
    const geometry = plantCardGeometry(card, 1);
    expect(geometry.indices).toHaveLength(12);
    const ys = (geometry.positions ?? []).filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBeCloseTo(1.2);
    const normalYs = (geometry.normals ?? []).filter((_, i) => i % 3 === 1);
    expect(normalYs.every((y) => y === 1)).toBe(true);
    const us = (geometry.uvs ?? []).filter((_, i) => i % 2 === 0);
    const inner = (cardsData.tilePx - cardsData.gutterPx * 2) / (cardsData.cols * cardsData.tilePx);
    expect(Math.max(...us.slice(0, 4)) - Math.min(...us.slice(0, 4))).toBeCloseTo(inner);
  });

  it('builds hidden templates that share one alpha-tested material', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const dressed: PBRMaterial[] = [];
    const templates = createPlantCardTemplates(scene, plantCardModels(), (m) => dressed.push(m));
    const meshes = [...templates.values()];
    expect(meshes).toHaveLength(plantCardModels().size);
    expect(dressed).toHaveLength(1);
    expect(new Set(meshes.map((mesh) => mesh.material)).size).toBe(1);
    expect(meshes.every((mesh) => !mesh.isVisible && mesh.getTotalIndices() === 12)).toBe(true);
    const alpha = dressed[0]?.pluginManager?.getPlugin('PlantCardAlpha');
    const code = alpha?.getCustomCode('fragment')?.['CUSTOM_FRAGMENT_MAIN_BEGIN'] ?? '';
    expect(code).toContain('plantCardMip * 0.08');
    expect(code).toContain('< 0.5) discard');
    expect(alpha?.isCompatible(ShaderLanguage.WGSL)).toBe(true);
    const wgslCode =
      alpha?.getCustomCode('fragment', ShaderLanguage.WGSL)?.['CUSTOM_FRAGMENT_MAIN_BEGIN'] ?? '';
    expect(wgslCode).toContain('textureSample(albedoSampler, albedoSamplerSampler');
    expect(wgslCode).toContain('dpdx(');
    expect(wgslCode).toContain('dpdy(');
    expect(wgslCode).toContain('discard;');
    scene.dispose();
    engine.dispose();
  });
});
