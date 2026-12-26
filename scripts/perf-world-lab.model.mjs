export const REGRESSION_THRESHOLD_PCT = 10;

const PROFILE_TUPLES = [
  ['P1', 'P1 Fraco', 'lite', 1366, 768, 1, false, 4, 30, 45, 2, 1, 3, 1024, 25],
  ['P2', 'P2 Intermediário', 'balanced', 1920, 1080, 1, false, 2, 60, 25, 0, 0, 2, 1536, 40],
  ['P3', 'P3 Bom', 'ultra', 1920, 1080, 1, false, 1, 60, 20, 0, 0, 2, 2048, 50],
  ['P4', 'P4 Topo', 'ultra', 2560, 1440, 1, false, 1, 60, 20, 0, 0, 2, 2048, 50],
  ['M1', 'M1 Celular médio', 'balanced', 390, 844, 2, true, 3, 45, 40, 2, 1, 3, 800, 30],
];

export const PERF_LAB_PROFILES = Object.fromEntries(
  PROFILE_TUPLES.map(
    ([
      id,
      label,
      tier,
      viewportWidth,
      viewportHeight,
      deviceScaleFactor,
      isMobile,
      cpuThrottleRate,
      minAvgFps,
      maxP99FrameMs,
      maxFramesOver50MsPerMin,
      maxLongTasksPerMin,
      maxChunkBuildMs,
      maxMemoryMb,
      minHeadroomPct,
    ]) => [
      id,
      {
        id,
        label,
        tier,
        viewport: { width: viewportWidth, height: viewportHeight },
        deviceScaleFactor,
        isMobile,
        cpuThrottleRate,
        targets: {
          minAvgFps,
          maxP99FrameMs,
          maxFramesOver50MsPerMin,
          maxLongTasksPerMin,
          maxChunkBuildMs,
          maxMemoryMb,
          minHeadroomPct,
        },
      },
    ],
  ),
);

export const PERF_LAB_PROFILE_IDS = PROFILE_TUPLES.map((tuple) => tuple[0]);

export const PERF_LAB_MODES = {
  full: { straightSec: 60, zigzagSec: 60, idleSec: 20 },
  standard: { straightSec: 15, zigzagSec: 15, idleSec: 5 },
  quick: { straightSec: 6, zigzagSec: 6, idleSec: 3 },
};

function parseProfileList(raw) {
  if (!raw || raw === 'all') return [...PERF_LAB_PROFILE_IDS];
  const ids = raw
    .split(',')
    .map((entry) => entry.trim().toUpperCase())
    .filter(Boolean);
  for (const id of ids) {
    if (!PERF_LAB_PROFILES[id]) {
      throw new Error(`Perfil inválido "${id}". Use: ${PERF_LAB_PROFILE_IDS.join(', ')} ou "all".`);
    }
  }
  return ids;
}

export function parsePerfLabArgs(argv) {
  const opts = {
    profiles: [...PERF_LAB_PROFILE_IDS],
    mode: 'standard',
    trace: false,
    updateBaseline: false,
    failOnRegression: false,
    softwareGpu: false,
    outPath: null,
  };
  for (const arg of argv) {
    if (arg.startsWith('--profile=')) {
      opts.profiles = parseProfileList(arg.slice('--profile='.length));
    } else if (arg.startsWith('--mode=')) {
      const mode = arg.slice('--mode='.length).trim();
      if (!PERF_LAB_MODES[mode]) {
        throw new Error(`Modo inválido "${mode}". Use: full, standard ou quick.`);
      }
      opts.mode = mode;
    } else if (arg === '--trace') {
      opts.trace = true;
    } else if (arg === '--update-baseline') {
      opts.updateBaseline = true;
    } else if (arg === '--fail-on-regression') {
      opts.failOnRegression = true;
    } else if (arg === '--software-gpu') {
      opts.softwareGpu = true;
    } else if (arg.startsWith('--out=')) {
      opts.outPath = arg.slice('--out='.length).trim() || null;
    }
  }
  return opts;
}

export function perMinuteRate(count, elapsedSec) {
  const minutes = Math.max(elapsedSec / 60, 1 / 60);
  return Number((count / minutes).toFixed(2));
}

