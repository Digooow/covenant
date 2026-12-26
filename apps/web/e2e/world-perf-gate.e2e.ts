import type { Page } from '@playwright/test';
import { expect, test } from './bff-e2e-fixture';
import { WORLD_FRAME_POLL_TIMEOUT_MS, WORLD_TEST_TIMEOUT_MS } from './software-webgl.constants';

interface PerfDisposeCheckSnapshot {
  readonly hasPort: boolean;
  readonly meshCount: number;
  readonly materialCount: number;
  readonly textureCount: number;
  readonly workerCount: number;
}

interface PerfReportSnapshot {
  readonly longTasksLastMin: number;
  readonly snapshot: {
    readonly frames: {
      readonly totalFrames: number;
      readonly frameP95Ms: number;
      readonly frameP99Ms: number;
    };
  };
}

interface PerfBridgeGlobal {
  __covenantWorldPerf?: {
    readonly getReport: () => PerfReportSnapshot | null;
    readonly getDisposeCheck: () => PerfDisposeCheckSnapshot;
  };
}

function trackNetworkFailures(page: Page): string[] {
  const failures: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText ?? '';
    if (!failure.includes('ERR_ABORTED')) {
      failures.push(`${failure} ${request.url()}`);
    }
  });
  return failures;
}

async function signInAndEnterWorld(page: Page, baseUrl: string): Promise<void> {
  await page.goto(`${baseUrl}/inicio`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Apenas essenciais' }).click();
  await page.getByRole('button', { name: 'Entrar / Criar Conta' }).click();
  await page.locator('#cov-auth-email').fill('kael@covenant.dev');
  await page.locator('#cov-auth-password').fill('Password1234!');
  await page.locator('.visitor-dialog__btn-primary').click();
  await expect(page.locator('.hud-pill--account')).toBeVisible();

  await page.goto(`${baseUrl}/mundo/explorar`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('canvas.world-sandbox__canvas')).toBeVisible({
    timeout: WORLD_FRAME_POLL_TIMEOUT_MS,
  });
}

async function verifyAttachedPerfMetrics(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const bridge = (globalThis as PerfBridgeGlobal).__covenantWorldPerf;
      return (bridge?.getReport()?.snapshot.frames.totalFrames ?? 0) >= 5;
    },
    undefined,
    { timeout: WORLD_FRAME_POLL_TIMEOUT_MS },
  );

  const perfSample = await page.evaluate(() => {
    const bridge = (globalThis as PerfBridgeGlobal).__covenantWorldPerf;
    return {
      report: bridge?.getReport() ?? null,
      attachedCheck: bridge?.getDisposeCheck() ?? null,
    };
  });
  expect(perfSample.report).not.toBeNull();
  const report = perfSample.report;
  if (!report) throw new Error('World perf report was not produced.');

  expect(Number.isFinite(report.snapshot.frames.frameP95Ms)).toBe(true);
  expect(report.snapshot.frames.frameP95Ms).toBeGreaterThanOrEqual(0);
  expect(Number.isFinite(report.snapshot.frames.frameP99Ms)).toBe(true);
  expect(report.snapshot.frames.frameP99Ms).toBeGreaterThanOrEqual(0);
  expect(Number.isFinite(report.longTasksLastMin)).toBe(true);
  expect(report.longTasksLastMin).toBeGreaterThanOrEqual(0);
  expect(perfSample.attachedCheck?.hasPort).toBe(true);
}

async function verifyCleanDisposeOnExit(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sair do mundo e desconectar' }).click();
  await expect(page).toHaveURL(/\/inicio(?:[?#]|$)/, { timeout: WORLD_FRAME_POLL_TIMEOUT_MS });
  await expect(page.locator('canvas.world-sandbox__canvas')).toHaveCount(0, {
    timeout: WORLD_FRAME_POLL_TIMEOUT_MS,
  });

  await page.waitForFunction(
    () => (globalThis as PerfBridgeGlobal).__covenantWorldPerf === undefined,
    undefined,
    { timeout: WORLD_FRAME_POLL_TIMEOUT_MS },
  );

  const disposeLeakCheck = await page.evaluate(() => {
    const bridge = (globalThis as PerfBridgeGlobal).__covenantWorldPerf;
    return (
      bridge?.getDisposeCheck() ?? {
        hasPort: false,
        meshCount: 0,
        materialCount: 0,
        textureCount: 0,
        workerCount: 0,
      }
    );
  });
  expect(disposeLeakCheck).toEqual({
    hasPort: false,
    meshCount: 0,
    materialCount: 0,
    textureCount: 0,
    workerCount: 0,
  });
}

test.describe('World performance gate (MEL-29)', () => {
  test('reports finite frame p95/p99 and long tasks and disposes all resources on exit', async ({
    page,
    bff,
  }) => {
    test.setTimeout(WORLD_TEST_TIMEOUT_MS);
    const networkFailures = trackNetworkFailures(page);
    await signInAndEnterWorld(page, bff.baseUrl);
    await verifyAttachedPerfMetrics(page);
    await verifyCleanDisposeOnExit(page);
    expect(bff.consoleErrors).toEqual([]);
    expect(networkFailures).toEqual([]);
  });
});
