import {
  DEFAULT_WORLD_MAP_ID,
  describeAtlasTerrain,
  getWorldMapLayout,
  hexCenter,
} from '@covenant/shared';
import {
  FREE_FLIGHT,
  findNearestBiome,
  freeFlightVelocity,
  hexIndexOf,
  hexTeleportTarget,
  isWorldBiome,
  stepSpeedMultiplier,
} from './world-free-flight.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

describe('world-free-flight.model', () => {
  it('dobra e divide o multiplicador de velocidade dentro dos limites', () => {
    expect(stepSpeedMultiplier(1, 1)).toBe(2);
    expect(stepSpeedMultiplier(4, -1)).toBe(2);
    expect(stepSpeedMultiplier(1, -1)).toBe(FREE_FLIGHT.MIN_SPEED_MULTIPLIER);
    expect(stepSpeedMultiplier(FREE_FLIGHT.MAX_SPEED_MULTIPLIER, 1)).toBe(
      FREE_FLIGHT.MAX_SPEED_MULTIPLIER,
    );
  });

  it('fica parado sem eixo e voa relativo à câmera, com subida e multiplicador', () => {
    expect(freeFlightVelocity({ forward: 0, right: 0 }, 0, 0, 1)).toEqual({ x: 0, y: 0, z: 0 });

    const forward = freeFlightVelocity({ forward: 1, right: 0 }, 0, 0, 2);
    expect(forward.x).toBeCloseTo(0);
    expect(forward.z).toBeCloseTo(FREE_FLIGHT.BASE_SPEED_MPS * 2);

    const up = freeFlightVelocity({ forward: 0, right: 0 }, 1, 0, 1);
    expect(up.y).toBeCloseTo(FREE_FLIGHT.BASE_SPEED_MPS);

    const turned = freeFlightVelocity({ forward: 1, right: 0 }, 0, Math.PI / 2, 1);
    expect(turned.x).toBeCloseTo(FREE_FLIGHT.BASE_SPEED_MPS);
    expect(turned.z).toBeCloseTo(0);
  });

  it('não acelera na diagonal: a velocidade total respeita o multiplicador', () => {
    const diagonal = freeFlightVelocity({ forward: 1, right: 1 }, 1, 0.3, 1);
    expect(Math.hypot(diagonal.x, diagonal.y, diagonal.z)).toBeCloseTo(FREE_FLIGHT.BASE_SPEED_MPS);
  });

  it('converte hexágono em ponto central, dá a volta no mapa e faz o caminho inverso', () => {
    expect(hexTeleportTarget(layout, 10, 12)).toEqual(hexCenter(layout.hexRadiusM, 10, 12));
    expect(hexTeleportTarget(layout, 10 + layout.columns, 12 - layout.rows)).toEqual(
      hexCenter(layout.hexRadiusM, 10, 12),
    );
    expect(hexIndexOf(layout, hexCenter(layout.hexRadiusM, -40, 33))).toEqual({
      col: -40,
      row: 33,
    });
  });

  it('reconhece só os biomas do catálogo', () => {
    expect(isWorldBiome('floresta')).toBe(true);
    expect(isWorldBiome('lava')).toBe(false);
  });

  it('acha o bioma na própria posição e também longe dela', () => {
    const origin = { x: 1_200, z: -900 };
    const here = describeAtlasTerrain(layout, origin);
    if (here.kind === 'land') {
      expect(findNearestBiome(layout, origin, here.biome)).toEqual(origin);
    }
    const far = { x: -3_000, z: 2_500 };
    const farTerrain = describeAtlasTerrain(layout, far);
    expect(farTerrain.kind).toBe('land');
    if (farTerrain.kind !== 'land') return;
    const found = findNearestBiome(layout, origin, farTerrain.biome, 480);
    expect(found).not.toBeNull();
    if (!found) return;
    const foundTerrain = describeAtlasTerrain(layout, found);
    expect(foundTerrain).toEqual({ kind: 'land', biome: farTerrain.biome });
  });
});
