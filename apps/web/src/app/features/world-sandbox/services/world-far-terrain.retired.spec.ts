import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { describe, expect, it, vi } from 'vitest';
import { RetiredFarTiles } from './world-far-terrain.retired';

function tile(cx: number, cz: number) {
  const mesh = { dispose: vi.fn() } as unknown as Mesh;
  return {
    key: { cx, cz },
    mesh,
    impostorMesh: null,
    disposed: () => vi.mocked(mesh.dispose).mock.calls.length,
  };
}

describe('RetiredFarTiles', () => {
  it('frees only the tiles inside the outer tile that just got its mesh', () => {
    const retired = new RetiredFarTiles(() => 0);
    const inside = tile(4, 1);
    const outside = tile(8, 1);
    retired.add(inside);
    retired.add(outside);
    // Tiles de 4 pedaços; o tile de fora tem 16: (4,1) fica no tile de fora (1,0), (8,1) no (2,0).
    retired.releaseWithin({ cx: 1, cz: 0 }, 16, 4);
    expect(inside.disposed()).toBe(1);
    expect(outside.disposed()).toBe(0);
    expect(retired.size).toBe(1);
  });

  it('frees tiles that waited too long and keeps at most a small number', () => {
    let now = 0;
    const retired = new RetiredFarTiles(() => now);
    const old = tile(0, 0);
    retired.add(old);
    now = 2000;
    retired.releaseExpired();
    expect(old.disposed()).toBe(0);
    now = 3500;
    retired.releaseExpired();
    expect(old.disposed()).toBe(1);
    for (let i = 0; i < 40; i += 1) retired.add(tile(i, 9));
    expect(retired.size).toBe(24);
  });
});
