#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import {
  PERF_LAB_MODES,
  PERF_LAB_PROFILES,
  compareWithBaseline,
  evaluateDisposeLeakCheck,
  evaluateProfileAgainstTargets,
  parsePerfLabArgs,
} from './perf-world-lab.model.mjs';
import {
  findBrowserExecutable,
  installSoloWorldSocket,
  startPerfLabServer,
} from './perf-world-lab.server.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'apps', 'web', 'dist', 'covenant-web', 'browser');
const CACHE_DIR = path.join(REPO_ROOT, '.cache', 'perf-world');
const BASELINE_PATH = path.join(REPO_ROOT, 'docs', 'perf', 'world-perf-baseline.json');

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runZigZagSegment(page, totalSec) {
  const stepMs = 1_500;
  const steps = Math.max(1, Math.round((totalSec * 1_000) / stepMs));
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ShiftLeft');
  await Array.from({ length: steps }, (_, index) => index).reduce(async (prev, index) => {
    await prev;
    const strafeKey = index % 2 === 0 ? 'KeyA' : 'KeyD';
    await page.keyboard.down(strafeKey);
    await waitMs(stepMs);
    await page.keyboard.up(strafeKey);
  }, Promise.resolve());
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
}

async function runMovementScript(page, schedule) {
  await page.locator('canvas.world-sandbox__canvas').focus();
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ShiftLeft');
  await waitMs(schedule.straightSec * 1_000);
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
  await runZigZagSegment(page, schedule.zigzagSec);
  await waitMs(schedule.idleSec * 1_000);
}

async function openProfileSession(browser, profileSpec) {
  const context = await browser.newContext({
    viewport: profileSpec.viewport,
    deviceScaleFactor: profileSpec.deviceScaleFactor,
    isMobile: profileSpec.isMobile,
    hasTouch: profileSpec.isMobile,
  });
  await context.addInitScript((tier) => {
    globalThis.document.cookie = 'covenant_consent=essential; Path=/';
    globalThis.localStorage.setItem('covenant_perf_pref', tier);
  }, profileSpec.tier);
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  await installSoloWorldSocket(page);
  const cdp = await context.newCDPSession(page);
  if (profileSpec.cpuThrottleRate > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', {
      rate: profileSpec.cpuThrottleRate,
    });
  }
  return { context, page, cdp, consoleErrors };
}

async function saveTraceIfEnabled(cdp, traceChunks, profileId) {
  if (!traceChunks) return;
  const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.end');
  await done;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(CACHE_DIR, `trace-${profileId}.json`),
    JSON.stringify({ traceEvents: traceChunks }),
  );
}

