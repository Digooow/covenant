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

  it('crosses two standing photos of the plant and lays one seen from above, in 6 triangles', () => {
    const card = { cells: [0, 1, 2], halfRatio: 0.6 };
    const geometry = plantCardGeometry(card, 1);
    expect(geometry.indices).toHaveLength(18);
    const ys = (geometry.positions ?? []).filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBeCloseTo(1.2);
    // A foto de cima fica deitada no meio da planta, do tamanho da pegada do cartaz.
    expect(ys.slice(8)).toEqual([0.55, 0.55, 0.55, 0.55]);
    const normalYs = (geometry.normals ?? []).filter((_, i) => i % 3 === 1);
    // Um pouco para cima, para a luz média do cartaz bater com a do tufo 3D.
    expect(normalYs.every((y) => y > 0.15 && y < 0.25)).toBe(true);
    const us = (geometry.uvs ?? []).filter((_, i) => i % 2 === 0);
    const inner = (cardsData.tilePx - cardsData.gutterPx * 2) / (cardsData.cols * cardsData.tilePx);
    expect(Math.max(...us.slice(0, 4)) - Math.min(...us.slice(0, 4))).toBeCloseTo(inner);
  });

  it('builds hidden templates that share one alpha-tested material per ground tone', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const dressed: PBRMaterial[] = [];
    const templates = createPlantCardTemplates(scene, plantCardModels(), (m) => dressed.push(m));
    const meshes = [...templates.values()];
    expect(meshes).toHaveLength(plantCardModels().size);
    const tones = new Set([...plantCardModels()].map((model) => model.ground)).size;
    expect(tones).toBeLessThanOrEqual(3);
    expect(dressed).toHaveLength(tones);
    expect(new Set(meshes.map((mesh) => mesh.material)).size).toBe(tones);
    expect(meshes.every((mesh) => !mesh.isVisible && mesh.getTotalIndices() === 18)).toBe(true);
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