export function evaluateProfileAgainstTargets(profileId, report) {
  const spec = PERF_LAB_PROFILES[profileId];
  const { frames, cpu, memory } = report.snapshot;
  const over50PerMin = perMinuteRate(frames.framesOver50Ms, frames.elapsedSec);
  const longTasksPerMin = perMinuteRate(report.longTasksLastMin, frames.elapsedSec);
  const checks = [
    [
      'fpsAvg',
      frames.fpsAvg,
      `>= ${spec.targets.minAvgFps}`,
      frames.fpsAvg >= spec.targets.minAvgFps,
    ],
    [
      'frameP99Ms',
      frames.frameP99Ms,
      `<= ${spec.targets.maxP99FrameMs} ms`,
      frames.frameP99Ms <= spec.targets.maxP99FrameMs,
    ],
    [
      'framesOver50MsPerMin',
      over50PerMin,
      `<= ${spec.targets.maxFramesOver50MsPerMin}/min`,
      over50PerMin <= spec.targets.maxFramesOver50MsPerMin,
    ],
    [
      'longTasksPerMin',
      longTasksPerMin,
      `<= ${spec.targets.maxLongTasksPerMin}/min`,
      longTasksPerMin <= spec.targets.maxLongTasksPerMin,
    ],
    [
      'chunkMaxMs',
      cpu.chunkMaxMs,
      `<= ${spec.targets.maxChunkBuildMs} ms`,
      cpu.chunkMaxMs <= spec.targets.maxChunkBuildMs,
    ],
    [
      'jsHeapUsedMb',
      memory.jsHeapUsedMb,
      `<= ${spec.targets.maxMemoryMb} MB`,
      memory.jsHeapUsedMb === null || memory.jsHeapUsedMb <= spec.targets.maxMemoryMb,
    ],
  ].map(([metric, actual, target, ok]) => ({ metric, actual, target, ok }));

  return {
    passed: checks.every((check) => check.ok),
    over50PerMin,
    longTasksPerMin,
    checks,
  };
}

const RETAINED_RESOURCE_FIELDS = ['meshCount', 'materialCount', 'textureCount', 'workerCount'];

export function evaluateDisposeLeakCheck(check) {
  if (!check) {
    return {
      passed: true,
      hasPort: false,
      meshCount: 0,
      materialCount: 0,
      textureCount: 0,
      workerCount: 0,
      leaked: [],
    };
  }
  const leaked = [];
  if (check.hasPort === true) {
    leaked.push('hasPort');
  }
  for (const field of RETAINED_RESOURCE_FIELDS) {
    const count = Number(check[field] ?? 0);
    if (!Number.isFinite(count) || count > 0) {
      leaked.push(`${field}=${check[field]}`);
    }
  }
  return {
    passed: leaked.length === 0,
    hasPort: check.hasPort === true,
    meshCount: Number(check.meshCount ?? 0),
    materialCount: Number(check.materialCount ?? 0),
    textureCount: Number(check.textureCount ?? 0),
    workerCount: Number(check.workerCount ?? 0),
    leaked,
  };
}

function deltaPct(current, baseline) {
  if (baseline <= 0) {
    return current > 0 ? 100 : 0;
  }
  return Number((((current - baseline) / baseline) * 100).toFixed(1));
}

function pushPctRegression(regressions, entry, thresholdPct) {
  const { profileId, metric, current, baseline } = entry;
  if (typeof baseline !== 'number' || typeof current !== 'number') return;
  const delta = deltaPct(current, baseline);
  if (baseline > 0 && delta > thresholdPct) {
    regressions.push({ profileId, metric, baseline, current, deltaPct: delta });
  }
}

export function compareWithBaseline(
  currentByProfile,
  baselineByProfile,
  thresholdPct = REGRESSION_THRESHOLD_PCT,
) {
  const regressions = [];
  for (const [profileId, current] of Object.entries(currentByProfile)) {
    const base = baselineByProfile?.[profileId];
    if (!base) continue;

    pushPctRegression(
      regressions,
      {
        profileId,
        metric: 'frameP95Ms',
        current: current.report.snapshot.frames.frameP95Ms,
        baseline: base.report.snapshot.frames.frameP95Ms,
      },
      thresholdPct,
    );
    pushPctRegression(
      regressions,
      {
        profileId,
        metric: 'frameP99Ms',
        current: current.report.snapshot.frames.frameP99Ms,
        baseline: base.report.snapshot.frames.frameP99Ms,
      },
      thresholdPct,
    );

    const curOver50 = current.evaluation.over50PerMin;
    const baseOver50 = base.evaluation.over50PerMin;
    const over50Delta = deltaPct(curOver50, baseOver50);
    const worsenedFromZero = baseOver50 === 0 && curOver50 > 0;
    if (worsenedFromZero || (baseOver50 > 0 && over50Delta > thresholdPct)) {
      regressions.push({
        profileId,
        metric: 'framesOver50MsPerMin',
        baseline: baseOver50,
        current: curOver50,
        deltaPct: over50Delta,
      });
    }
  }
  return { hasRegression: regressions.length > 0, regressions };
}
