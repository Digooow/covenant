import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Scene } from '@babylonjs/core/scene';
import { dimNatureGlow, markNatureGlow } from './world-night-glow.model';

describe('Night glow model', () => {
  it('dims the day glow of kit plants by the sky light and keeps unmarked materials as they are', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const plant = new PBRMaterial('planta', scene);
    const other = new PBRMaterial('outro', scene);
    other.emissiveColor = new Color3(0.5, 0.5, 0.5);
    markNatureGlow(plant, new Color3(0.35, 0.35, 0.35));
    dimNatureGlow(plant, new Color3(0.1, 0.12, 0.2));
    dimNatureGlow(other, new Color3(0.1, 0.12, 0.2));
    expect(plant.emissiveColor.r).toBeCloseTo(0.035);
    expect(plant.emissiveColor.b).toBeCloseTo(0.07);
    expect(other.emissiveColor.r).toBe(0.5);
    dimNatureGlow(plant, new Color3(1, 1, 1));
    expect(plant.emissiveColor.g).toBeCloseTo(0.35);

    plant.freeze();
    dimNatureGlow(plant, new Color3(1, 1, 1));
    expect(plant.isFrozen).toBe(true);
    dimNatureGlow(plant, new Color3(0.2, 0.2, 0.2));
    expect(plant.isFrozen).toBe(false);
    expect(plant.emissiveColor.r).toBeCloseTo(0.07);
    scene.dispose();
    engine.dispose();
  });
});
