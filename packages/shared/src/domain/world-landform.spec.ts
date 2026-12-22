import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import { LANDFORMS, type LandformKind, sampleLandform } from './world-landform';
import { sampleMacroHeight } from './world-macro-relief';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import { sampleNaturalHeight, worldSpawnSite } from './world-terrain-field';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);
const GRID = 70;
const FORMS = Array.from({ length: GRID * GRID }, (_, index) =>
  sampleLandform(layout, {
    x: ((index % GRID) / GRID - 0.5) * period.x,
    z: (Math.floor(index / GRID) / GRID - 0.5) * period.z,
  }),
);

describe('world-landform (forma do terreno antes do bioma)', () => {
  it('finds the main landforms somewhere on the planet', () => {
    const found = new Set<LandformKind>(FORMS.map((form) => form.kind));
    for (const kind of ['mar', 'costa', 'planicie', 'serra', 'planalto', 'vale'] as const) {
      expect(found.has(kind)).toBe(true);
    }
    for (const kind of found) expect(LANDFORMS).toContain(kind);
  });

  it('puts the mountain ranges above the plains and makes them steeper', () => {
    const mean = (kind: LandformKind, pick: (form: (typeof FORMS)[number]) => number) => {
      const list = FORMS.filter((form) => form.kind === kind).map(pick);
      return list.reduce((sum, value) => sum + value, 0) / list.length;
    };
    expect(mean('serra', (form) => form.heightM)).toBeGreaterThan(
      mean('planicie', (form) => form.heightM) + 150,
    );
    expect(mean('serra', (form) => form.slope)).toBeGreaterThan(
      mean('planicie', (form) => form.slope),
    );
  });

  it('reads the height before the biome details, starting from land and sea', () => {
    const center = worldSpawnSite(layout).center;
    expect(sampleMacroHeight(layout, center)).toBe(sampleNaturalHeight(layout, center));
    expect(sampleLandform(layout, center).kind).not.toBe('serra');
  });
});
