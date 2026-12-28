import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { describe, expect, it, vi } from 'vitest';
import { NATURE_KIT_CATALOG, type NatureModel } from '../services/world-nature-kit.catalog';
import type { NatureKit } from '../services/world-nature-kit.util';
import { type NatureLoaders, loadGpuNatureKit } from './gpu-nature-levels';

const SCENE = {} as Scene;
const KIT = { meioMaxRing: 1 } as unknown as NatureKit;

function setup(template: (model: NatureModel, file: string) => Mesh) {
  const load: NatureLoaders = {
    kit: vi.fn(() => Promise.resolve(KIT)),
    template: vi.fn((_scene, model, [file]) => Promise.resolve().then(() => template(model, file))),
  };
  return load;
}

const mesh = (name: string) =>
  ({ name, subMeshes: [], isDisposed: () => false, dispose: vi.fn() }) as unknown as Mesh;

describe('loadGpuNatureKit', () => {
  it('árvore ganha a leve e a de longe; pedra não muda', async () => {
    const load = setup((model, file) => mesh(`${model.file}-${file}`));
    const kit = await loadGpuNatureKit(SCENE, 'ultra', load);
    const [tree] = NATURE_KIT_CATALOG.tree;
    const [rock] = NATURE_KIT_CATALOG.rock;
    if (!tree || !rock) throw new Error('catálogo vazio');
    expect(kit.extraLevels?.get(tree)?.map((level) => level.name)).toEqual([
      `${tree.file}-lite`,
      `${tree.file}-far`,
    ]);
    expect(kit.extraLevels?.get(rock) ?? []).toHaveLength(rock.tiered ? 2 : 0);
    expect(kit.meioMaxRing).toBe(1);
  });

  it('se um arquivo falha, solta os que já tinham chegado', async () => {
    const loaded: Mesh[] = [];
    const [tree] = NATURE_KIT_CATALOG.tree;
    const load = setup((model, file) => {
      if (model === tree && file === 'far') throw new Error('sem arquivo');
      const created = mesh(file);
      loaded.push(created);
      return created;
    });
    await expect(loadGpuNatureKit(SCENE, 'ultra', load)).rejects.toThrow('sem arquivo');
    expect(loaded.length).toBeGreaterThan(0);
    for (const created of loaded) expect(created.dispose).toHaveBeenCalled();
  });
});
