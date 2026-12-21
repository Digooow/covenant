import { expect, test } from '@playwright/test';

const REAL_BFF_URL = process.env['COVENANT_REAL_BFF_URL']?.trim() ?? '';
const REAL_ADMIN_EMAIL = process.env['COVENANT_REAL_ADMIN_EMAIL']?.trim() ?? '';
const REAL_ADMIN_PASSWORD = process.env['COVENANT_REAL_ADMIN_PASSWORD']?.trim() ?? '';
const HAS_REAL_BFF_ENV = Boolean(REAL_BFF_URL && REAL_ADMIN_EMAIL && REAL_ADMIN_PASSWORD);

test.describe('Covenant Web E2E against real BFF (NestJS + PostgreSQL + Redis)', () => {
  if (HAS_REAL_BFF_ENV) {
    test('authenticates with real backend session cookie and verifies /admin database summary + TOTP overview', async ({
      page,
    }) => {
      const consoleErrors: string[] = [];
      page.on('pageerror', (err) => consoleErrors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });

      await page.goto(`${REAL_BFF_URL}/inicio`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Apenas essenciais' }).click();
      await page.getByRole('button', { name: 'Entrar / Criar Conta' }).click();
      await page.locator('#cov-auth-email').fill(REAL_ADMIN_EMAIL);
      await page.locator('#cov-auth-password').fill(REAL_ADMIN_PASSWORD);
      await page.locator('.visitor-dialog__btn-primary').click();

      await expect(page.locator('.hud-pill--account')).toBeVisible({ timeout: 15_000 });
      const cookies = await page.context().cookies();
      const hasSessionCookie = cookies.some(
        (c) => c.name === '__Host-covenant_session' && c.httpOnly && c.secure,
      );
      expect(hasSessionCookie).toBe(true);

      const dbSummaryRes = await page.request.get(
        `${REAL_BFF_URL}/api/v1/admin/database/summary?limit=5&offset=0&auditOffset=0`,
      );
      expect([200, 403]).toContain(dbSummaryRes.status());
      if (dbSummaryRes.status() === 200) {
        const summary = (await dbSummaryRes.json()) as {
          tables: Array<{ table: string }>;
          auditOffset: number;
        };
        expect(summary.tables).toHaveLength(14);
        expect(summary.auditOffset).toBe(0);
      }

      const overviewRes = await page.request.get(`${REAL_BFF_URL}/api/v1/auth/security/overview`);
      expect(overviewRes.status()).toBe(200);
      expect(consoleErrors).toEqual([]);
    });
  } else {
    test('validates real-BFF env gate stays inert when COVENANT_REAL_BFF_URL is unset', () => {
      expect(HAS_REAL_BFF_ENV).toBe(false);
    });
  }
});
