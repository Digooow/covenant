import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { SHELL_DEFINE, createPaintedFoliageMaterial } from './world-foliage.material';
import { LEAF_SHELL_SUFFIX } from './world-leaf-shell.model';
import { attachLeafShell } from './world-leaf-shell.view';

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

/** Árvore de teste: uma caixa alta com o material pintado e a textura do "modelo". */
function paintedBox(scene: Scene, texture: Texture): Mesh {
  const box = CreateBox('arvore-teste', { width: 6, height: 12, depth: 6 }, scene);
  box.position.y = 6;
  box.bakeCurrentTransformIntoVertices();
  box.material = createPaintedFoliageMaterial(scene, 'arvore-teste', texture, 12);
  return box;
}

describe('world-leaf-shell.view', () => {
  it('merges leaf cards into a tree with a crown, tinted by the model texture', () => {
    const { scene, dispose } = createTestScene();
    const texture = new Texture(null, scene);
    const atlas = new Texture(null, scene);
    const template = paintedBox(scene, texture);
    const leafy = attachLeafShell(
      scene,
      template,
      ['env_arvore_jacaranda-a', 'ultra', 12],
      () => atlas,
    );
    expect(leafy).not.toBe(template);
    expect(template.isDisposed()).toBe(true);
    expect(leafy.getVerticesData('uv2')).not.toBeNull();
    expect(leafy.material).toBeInstanceOf(MultiMaterial);
    const subs = (leafy.material as MultiMaterial).subMaterials;
    const shell = subs.find((sub) => sub?.name.endsWith(LEAF_SHELL_SUFFIX));
    expect(shell).toBeInstanceOf(ShaderMaterial);
    const options = (shell as ShaderMaterial).options;
    expect(options.defines).toContain(SHELL_DEFINE);
    expect(options.attributes).toContain('uv2');
    expect(options.samplers).toContain('tintTexture');
    dispose();
  });

  it('leaves models without a crown spec untouched', () => {
    const { scene, dispose } = createTestScene();
    const template = paintedBox(scene, new Texture(null, scene));
    const same = attachLeafShell(scene, template, ['env_planta_campo-tufo-capim', 'ultra', 12]);
    expect(same).toBe(template);
    expect(template.isDisposed()).toBe(false);
    dispose();
  });
});
