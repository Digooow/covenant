import { describe, expect, it } from 'vitest';
import {
  BLUEPRINT_IDS,
  type BlueprintId,
  type CanPlaceBlueprintInput,
  WORLD_BLUEPRINT_CATALOG,
  WORLD_BUILDING,
  canDemolishPlacement,
  canPlaceBlueprint,
  cropGrowthProgress,
  isBlueprintId,
  snapPlacementPosition,
} from './world-building-rules';
import { hexAt, hexCenter } from './world-hex-grid';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';

const LAYOUT = getWorldMapLayout('atlas');
const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';

function basePlaceInput(overrides: Partial<CanPlaceBlueprintInput> = {}): CanPlaceBlueprintInput {
  return {
    layout: LAYOUT,
    mode: 'player',
    role: 'PLAYER',
    actorAccountId: OWNER_ID,
    blueprintId: 'casa_basica',
    position: { x: 10, y: 2, z: 10 },
    playerPosition: { x: 5, y: 2, z: 8 },
    biome: 'campo',
    slopeDeg: 5,
    existingStructures: [],
    actors: [],
    inventory: {
      tabua: 20,
      pedra: 20,
      corda: 10,
      argila: 10,
      lingote_ferro: 10,
      lingote_bronze: 5,
      fibra_capim: 10,
      semente_erva: 5,
    },
    ...overrides,
  };
}