async function runDisposeLeakCheck(page) {
  await page.evaluate(() => globalThis.__covenantWorldPerf?.close?.());
  const leaveBtn = page.getByRole('button', {
    name: 'Sair do mundo e desconectar',
  });
  if ((await leaveBtn.count()) > 0) {
    await leaveBtn.click();
  } else {
    await page.goto(`${new URL(page.url()).origin}/inicio`, {
      waitUntil: 'domcontentloaded',
    });
  }
  await page.waitForURL(/\/inicio(?:[?#]|$)/, { timeout: 15_000 });
  await page
    .waitForSelector('canvas.world-sandbox__canvas', {
      state: 'detached',
      timeout: 5_000,
    })
    .catch(() => undefined);
  await waitMs(250);
  const rawCheck = await page.evaluate(
    () => globalThis.__covenantWorldPerf?.getDisposeCheck?.() ?? null,
  );
  return evaluateDisposeLeakCheck(rawCheck);
}

async function collectProfile(browser, baseUrl, profileSpec, schedule, opts) {
  const { context, page, cdp, consoleErrors } = await openProfileSession(browser, profileSpec);
  const traceChunks = opts.trace ? [] : null;
  if (traceChunks) {
    cdp.on('Tracing.dataCollected', (event) => traceChunks.push(...(event.value ?? [])));
  }

  await page.goto(`${baseUrl}/mundo/explorar`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('canvas.world-sandbox__canvas', {
    state: 'visible',
    timeout: 30_000,
  });
  await page.waitForFunction(
    () => (globalThis.__covenantWorldPerf?.getReport()?.snapshot.frames.totalFrames ?? 0) >= 5,
    { timeout: 30_000 },
  );
  await page.keyboard.press('Control+Shift+KeyP');
  await page.waitForSelector('.perf-hud', {
    state: 'visible',
    timeout: 10_000,
  });
  await page.evaluate(() => globalThis.__covenantWorldPerf?.reset());

  if (traceChunks) {
    await cdp.send('Tracing.start', {
      categories: 'devtools.timeline,disabled-by-default-devtools.timeline,blink.user_timing',
    });
  }

  await runMovementScript(page, schedule);
  const report = await page.evaluate(() => globalThis.__covenantWorldPerf?.getReport() ?? null);
  if (traceChunks) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    await page.screenshot({
      path: path.join(CACHE_DIR, `perf-hud-${profileSpec.id}.png`),
    });
  }
  await saveTraceIfEnabled(cdp, traceChunks, profileSpec.id);
  const disposeLeakCheck = await runDisposeLeakCheck(page);
  await context.close();

  if (!report) {
    throw new Error(`PerfHUD não retornou relatório no perfil ${profileSpec.id}.`);
  }
  return {
    profile: profileSpec.id,
    label: profileSpec.label,
    tier: profileSpec.tier,
    cpuThrottleRate: profileSpec.cpuThrottleRate,
    consoleErrors,
    report,
    disposeLeakCheck,
    evaluation: evaluateProfileAgainstTargets(profileSpec.id, report),
  };
}

function readHostMachineInfo() {
  const cpus = os.cpus();
  return {
    platform: `${os.platform()} ${os.release()}`,
    cpuModel: cpus[0]?.model?.trim() ?? 'unknown',
    logicalCores: cpus.length,
    totalRamGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    freeRamGb: Number((os.freemem() / 1024 ** 3).toFixed(1)),
  };
}

function formatLeakLabel(leak) {
  if (!leak) return 'n/d';
  return leak.passed ? 'sem vazamento' : `LEAK (${leak.leaked.join(', ')})`;
}

function collectDisposeLeaks(results) {
  return Object.values(results).filter(
    (item) => item.disposeLeakCheck && !item.disposeLeakCheck.passed,
  );
}

function printSummaryTable(results, comparison) {
  console.log('\n[perf:world] Resumo dos perfis medidos:');
  for (const item of Object.values(results)) {
    const { frames, cpu, gpu, memory } = item.report.snapshot;
    const status = item.evaluation.passed ? 'OK' : 'ABAIXO DA META';
    const leakLabel = formatLeakLabel(item.disposeLeakCheck);
    console.log(
      `  - ${item.profile} (${item.tier}, CPU ${item.cpuThrottleRate}x) [${status}] | ` +
        `FPS méd ${frames.fpsAvg} | p95 ${frames.frameP95Ms} ms | p99 ${frames.frameP99Ms} ms | ` +
        `longTasks ${item.report.longTasksLastMin} (${item.evaluation.longTasksPerMin}/min) | ` +
        `>50ms ${frames.framesOver50Ms} (${item.evaluation.over50PerMin}/min) | ` +
        `chunk máx ${cpu.chunkMaxMs} ms | draws ${gpu.drawCalls} | heap ${memory.jsHeapUsedMb ?? 'n/d'} MB | ` +
        `dispose ${leakLabel}`,
    );
  }
  if (comparison.hasRegression) {
    console.error('\n[perf:world] REGRESSÕES (>10% vs linha de base):');
    for (const reg of comparison.regressions) {
      console.error(
        `  - ${reg.profileId} ${reg.metric}: base=${reg.baseline} -> atual=${reg.current} (+${reg.deltaPct}%)`,
      );
    }
  }
  const leaks = collectDisposeLeaks(results);
  if (leaks.length > 0) {
    console.error('\n[perf:world] VAZAMENTOS PÓS-DISPOSE:');
    for (const item of leaks) {
      console.error(`  - ${item.profile}: ${item.disposeLeakCheck.leaked.join(', ')}`);
    }
  }
}

async function main() {
  const opts = parsePerfLabArgs(process.argv.slice(2));
  const schedule = PERF_LAB_MODES[opts.mode];
  const { server, baseUrl } = await startPerfLabServer(DIST_DIR);
  const executablePath = findBrowserExecutable();
  const launchArgs = opts.softwareGpu
    ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    : ['--enable-webgl', '--ignore-gpu-blocklist'];
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: launchArgs,
  });

  try {
    const results = {};
    await opts.profiles.reduce(async (chain, profileId) => {
      await chain;
      const spec = PERF_LAB_PROFILES[profileId];
      console.log(
        `[perf:world] Medindo ${spec.label} (tier=${spec.tier}, CPU ${spec.cpuThrottleRate}x, modo=${opts.mode})...`,
      );
      results[profileId] = await collectProfile(browser, baseUrl, spec, schedule, opts);
    }, Promise.resolve());

    const baseline = fs.existsSync(BASELINE_PATH)
      ? JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'))
      : null;
    const comparison = compareWithBaseline(results, baseline?.profiles);
    const payload = {
      generatedAt: new Date().toISOString(),
      mode: opts.mode,
      schedule,
      softwareGpu: opts.softwareGpu,
      hostMachine: readHostMachineInfo(),
      profiles: results,
      regressionCheck: comparison,
    };

    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const outFile = opts.outPath ?? path.join(CACHE_DIR, 'latest-report.json');
    fs.writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`);
    if (opts.updateBaseline) {
      fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
      const baselinePayload = {
        ...payload,
        regressionCheck: { hasRegression: false, regressions: [] },
      };
      fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(baselinePayload, null, 2)}\n`);
      console.log(`[perf:world] Linha de base salva em ${BASELINE_PATH}`);
    }
    printSummaryTable(results, comparison);
    console.log(`[perf:world] Relatório salvo em ${outFile}`);
    const hasLeak = collectDisposeLeaks(results).length > 0;
    if (opts.failOnRegression && (comparison.hasRegression || hasLeak)) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
}

await main();
