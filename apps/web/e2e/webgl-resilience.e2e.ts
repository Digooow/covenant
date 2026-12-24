import { expect, test } from './bff-e2e-fixture';
import { WORLD_TEST_TIMEOUT_MS } from './software-webgl.constants';

test.describe('WebGL tier switching and context-loss resilience E2E', () => {
  test('remounts /mundo/explorar cleanly across quality tiers and handles webglcontextlost gracefully', async ({
    page,
    bff,
  }) => {
    test.setTimeout(WORLD_TEST_TIMEOUT_MS);
    await page.goto(`${bff.baseUrl}/inicio`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Apenas essenciais' }).click();
    await page.getByRole('button', { name: 'Entrar / Criar Conta' }).click();
    await page.locator('#cov-auth-email').fill('kael@covenant.dev');
    await page.locator('#cov-auth-password').fill('Password1234!');
    await page.locator('.visitor-dialog__btn-primary').click();
    await expect(page.locator('.hud-pill--account')).toBeVisible();

    await page.goto(`${bff.baseUrl}/mundo/explorar`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.world-sandbox__status')).toContainText('Sincronizado', {
      timeout: 20_000,
    });
    await expect(page.locator('canvas.world-sandbox__canvas')).toBeVisible();

    await page.getByRole('button', { name: /Minimizar o jogo/ }).click();
    await page.getByRole('button', { name: 'Configurações do sistema e ambiente' }).click();
    await page.getByRole('button', { name: 'Lite', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Lite', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.goto(`${bff.baseUrl}/mundo/explorar`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.world-sandbox__status')).toContainText('Sincronizado', {
      timeout: 20_000,
    });

    await page.setViewportSize({ width: 375, height: 812 });
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > globalThis.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);

    await page.locator('canvas.world-sandbox__canvas').evaluate((el) => {
      el.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    await expect(page.getByRole('alert')).toContainText('contexto perdido');
    await expect(page.locator('canvas.world-sandbox__canvas')).toHaveCount(0);
    expect(bff.consoleErrors).toEqual([]);
  });
});