describe('world-building-rules', () => {
  it('exposes expected blueprint catalog entries and categories', () => {
    expect(BLUEPRINT_IDS).toHaveLength(11);
    expect(WORLD_BLUEPRINT_CATALOG.pedra_cenica.creatorOnly).toBe(true);
    expect(WORLD_BLUEPRINT_CATALOG.ruina_arco.creatorOnly).toBe(true);
    expect(WORLD_BLUEPRINT_CATALOG.estrada_pedra.creatorOnly).toBe(true);
    expect(WORLD_BLUEPRINT_CATALOG.trigo_alvor.category).toBe('crop');
    expect(WORLD_BLUEPRINT_CATALOG.erva_sombra.growthDurationMs).toBeGreaterThan(0);
    expect(WORLD_BLUEPRINT_CATALOG.marco_fundador.category).toBe('settlement');
    expect(WORLD_BLUEPRINT_CATALOG.casa_basica.creatorOnly).toBe(false);
    expect(isBlueprintId('casa_basica')).toBe(true);
    expect(isBlueprintId('unknown_item')).toBe(false);
  });

  it('snaps placement coordinates for hex, subhex and free modes', () => {
    const raw = { x: 3.1, y: 4.5, z: 2.2 };
    const hexSnapped = snapPlacementPosition(LAYOUT, raw, 'hex');
    const hexCell = hexAt(LAYOUT.hexRadiusM, raw.x, raw.z);
    const expectedHex = hexCenter(LAYOUT.hexRadiusM, hexCell.col, hexCell.row);
    expect(hexSnapped.x).toBeCloseTo(expectedHex.x, 6);
    expect(hexSnapped.z).toBeCloseTo(expectedHex.z, 6);
    expect(hexSnapped.y).toBe(4.5);

    const subRadius = LAYOUT.hexRadiusM / WORLD_BUILDING.SUBHEX_DIVISIONS;
    const subSnapped = snapPlacementPosition(LAYOUT, raw, 'subhex');
    const subCell = hexAt(subRadius, raw.x, raw.z);
    const expectedSub = hexCenter(subRadius, subCell.col, subCell.row);
    expect(subSnapped.x).toBeCloseTo(expectedSub.x, 6);
    expect(subSnapped.z).toBeCloseTo(expectedSub.z, 6);

    const period = worldPeriod(LAYOUT);
    const wrapped = snapPlacementPosition(
      LAYOUT,
      { x: period.x + 12, y: 1, z: -period.z + 3 },
      'free',
    );
    expect(wrapped.x).toBeCloseTo(12, 6);
    expect(wrapped.z).toBeCloseTo(3, 6);
  });

  it('enforces creator mode authorization and bypasses costs/collisions for admins', () => {
    expect(
      canPlaceBlueprint(
        basePlaceInput({ mode: 'creator', role: 'PLAYER', blueprintId: 'pedra_cenica' }),
      ),
    ).toEqual({ allowed: false, reason: 'unauthorized_creator_mode' });

    expect(
      canPlaceBlueprint(
        basePlaceInput({
          mode: 'creator',
          role: 'ADMIN',
          blueprintId: 'ruina_arco',
          inventory: {},
          slopeDeg: 75,
          playerPosition: { x: 500, y: 2, z: 500 },
          actors: [{ x: 10, z: 10, radiusM: 1 }],
        }),
      ),
    ).toEqual({ allowed: true });

    expect(
      canPlaceBlueprint(
        basePlaceInput({
          mode: 'creator',
          role: 'ADMIN',
          blueprintId: 'pedra_cenica',
          position: { x: 10, y: 50_000, z: 10 },
        }),
      ),
    ).toEqual({ allowed: false, reason: 'out_of_bounds' });
  });

  it('rejects invalid player placements across every validation rule', () => {
    expect(
      canPlaceBlueprint(basePlaceInput({ blueprintId: 'inexistente' as BlueprintId })),
    ).toEqual({ allowed: false, reason: 'unknown_blueprint' });

    expect(canPlaceBlueprint(basePlaceInput({ blueprintId: 'estrada_pedra' }))).toEqual({
      allowed: false,
      reason: 'creator_only_blueprint',
    });

    expect(canPlaceBlueprint(basePlaceInput({ position: { x: 50, y: 2, z: 50 } }))).toEqual({
      allowed: false,
      reason: 'too_far',
    });

    expect(
      canPlaceBlueprint(basePlaceInput({ blueprintId: 'trigo_alvor', biome: 'deserto' })),
    ).toEqual({ allowed: false, reason: 'incompatible_biome' });

    expect(canPlaceBlueprint(basePlaceInput({ slopeDeg: 25 }))).toEqual({
      allowed: false,
      reason: 'slope_too_steep',
    });

    expect(canPlaceBlueprint(basePlaceInput({ slopeDeg: Number.NaN }))).toEqual({
      allowed: false,
      reason: 'slope_too_steep',
    });

    expect(
      canPlaceBlueprint(
        basePlaceInput({
          existingStructures: [{ id: 's1', x: 12, z: 10, radiusM: 3 }],
        }),
      ),
    ).toEqual({ allowed: false, reason: 'collision_structure' });

    expect(
      canPlaceBlueprint(
        basePlaceInput({
          existingStructures: [{ id: 's1', x: 12, z: 10, radiusM: 3 }],
          ignoreStructureId: 's1',
        }),
      ),
    ).toEqual({ allowed: true });

    expect(canPlaceBlueprint(basePlaceInput({ actors: [{ x: 11, z: 10, radiusM: 0.6 }] }))).toEqual(
      { allowed: false, reason: 'collision_actor' },
    );

    expect(canPlaceBlueprint(basePlaceInput({ inventory: { tabua: 1, pedra: 1 } }))).toEqual({
      allowed: false,
      reason: 'insufficient_materials',
    });
  });

  it('checks settlement plot permissions using wrapped planar distances', () => {
    const settlement = { ownerAccountId: OTHER_ID, x: 12, z: 10 };
    expect(
      canPlaceBlueprint(basePlaceInput({ settlements: [settlement], hasPlotPermission: false })),
    ).toEqual({ allowed: false, reason: 'no_plot_permission' });

    expect(
      canPlaceBlueprint(basePlaceInput({ settlements: [settlement], hasPlotPermission: true })),
    ).toEqual({ allowed: true });

    expect(
      canPlaceBlueprint(
        basePlaceInput({
          settlements: [{ ...settlement, trustedAccountIds: [OWNER_ID] }],
        }),
      ),
    ).toEqual({ allowed: true });

    expect(
      canPlaceBlueprint(
        basePlaceInput({
          settlements: [{ ownerAccountId: OWNER_ID, x: 12, z: 10 }],
        }),
      ),
    ).toEqual({ allowed: true });
  });

  it('detects collisions across toroidal map wrap seam', () => {
    const period = worldPeriod(LAYOUT);
    const halfX = period.x / 2;
    expect(
      canPlaceBlueprint(
        basePlaceInput({
          position: { x: halfX - 1, y: 2, z: 0 },
          playerPosition: { x: halfX - 2, y: 2, z: 0 },
          existingStructures: [{ id: 'seam', x: -halfX + 1, z: 0, radiusM: 3 }],
        }),
      ),
    ).toEqual({ allowed: false, reason: 'collision_structure' });
  });

  it('enforces demolition protection for village founder markers', () => {
    const placedAt = 1_000_000;
    expect(
      canDemolishPlacement({
        role: 'PLAYER',
        actorAccountId: OWNER_ID,
        ownerAccountId: OWNER_ID,
        blueprintId: 'marco_fundador',
        placedAtMs: placedAt,
        nowMs: placedAt + WORLD_BUILDING.DEMOLITION_PROTECTION_MS - 1,
      }),
    ).toEqual({ allowed: false, reason: 'demolition_protected' });

    expect(
      canDemolishPlacement({
        role: 'PLAYER',
        actorAccountId: OWNER_ID,
        ownerAccountId: OWNER_ID,
        blueprintId: 'marco_fundador',
        placedAtMs: placedAt,
        nowMs: placedAt + WORLD_BUILDING.DEMOLITION_PROTECTION_MS,
      }),
    ).toEqual({ allowed: true });

    expect(
      canDemolishPlacement({
        role: 'PLAYER',
        actorAccountId: OTHER_ID,
        ownerAccountId: OWNER_ID,
        blueprintId: 'casa_basica',
        placedAtMs: placedAt,
        nowMs: placedAt + 100,
      }),
    ).toEqual({ allowed: false, reason: 'not_owner' });

    expect(
      canDemolishPlacement({
        role: 'ADMIN',
        actorAccountId: OTHER_ID,
        ownerAccountId: OWNER_ID,
        blueprintId: 'marco_fundador',
        placedAtMs: placedAt,
        nowMs: placedAt + 10,
      }),
    ).toEqual({ allowed: true });
  });

  it('clamps crop growth progress and handles edge cases', () => {
    expect(cropGrowthProgress(1000, 500, 1000)).toEqual({ progress: 0, isMature: false });
    expect(cropGrowthProgress(1000, 1500, 1000)).toEqual({ progress: 0.5, isMature: false });
    expect(cropGrowthProgress(1000, 2500, 1000)).toEqual({ progress: 1, isMature: true });
    expect(cropGrowthProgress(1000, 1000, 0)).toEqual({ progress: 1, isMature: true });
    expect(cropGrowthProgress(Number.NaN, 1000, 1000)).toEqual({ progress: 0, isMature: false });
  });
});
