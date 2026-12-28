import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Scene } from '@babylonjs/core/scene';
import { NOISE_SAMPLER, groundToneGlsl } from './world-ground-tone';
import { groundToneToWgsl } from './world-ground-tone-wgsl.util';
import { dimNatureGlow, markNatureGlow, natureGlowShare } from './world-night-glow.model';
import { NATURE_KIT_CATALOG } from './world-nature-kit.catalog';
import { PLANT_CARD_KINDS } from './world-plant-cards.view';
import {
  type PlantGroundTonePlugin,
  attachPlantGroundTone,
} from './world-plant-ground-tone.plugin';

describe('plants in the ground tone', () => {
  it('covers every small plant that has a far card, golden over the wheat field', () => {
    for (const kind of PLANT_CARD_KINDS) {
      for (const model of NATURE_KIT_CATALOG[kind]) expect(model.ground).toBeDefined();
    }
    expect(NATURE_KIT_CATALOG.tallGrass.every(({ ground }) => (ground?.dry ?? 0) > 0.5)).toBe(true);
    expect(NATURE_KIT_CATALOG.grass.every(({ ground }) => (ground?.dry ?? 1) < 0.1)).toBe(true);
  });

  it('writes the same ground tone for WebGL2 and WebGPU', () => {
    const wgsl = groundToneToWgsl(groundToneGlsl('#467a2d', '#86b446'), [NOISE_SAMPLER]);
    expect(wgsl).toContain('fn groundToneAt(pIn: vec2f, dryIn: f32, distIn: f32) -> vec3f {');
    expect(wgsl).toContain(`textureSampleLevel(${NOISE_SAMPLER}, ${NOISE_SAMPLER}Sampler, `);
    expect(wgsl).not.toMatch(/\b(float|vec[234])[ (]|\?|uniform sampler2D|__/);
    expect(wgsl.split('{')).toHaveLength(wgsl.split('}').length);
  });

  it('takes the light of the sky, so the plant gets as dark as the ground at night', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const material = new PBRMaterial('trigo', scene);
    markNatureGlow(material, new Color3(0.35, 0.28, 0.14));
    dimNatureGlow(material, new Color3(0.1, 0.12, 0.2));
    const share = natureGlowShare(material);
    expect([share.r, share.g, share.b].map((v) => Number(v.toFixed(3)))).toEqual([0.1, 0.12, 0.2]);
    attachPlantGroundTone(material, { dry: 0.84, blend: 0.9 });
    const plugin = material.pluginManager?.getPlugin<PlantGroundTonePlugin>('PlantGroundTone');
    expect(plugin?.look.dry).toBeCloseTo(0.84);
    for (const language of [ShaderLanguage.GLSL, ShaderLanguage.WGSL]) {
      expect(plugin?.isCompatible(language)).toBe(true);
      const code = plugin?.getCustomCode('fragment', language) ?? {};
      expect(code['CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR']).toContain('groundToneAt(');
      expect(code['CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR']).toContain('meadowLight(');
      // De perto, à noite, o trigo não passa da luz do céu.
      expect(code['CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR']).toContain('min(finalColor.rgb, plantGlow)');
    }
    scene.dispose();
    engine.dispose();
  });
});
