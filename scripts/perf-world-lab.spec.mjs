import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PERF_LAB_PROFILES,
  PERF_LAB_PROFILE_IDS,
  compareWithBaseline,
  evaluateProfileAgainstTargets,
  parsePerfLabArgs,
  perMinuteRate,
} from './perf-world-lab.model.mjs';

function mockReport(overrides = {}) {
  return {
    longTasksLastMin: 0,
    snapshot: {
      frames: {
        fpsAvg: 60,
        frameP95Ms: 17,
        frameP99Ms: 19,
        framesOver33Ms: 0,
        framesOver50Ms: 0,
        elapsedSec: 60,
      },
      cpu: { chunkMaxMs: 1.5 },
      memory: { jsHeapUsedMb: 180 },
      ...overrides.snapshot,
    },
    ...overrides,
  };
}

describe('perf-world-lab.model', () => {
  it('parses CLI flags and validates profiles and modes', () => {
    const defaults = parsePerfLabArgs([]);
    assert.deepEqual(defaults.profiles, PERF_LAB_PROFILE_IDS);
    assert.equal(defaults.mode, 'standard');
    assert.equal(defaults.updateBaseline, false);

    const custom = parsePerfLabArgs([
      '--profile=p1,m1',
      '--mode=full',
      '--trace',
      '--update-baseline',
      '--fail-on-regression',
      '--software-gpu',
    ]);
    assert.deepEqual(custom.profiles, ['P1', 'M1']);
    assert.equal(custom.mode, 'full');
    assert.equal(custom.trace, true);
    assert.equal(custom.updateBaseline, true);
    assert.equal(custom.failOnRegression, true);
    assert.equal(custom.softwareGpu, true);

    assert.throws(() => parsePerfLabArgs(['--profile=P9']), /Perfil inválido/);
    assert.throws(() => parsePerfLabArgs(['--mode=invalid']), /Modo inválido/);
  });

  it('evaluates measured metrics against profile targets (P1..P4 and M1)', () => {
    assert.equal(PERF_LAB_PROFILES.P1.tier, 'lite');
    assert.equal(PERF_LAB_PROFILES.P4.viewport.width, 2560);
    assert.equal(perMinuteRate(3, 30), 6);

    const passing = evaluateProfileAgainstTargets('P3', mockReport());
    assert.equal(passing.passed, true);

    const failing = evaluateProfileAgainstTargets(
      'P2',
      mockReport({
        snapshot: {
          frames: {
            fpsAvg: 42,
            frameP95Ms: 28,
            frameP99Ms: 42,
            framesOver33Ms: 10,
            framesOver50Ms: 4,
            elapsedSec: 60,
          },
          cpu: { chunkMaxMs: 48 },
          memory: { jsHeapUsedMb: 250 },
        },
      }),
    );
    assert.equal(failing.passed, false);
    assert.equal(failing.checks.find((c) => c.metric === 'frameP99Ms')?.ok, false);
    assert.equal(failing.checks.find((c) => c.metric === 'chunkMaxMs')?.ok, false);
  });

  it('flags regressions when p99 or frames >50ms worsen by more than 10% vs baseline', () => {
    const baseline = {
      P2: {
        report: mockReport({
          snapshot: {
            frames: { fpsAvg: 60, frameP99Ms: 20, framesOver50Ms: 0, elapsedSec: 60 },
            cpu: { chunkMaxMs: 2 },
            memory: { jsHeapUsedMb: 200 },
          },
        }),
        evaluation: { over50PerMin: 0 },
      },
    };
    const stable = {
      P2: {
        report: mockReport({
          snapshot: {
            frames: { fpsAvg: 59, frameP99Ms: 21.8, framesOver50Ms: 0, elapsedSec: 60 },
            cpu: { chunkMaxMs: 2 },
            memory: { jsHeapUsedMb: 200 },
          },
        }),
        evaluation: { over50PerMin: 0 },
      },
    };
    assert.equal(compareWithBaseline(stable, baseline).hasRegression, false);

    const regressed = {
      P2: {
        report: mockReport({
          snapshot: {
            frames: { fpsAvg: 51, frameP99Ms: 24.5, framesOver50Ms: 2, elapsedSec: 60 },
            cpu: { chunkMaxMs: 18 },
            memory: { jsHeapUsedMb: 200 },
          },
        }),
        evaluation: { over50PerMin: 2 },
      },
    };
    const diff = compareWithBaseline(regressed, baseline);
    assert.equal(diff.hasRegression, true);
    assert.equal(diff.regressions.length, 2);
  });
});
