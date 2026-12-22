import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { CARDS_DEFINE } from './world-foliage.material';
import { buildProceduralTreeTemplate, syncCardSeason } from './world-tree-procedural.view';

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

const noTexture = () => null;
const winter = { spring: 0, summer: 0, autumn: 0, winter: 1 };

function cardMaterials(material: unknown): ShaderMaterial[] {
  if (!(material instanceof MultiMaterial)) return [];
  return material.subMaterials.filter(
    (sub): sub is ShaderMaterial => sub instanceof ShaderMaterial,
  );
}

describe('Procedural tree template', () => {
  it('builds a hidden template with bark and leaf-card materials of the right height', () => {
    const { scene, dispose } = createTestScene();
    const spec = { key: 'ipe', variant: 1, heightM: 9, tier: 'ultra', look: null } as const;
    const mesh = buildProceduralTreeTemplate(scene, spec, noTexture);
    expect(mesh.isVisible).toBe(false);
    expect(mesh.isEnabled()).toBe(false);
    expect(mesh.getVerticesData('color')).not.toBeNull();
    mesh.refreshBoundingInfo();
    expect(mesh.getBoundingInfo().boundingBox.maximumWorld.y).toBeCloseTo(9, 3);
    const materials = cardMaterials(mesh.material);
    expect(materials).toHaveLength(2);
    for (const material of materials) {
      expect(material.options.defines).toContain(CARDS_DEFINE);
      expect(material.options.attributes).toContain('color');
    }
    dispose();
  });

  it('follows the real season unless the test look locks the foliage', () => {
    const { scene, dispose } = createTestScene();
    const free = buildProceduralTreeTemplate(
      scene,
      { key: 'carvalho', variant: 0, heightM: 8, tier: 'far', look: null },
      noTexture,
    );
    const locked = buildProceduralTreeTemplate(
      scene,
      { key: 'carvalho', variant: 0, heightM: 8, tier: 'far', look: 'verao' },
      noTexture,
    );
    const seasonOf = (material: ShaderMaterial): Vector4 => {
      const spy = vi.spyOn(material, 'setVector4');
      syncCardSeason(material, winter);
      const call = spy.mock.calls.find(([name]) => name === 'seasonCards');
      return (call?.[1] as Vector4 | undefined) ?? new Vector4(-1, -1, -1, -1);
    };
    const [freeBark] = cardMaterials(free.material);
    const [lockedBark] = cardMaterials(locked.material);
    expect(freeBark && seasonOf(freeBark).x).toBe(0);
    expect(lockedBark && seasonOf(lockedBark).x).toBe(1);
    dispose();
  });
});
