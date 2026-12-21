import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Scene } from '@babylonjs/core/scene';
import {
  DEFAULT_WORLD_MAP_ID,
  getWorldMapLayout,
  windBaseAt,
  windResponse,
} from '@covenant/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  GRASS_WIND,
  GRASS_WIND_GLSL,
  applyGrassWind,
  setGrassActors,
  stepGrassWind,
} from './world-wind.model';

function materialSpy() {
  return { setVector4: vi.fn(), setArray4: vi.fn(), setVector2: vi.fn() };
}

describe('world-wind.model', () => {
  it('dobra a ponta da grama na direção do vento, na medida da resposta f(w)', () => {
    const scene = new Scene(new NullEngine());
    const nowMs = 1_766_240_000_000;
    stepGrassWind(scene, nowMs);
    const material = materialSpy();
    applyGrassWind(scene, material as unknown as ShaderMaterial);
    const wind = windBaseAt(getWorldMapLayout(DEFAULT_WORLD_MAP_ID).terrainSeed, nowMs / 1000);
    const bend = material.setVector2.mock.calls[0]?.[1] as { x: number; y: number };
    const expected = GRASS_WIND.MAX_TIP_BEND_M * windResponse(wind.speedMps);
    expect(Math.hypot(bend.x, bend.y)).toBeCloseTo(expected, 6);
    scene.dispose();
  });

  it('guarda até 8 atores e zera os que saíram', () => {
    const scene = new Scene(new NullEngine());
    const crowd = Array.from({ length: 12 }, (_, i) => ({ x: i, y: 0, z: -i }));
    setGrassActors(scene, crowd);
    setGrassActors(scene, crowd.slice(0, 2));
    const material = materialSpy();
    applyGrassWind(scene, material as unknown as ShaderMaterial);
    const actors = material.setArray4.mock.calls[0]?.[1] as number[];
    expect(actors).toHaveLength(GRASS_WIND.ACTOR_SLOTS * 4);
    expect(actors.slice(4, 8)).toEqual([1, -1, GRASS_WIND.ACTOR_RADIUS_M, 0]);
    expect(actors.slice(8)).toEqual(Array.from({ length: 24 }, () => 0));
    scene.dispose();
  });

  it('o shader declara um ator por vaga e move a grama só na direção do vento', () => {
    expect(GRASS_WIND_GLSL).toContain(`grassActors[${GRASS_WIND.ACTOR_SLOTS}]`);
    expect(GRASS_WIND_GLSL).toMatch(/vec2 wind = windBend \* \(1\.0 \+ windGust\.w \* gust\);/);
    expect(GRASS_WIND_GLSL).not.toMatch(/\btime\b|sin\(/);
  });
});
