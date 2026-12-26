import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import * as shared from '../packages/shared/dist/index.mjs';
import { bakeWorldHydrology, parseBakeHydrologyArgs } from './bake-world-hydrology.mjs';

function createTestDeps(overrides = {}) {
  return {
    layout: shared.getWorldMapLayout(shared.DEFAULT_WORLD_MAP_ID),
    sampleNaturalHeight: shared.sampleNaturalHeight,
    computeHydrologyGrid: shared.computeHydrologyGrid,
    verifyAllLandDrainsToWater: shared.verifyAllLandDrainsToWater,
    encodeHydrologyBinary: (grid) => {
      const buf = new Uint8Array(36 + grid.originalHeights.length * 4);
      buf.set([0x43, 0x4f, 0x56, 0x48], 0);
      return buf;
    },
    ...overrides,
  };
}

describe('bake-world-hydrology CLI', () => {
  it('parses CLI flags and enforces numeric bounds', () => {
    const parsed = parseBakeHydrologyArgs([
      '--grid=16',
      '--step=64',
      '--centerX=-100',
      '--centerZ=250',
      '--dry-run',
    ]);
    assert.deepEqual(parsed, {
      grid: 16,
      stepM: 64,
      centerX: -100,
      centerZ: 250,
      dryRun: true,
      out: null,
    });

    assert.throws(() => parseBakeHydrologyArgs(['--grid=0']), RangeError);
    assert.throws(() => parseBakeHydrologyArgs(['--step=-10']), RangeError);
    assert.throws(() => parseBakeHydrologyArgs(['--centerX=NaN']), RangeError);
  });

  it('runs dry-run without writing output and returns stats JSON shape', () => {
    const stats = bakeWorldHydrology(
      { grid: 16, stepM: 32, centerX: 0, centerZ: 0, dryRun: true, out: null },
      createTestDeps(),
    );

    assert.equal(stats.grid, 16);
    assert.equal(stats.stepM, 32);
    assert.equal(stats.originX, -256);
    assert.equal(stats.originZ, -256);
    assert.equal(stats.dryRun, true);
    assert.equal(stats.out, null);
    assert.ok(stats.bytes > 36);
    assert.equal(typeof stats.rivers, 'number');
    assert.equal(typeof stats.springs, 'number');
    assert.equal(typeof stats.lakes, 'number');
    assert.equal(typeof stats.waterfalls, 'number');
  });

  it('writes binary output when dryRun is false and rejects invalid drainage', () => {
    const dir = mkdtempSync(join(tmpdir(), 'covenant-hydro-bake-'));
    try {
      const outPath = join(dir, 'nested', 'hydro.covh');
      const stats = bakeWorldHydrology(
        {
          grid: 12,
          stepM: 32,
          centerX: 0,
          centerZ: 0,
          dryRun: false,
          out: outPath,
        },
        createTestDeps(),
      );
      const written = readFileSync(outPath);
      assert.equal(written.byteLength, stats.bytes);
      assert.deepEqual([...written.subarray(0, 4)], [0x43, 0x4f, 0x56, 0x48]);

      assert.throws(
        () =>
          bakeWorldHydrology(
            {
              grid: 8,
              stepM: 32,
              centerX: 0,
              centerZ: 0,
              dryRun: true,
              out: null,
            },
            createTestDeps({ verifyAllLandDrainsToWater: () => false }),
          ),
        /Validação hidrológica falhou/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses built @covenant/shared encoder when re-exported from index', (t) => {
    if (typeof shared.encodeHydrologyBinary !== 'function') {
      t.skip('encodeHydrologyBinary ainda não reexportado em @covenant/shared/src/index.ts');
      return;
    }
    const stats = bakeWorldHydrology({
      grid: 12,
      stepM: 32,
      centerX: 0,
      centerZ: 0,
      dryRun: true,
      out: null,
    });
    assert.ok(stats.bytes > 36);
  });
});
