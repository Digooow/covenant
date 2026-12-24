import { expect, test } from './bff-e2e-fixture';
import { WORLD_FRAME_POLL_TIMEOUT_MS, WORLD_TEST_TIMEOUT_MS } from './software-webgl.constants';

async function loginAs(
  page: import('@playwright/test').Page,
  baseUrl: string,
  email: string,
): Promise<void> {
  await page.goto(`${baseUrl}/inicio`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Apenas essenciais' }).click();
  await page.getByRole('button', { name: 'Entrar / Criar Conta' }).click();
  await expect(page.locator('dialog.visitor-dialog')).toBeVisible();
  await page.locator('#cov-auth-email').fill(email);
  await page.locator('#cov-auth-password').fill('Password1234!');
  await page.locator('.visitor-dialog__btn-primary').click();
  await expect(page.locator('.hud-pill--account')).toBeVisible();
}

async function switchToAccount(
  page: import('@playwright/test').Page,
  email: string,
  expectedName: string,
): Promise<void> {
  await page.locator('.hud-pill--account').click();
  await page.getByRole('button', { name: 'Sair da conta' }).click();
  await page.getByRole('button', { name: 'Entrar / Criar Conta' }).click();
  await page.locator('#cov-auth-email').fill(email);
  await page.locator('#cov-auth-password').fill('Password1234!');
  await page.locator('.visitor-dialog__btn-primary').click();
  await expect(page.locator('.hud-pill--account')).toContainText(expectedName);
}

test.describe('Admin, Biblioteca e Voo Livre E2E', () => {
  test('blocks PLAYER from /admin, lets ADMIN view 14 models and paginate AuditLog independently', async ({
    page,
    bff,
  }) => {
    await loginAs(page, bff.baseUrl, 'kael@covenant.dev');
    await page.goto(`${bff.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await expect(page).not.toHaveURL(/\/admin$/);

    await switchToAccount(page, 'admin@covenant.dev', 'WardenAdmin');

    await page.goto(`${bff.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#main-heading')).toContainText('Painel Administrativo');
    await page.getByRole('tab', { name: 'Banco & Outbox' }).click();

    await expect(page.locator('text=Tabelas PostgreSQL (14 modelos)')).toBeVisible();
    await expect(page.locator('text=Fila Transactional Outbox (25)')).toBeVisible();
    await expect(page.locator('text=Exibindo 1–20 de 25')).toBeVisible();
    await expect(page.getByRole('cell', { name: 'account.outbox.1', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Próxima' }).click();
    await expect(page.locator('text=Exibindo 21–25 de 25')).toBeVisible();
    await expect(page.getByRole('cell', { name: 'account.outbox.21', exact: true })).toBeVisible();

    await expect(page.locator('text=Trilha AuditLog (25)')).toBeVisible();
    await expect(page.getByRole('cell', { name: 'admin.audit.1', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Próximos' }).click();
    await expect(page.getByRole('cell', { name: 'admin.audit.21', exact: true })).toBeVisible();

    await page.setViewportSize({ width: 375, height: 812 });
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > globalThis.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);
    expect(bff.consoleErrors).toEqual([]);
  });

  test('opens /biblioteca, writes a draft, and saves it', async ({ page, bff }) => {
    await loginAs(page, bff.baseUrl, 'kael@covenant.dev');
    await page.goto(`${bff.baseUrl}/biblioteca`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#main-heading')).toContainText('Biblioteca do Covenant');

    await page.getByRole('link', { name: 'Escrever livro' }).click();
    await expect(page).toHaveURL(/\/biblioteca\/escrever$/);

    await page.locator('input[name="title"]').fill('Diário da Fronteira');
    await page
      .locator('textarea[name="content"]')
      .fill('Primeiro registro escrito na praça central de Covenant.');
    await page.getByRole('button', { name: 'Salvar rascunho' }).click();

    await expect(page.getByRole('button', { name: 'Descartar' })).toBeVisible();
    expect(bff.consoleErrors).toEqual([]);
  });

  test('hides free flight from PLAYER and enables it for ADMIN without sending world:move', async ({
    page,
    bff,
  }) => {
    test.setTimeout(WORLD_TEST_TIMEOUT_MS);
    await loginAs(page, bff.baseUrl, 'kael@covenant.dev');
    await page.goto(`${bff.baseUrl}/mundo/explorar`, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/mundo\/explorar$/);
    await expect(page.locator('.world-sandbox__status')).toContainText('Sincronizado', {
      timeout: 20_000,
    });
    await expect(page.locator('.free-flight__toggle')).toHaveCount(0);

    await page.getByRole('button', { name: /Minimizar o jogo/ }).click();
    await switchToAccount(page, 'admin@covenant.dev', 'WardenAdmin');
    await page.goto(`${bff.baseUrl}/mundo/explorar`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.world-sandbox__status')).toContainText('Sincronizado', {
      timeout: 20_000,
    });

    const toggle = page.locator('.free-flight__toggle');
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(page.locator('section.free-flight')).toBeVisible();
    await page.getByRole('button', { name: 'Atravessar relevo' }).click();
    await expect(page.getByRole('button', { name: 'Atravessar relevo' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const movesBefore = bff.worldMoves.length;
    const readoutBefore = (await page.locator('.free-flight__readout').textContent()) ?? '';
    await page.locator('canvas.world-sandbox__canvas').click();
    await page.keyboard.down('KeyW');
    await expect
      .poll(async () => (await page.locator('.free-flight__readout').textContent()) ?? '', {
        timeout: WORLD_FRAME_POLL_TIMEOUT_MS,
      })
      .not.toBe(readoutBefore);
    await page.keyboard.up('KeyW');
    expect(bff.worldMoves).toHaveLength(movesBefore);
    expect(bff.consoleErrors).toEqual([]);
  });

  test('blocks PLAYER from /biblioteca/moderacao and lets ADMIN approve pending books', async ({
    page,
    bff,
  }) => {
    await loginAs(page, bff.baseUrl, 'kael@covenant.dev');
    await page.goto(`${bff.baseUrl}/biblioteca/moderacao`, { waitUntil: 'domcontentloaded' });
    await expect(page).not.toHaveURL(/\/biblioteca\/moderacao$/);

    await switchToAccount(page, 'admin@covenant.dev', 'WardenAdmin');
    await page.goto(`${bff.baseUrl}/biblioteca`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('link', { name: 'Moderação' }).click();
    await expect(page).toHaveURL(/\/biblioteca\/moderacao$/);
    await expect(page.locator('#main-heading')).toContainText('Fila de Moderação');
    await expect(page.getByText('Crônica da Muralha')).toBeVisible();
    await expect(page.getByText('2 denúncias')).toBeVisible();

    const screenshotDir = process.env['COV_SCREENSHOT_DIR'];
    await page.setViewportSize({ width: 1440, height: 900 });
    if (screenshotDir) {
      await page.screenshot({
        path: `${screenshotDir}/books-moderation-1440.png`,
        fullPage: true,
      });
    }

    await page.setViewportSize({ width: 375, height: 812 });
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > globalThis.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);
    if (screenshotDir) {
      await page.screenshot({
        path: `${screenshotDir}/books-moderation-375.png`,
        fullPage: true,
      });
    }

    await page.getByRole('button', { name: 'Aprovar' }).click();
    await expect(page.getByText('Livro aprovado e publicado na biblioteca.')).toBeVisible();
    await expect(page.getByText('Nenhum livro aguardando moderação.')).toBeVisible();
    expect(bff.consoleErrors).toEqual([]);
  });
});
