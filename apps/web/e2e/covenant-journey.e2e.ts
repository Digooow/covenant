import type { Page } from '@playwright/test';
import { type BffE2eHarness, expect, test } from './bff-e2e-fixture';
import { WORLD_FRAME_POLL_TIMEOUT_MS, WORLD_TEST_TIMEOUT_MS } from './software-webgl.constants';

/** Entra no mundo pelo Hub com login pelo teclado e espera a sincronização com o servidor. */
async function enterWorldAs(page: Page, bff: BffE2eHarness, email: string): Promise<void> {
  await page.goto(`${bff.baseUrl}/inicio`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Apenas essenciais' }).click();
  const worldCta = page.getByRole('button', { name: 'Explorar Mundo 3D' });
  await worldCta.focus();
  await page.keyboard.press('Enter');
  await page.locator('#cov-auth-email').fill(email);
  await page.locator('#cov-auth-password').fill('Password1234!');
  await page.locator('.visitor-dialog__btn-primary').click();
  await expect(page).toHaveURL(/\/mundo\/explorar$/);
  await expect(page.locator('.world-sandbox__status')).toContainText('Sincronizado', {
    timeout: 20_000,
  });
}

test.describe('Covenant Real Browser E2E Journeys', () => {
  test('starts on Press Start screen, enters Home Hub, authenticates via BFF, and unlocks Arena & Guildas', async ({
    page,
    bff,
  }) => {
    await page.goto(`${bff.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#main-heading')).toHaveAccessibleName('Covenant');
    await expect(page.locator('.hud-topbar')).toHaveCount(0);

    await expect(page.locator('.start-audio-pill')).toContainText('Música: Desligada');
    await page.locator('.start-audio-pill').click();
    await expect(page.locator('.start-audio-pill')).toContainText('Música: Ligada');

    await expect(page.locator('.audio-quick-trigger')).toContainText('Ao minimizar: Parar');
    await page.locator('.audio-quick-trigger').click();
    await expect(page.locator('#cov-audio-quick-popover')).toBeVisible();
    await page
      .locator('#cov-audio-quick-popover fieldset.hud-settings-subgroup')
      .first()
      .getByRole('button', { name: 'Diminuir' })
      .click();
    await expect(page.locator('.audio-quick-trigger')).toContainText('Ao minimizar: Diminuir');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Apenas essenciais' }).click();
    await expect(page.locator('.app-footer')).toBeVisible();
    await page.locator('#btn-iniciar-jogo').click();

    await expect(page).toHaveURL(/\/inicio$/);
    await expect(page.locator('.hud-topbar')).toBeVisible();
    await expect(page.locator('.app-footer')).toHaveCount(0);
    await expect(page.locator('.hub-hero__subtitle')).not.toContainText('Babylon.js');
    await expect(page.locator('.hub-hero__subtitle')).not.toContainText('Devkit IA');

    await page.locator('.hud-settings-trigger').click();
    await expect(page.locator('#cov-settings-popover')).toBeVisible();
    await expect(
      page.locator('#cov-settings-popover .hud-settings-toggle', { hasText: 'Créditos & Engines' }),
    ).toBeVisible();
    const musicSelect = page.locator('#cov-music-track');
    await expect(musicSelect).toHaveValue('hub-ascent');
    await expect(musicSelect.locator('option', { hasText: 'Adaptativa' })).toHaveCount(0);
    await expect(
      page.locator('#cov-settings-popover button.hud-settings-option', { hasText: /^Adaptativa$/ }),
    ).toHaveCount(0);
    const endBehaviorBtn = page.locator('#cov-settings-popover button.hud-settings-option', {
      hasText: 'Ao fim:',
    });
    await expect(endBehaviorBtn).toContainText('Ao fim: Repetir');
    await endBehaviorBtn.click();
    await expect(endBehaviorBtn).toContainText('Ao fim: Trocar');
    await page
      .locator('#cov-settings-popover button.hud-settings-option', { hasText: 'Trocar faixa' })
      .click();
    await expect(musicSelect).toHaveValue('meadow-morning');
    await expect(page.locator('#cov-settings-popover')).toContainText(
      'Tocando: Morning in the High Meadow',
    );
    const screenLockBtn = page.locator('#cov-settings-popover button.hud-settings-toggle', {
      hasText: 'Travar fundo e música por tela',
    });
    await expect(screenLockBtn).toHaveAttribute('aria-pressed', 'false');
    await screenLockBtn.click();
    await expect(screenLockBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(musicSelect).toHaveValue('hub-ascent');
    await expect(endBehaviorBtn).toContainText('Ao fim: Repetir');

    const continueBtn = page
      .locator('#cov-settings-popover fieldset.hud-settings-subgroup')
      .first()
      .getByRole('button', { name: 'Continuar' });
    await continueBtn.scrollIntoViewIfNeeded();
    await expect(continueBtn).toBeVisible();
    await continueBtn.click();
    await expect(page.locator('#cov-settings-popover')).toContainText('continua no mesmo volume');

    await page
      .locator('#cov-settings-popover button.hud-settings-option', { hasText: 'Player & Listas' })
      .click();
    const playerDialog = page.locator('dialog.mpd-dialog');
    await expect(playerDialog).toBeVisible();
    await expect(playerDialog.locator('#mpd-tab-chilling')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await playerDialog.locator('#mpd-tab-battle').click();
    await expect(playerDialog.locator('#mpd-panel-battle')).toBeVisible();
    await expect(playerDialog.locator('#mpd-panel-battle')).not.toContainText(
      'Morning in the High Meadow',
    );
    await playerDialog.getByRole('button', { name: 'Concluir' }).click();
    await expect(playerDialog).toBeHidden();

    await page.keyboard.press('Escape');

    await page.locator('.hud-modules-trigger').click();
    const lockedCombatBtn = page.locator('button.hud-menu-item--locked', {
      hasText: 'Arena & Guildas',
    });
    await expect(lockedCombatBtn).toBeVisible();
    await expect(lockedCombatBtn).toHaveAttribute('aria-disabled', 'true');
    await lockedCombatBtn.focus();
    await page.keyboard.press('Enter');

    const dialog = page.locator('dialog.visitor-dialog');
    await expect(dialog).toBeVisible();

    await page.locator('.visitor-dialog__btn-primary').click();
    await expect(page.locator('#cov-auth-error')).toBeVisible();

    await page.locator('#cov-auth-email').fill('kael@covenant.dev');
    await page.locator('#cov-auth-password').fill('Password1234!');
    await page.locator('.visitor-dialog__btn-primary').click();

    await expect(page).toHaveURL(/\/combate$/);
    await expect(page.locator('.hud-pill--account')).toContainText('KaelNorte');
    await expect(page.locator('h1#main-heading')).toContainText('Arena & Guildas');
    await expect(page.locator('#wac-heading')).toContainText('Covenant Reigns');

    await page.getByRole('button', { name: 'Guerra de Guildas' }).click();
    await expect(page.locator('#wac-heading')).toContainText('Vow of the Iron Crown');

    await page.getByRole('button', { name: 'Porto Alvor' }).click();
    await page.getByRole('button', { name: 'Paz' }).click();
    await expect(page.locator('#wac-heading')).toContainText('Bells at the Orchard Gate');

    await page.getByRole('button', { name: 'Noite' }).click();
    await expect(page.locator('#wac-heading')).toContainText("The Merchant's Midnight Shelf");

    const cookies = await page.context().cookies();
    expect(cookies.some((c) => c.name === 'covenant_session' && c.httpOnly)).toBe(true);
    expect(bff.consoleErrors).toEqual([]);
  });

  test('creates a classless character on /personagem, preserves draft across login, persists across reload, and allocates points', async ({
    page,
    bff,
  }) => {
    await page.goto(`${bff.baseUrl}/personagem`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#main-heading')).toContainText('Criação');
    await expect(page.locator('.hud-topbar')).toHaveCount(0);
    await expect(page.locator('.creator-panel--left')).toBeVisible();
    await expect(page.locator('.creator-panel--right')).toBeVisible();
    await expect(page.locator('.creator-attr-row')).toHaveCount(7);
    await expect(page.locator('.creator-orbit-controls')).toHaveCount(0);

    const stageCanvas = page.locator('canvas.char-stage__canvas');
    if (await stageCanvas.count()) {
      await expect(stageCanvas).toHaveCSS('pointer-events', 'auto');
      const box = await stageCanvas.boundingBox();
      if (box) {
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        await page.mouse.move(cx, cy);
        await page.mouse.down({ button: 'left' });
        await page.mouse.move(cx + 80, cy + 15, { steps: 4 });
        await page.mouse.up({ button: 'left' });
        await page.mouse.click(cx, cy, { button: 'right' });
      }
    }

    await page.locator('#char-name').fill('Kael Norte');
    await page.locator('.creator-model-card', { hasText: 'Aventureira' }).click();
    await page.locator('.creator-origin-card', { hasText: 'Aprendiz de Porto' }).click();
    await page.locator('.creator-submit-btn').click();

    await expect(page.locator('dialog.visitor-dialog')).toBeVisible();
    await page.locator('#cov-auth-email').fill('kael@covenant.dev');
    await page.locator('#cov-auth-password').fill('Password1234!');
    await page.locator('.visitor-dialog__btn-primary').click();

    await expect(page.locator('#char-name')).toHaveValue('Kael Norte');
    await page.locator('.creator-submit-btn').click();

    await expect(page.locator('.sheet-hero')).toBeVisible();
    await expect(page.locator('.char-portrait__name')).toContainText('Kael Norte');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.char-portrait__name')).toContainText('Kael Norte');

    await page.locator('button[aria-label="Adicionar ponto em Percepção"]').click();
    await page.getByRole('button', { name: /Confirmar Alocação/ }).click();
    await expect(page.locator('.sheet-card__head .cov-badge')).toContainText('Pontos livres: 0');

    await page.locator('.model-switch__option', { hasText: 'Mulher A' }).click();
    await expect(page.locator('.model-switch__feedback')).toContainText('Modelo de Kael Norte');
    await expect(page.locator('.model-switch__option[aria-pressed="true"]')).toHaveText('Mulher A');

    await page.locator('.skill-train-btn').first().click();
    await expect(page.locator('.practice-feed')).toBeVisible();

    await page.getByRole('button', { name: 'Bazar de Chars' }).click();
    await expect(page.locator('.bazaar-card').first()).toBeVisible();

    await page.setViewportSize({ width: 375, height: 812 });
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > globalThis.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);
    expect(bff.consoleErrors).toEqual([]);
  });

  test('hides /devkit from visitors/players, exposes it for ADMIN, executes LangGraph MCP run and HITL approval on desktop and mobile', async ({
    page,
    bff,
  }) => {
    await page.goto(`${bff.baseUrl}/inicio`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Apenas essenciais' }).click();
    await expect(page.locator('.app-footer')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Assistente Devkit IA' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Assistente Devkit IA' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Entrar / Criar Conta' }).click();
    await expect(page.locator('dialog.visitor-dialog')).toBeVisible();
    await page.locator('#cov-auth-email').fill('kael@covenant.dev');
    await page.locator('#cov-auth-password').fill('Password1234!');
    await page.locator('.visitor-dialog__btn-primary').click();
    await expect(page.locator('.hud-pill--account')).toContainText('KaelNorte');
    await expect(page.getByRole('link', { name: 'Assistente Devkit IA' })).toHaveCount(0);

    await page.locator('.hud-pill--account').click();
    await page.getByRole('button', { name: 'Sair da conta' }).click();
    await page.getByRole('button', { name: 'Entrar / Criar Conta' }).click();
    await page.locator('#cov-auth-email').fill('admin@covenant.dev');
    await page.locator('#cov-auth-password').fill('Password1234!');
    await page.locator('.visitor-dialog__btn-primary').click();

    const devkitLink = page.getByRole('link', { name: 'Assistente Devkit IA' });
    await expect(devkitLink).toBeVisible();
    await devkitLink.click();

    await expect(page).toHaveURL(/\/devkit$/);
    await expect(page.locator('#main-heading')).toContainText('Assistente Devkit MCP');
    await expect(page.locator('.devkit-sidebar')).toContainText('Google Gemini');
    await expect(page.locator('.devkit-sidebar')).toContainText('PostgreSQL');

    await page.locator('#devkit-ai-consent').check();
    await page.locator('#devkit-tool-select').selectOption('run_workspace_check');
    await page.locator('#devkit-prompt-input').fill('Validar typecheck:mcp no workspace');
    await page.getByRole('button', { name: 'Executar no LangGraph' }).click();

    await expect(page.locator('.devkit-hitl-card')).toBeVisible();
    await page.locator('#devkit-hitl-note').fill('Aprovado no E2E');
    await page.getByRole('button', { name: 'Aprovar Execução' }).click();

    await expect(page.locator('.devkit-hitl-card')).toHaveCount(0);
    await expect(page.locator('.devkit-messages')).toContainText('typecheck:mcp concluído');

    await page.setViewportSize({ width: 375, height: 812 });
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > globalThis.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);
    expect(bff.consoleErrors).toEqual([]);
  });

  test('authenticates into /mundo/explorar, connects to /ws/world-sync, moves avatar, and sees peers on desktop', async ({
    page,
    bff,
  }) => {
    test.setTimeout(WORLD_TEST_TIMEOUT_MS);
    await page.goto(`${bff.baseUrl}/inicio`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Apenas essenciais' }).click();
    const worldCta = page.getByRole('button', { name: 'Explorar Mundo 3D' });
    await expect(worldCta).toHaveAttribute('aria-disabled', 'true');
    await worldCta.focus();
    await page.keyboard.press('Enter');

    await expect(page.locator('dialog.visitor-dialog')).toBeVisible();
    await page.locator('#cov-auth-email').fill('kael@covenant.dev');
    await page.locator('#cov-auth-password').fill('Password1234!');
    await page.locator('.visitor-dialog__btn-primary').click();

    await expect(page).toHaveURL(/\/mundo\/explorar$/);
    await expect(page.locator('.app-footer')).toHaveCount(0);
    await expect(page.locator('cov-sandbox-hud')).toBeVisible();
    await expect(page.locator('.world-sandbox__status')).toContainText('Sincronizado', {
      timeout: 20_000,
    });
    await expect(page.locator('.world-sandbox__count')).toContainText('1 por perto', {
      timeout: WORLD_FRAME_POLL_TIMEOUT_MS,
    });

    await expect(page.locator('cov-hud-topbar')).toHaveCount(0);
    await page.getByRole('button', { name: /Minimizar o jogo/ }).click();
    await expect(page).toHaveURL(/\/inicio$/);
    await expect(page.locator('cov-hud-topbar')).toBeVisible();
    await expect(page.locator('cov-world-session-dock')).toContainText('segundo plano');
    await page.getByRole('button', { name: 'Voltar ao jogo' }).click();
    await expect(page).toHaveURL(/\/mundo\/explorar$/);
    await expect(page.locator('cov-world-session-dock')).toHaveCount(0);
    await expect(page.locator('cov-hud-topbar')).toHaveCount(0);
    await expect(page.locator('.world-sandbox__status')).toContainText('Sincronizado', {
      timeout: WORLD_FRAME_POLL_TIMEOUT_MS,
    });

    const canvas = page.locator('canvas.world-sandbox__canvas');
    await expect(canvas).toBeVisible();
    // Sob WebGL por software (SwiftShader no CI), o watchdog reduz o buffer interno
    // (ex.: 1440 / 1.15 = 1252 px), mas o layout do canvas segue ocupando a tela toda.
    await expect
      .poll(async () => (await canvas.boundingBox())?.width ?? 0, {
        timeout: WORLD_FRAME_POLL_TIMEOUT_MS,
      })
      .toBeGreaterThanOrEqual(1440);
    await expect
      .poll(async () => Number((await canvas.getAttribute('width')) ?? '0'), {
        timeout: WORLD_FRAME_POLL_TIMEOUT_MS,
      })
      .toBeGreaterThan(0);
    await expect(page.locator('.world-sandbox__hint')).toContainText('1× para, 2× recentra');
    await expect(page.locator('.world-sandbox__controls button[aria-pressed]')).toHaveCount(0);
    await expect(page.locator('.world-sandbox__reset')).toContainText('Recentrar câmera');
    const canvasBox = await canvas.boundingBox();
    if (canvasBox) {
      const cx = canvasBox.x + canvasBox.width / 2;
      const cy = canvasBox.y + canvasBox.height / 2;
      await page.mouse.move(cx, cy);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(cx + 90, cy, { steps: 4 });
      await page.mouse.up({ button: 'right' });
      await page.mouse.click(cx, cy, { button: 'right' });
      await page.mouse.click(cx, cy, { button: 'right' });
      await page.mouse.click(cx, cy, { button: 'right' });
    }
    await canvas.click();
    const baselineIndex = bff.worldMoves.length;
    await page.keyboard.down('KeyW');
    await expect
      .poll(
        () => {
          const start = bff.worldMoves[baselineIndex];
          const latest = bff.worldMoves.at(-1);
          if (!start || !latest) {
            return 0;
          }
          return Math.hypot(
            latest.position.x - start.position.x,
            latest.position.z - start.position.z,
          );
        },
        { timeout: WORLD_FRAME_POLL_TIMEOUT_MS },
      )
      .toBeGreaterThan(0.2);
    await page.keyboard.up('KeyW');
    expect(bff.consoleErrors).toEqual([]);
  });

  // Separado da jornada de desktop: os dois juntos encostavam no limite de 2 min sob WebGL por
  // software no runner do CI e caíam quando o PC estava ocupado com outro job.
  test('opens and closes the PerfHUD in the world on mobile without horizontal overflow', async ({
    page,
    bff,
  }) => {
    test.setTimeout(WORLD_TEST_TIMEOUT_MS);
    await enterWorldAs(page, bff, 'kael@covenant.dev');
    const canvas = page.locator('canvas.world-sandbox__canvas');
    await expect(canvas).toBeVisible();
    await canvas.click();

    await page.keyboard.press('Control+Shift+KeyP');
    await expect(page.locator('.perf-hud')).toBeVisible();
    await expect(page.locator('.perf-hud')).toContainText('PerfHUD');

    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.locator('cov-world-touch-controls')).toBeAttached();
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > globalThis.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);
    await page.locator('.perf-hud__btn--close').click();
    await expect(page.locator('.perf-hud')).toHaveCount(0);
    expect(bff.consoleErrors).toEqual([]);
  });

  test('lets an admin open the world map with M and teleport, with the server confirming the jump', async ({
    page,
    bff,
  }) => {
    test.setTimeout(WORLD_TEST_TIMEOUT_MS);
    await enterWorldAs(page, bff, 'admin@covenant.dev');
    const canvas = page.locator('canvas.world-sandbox__canvas');
    await canvas.click();
    await page.keyboard.press('KeyM');
    const map = page.locator('dialog.atlas-map');
    await expect(map).toBeVisible();
    await expect(map.locator('.atlas-map__arrow, .atlas-map__marker--player')).toBeVisible();

    const surface = map.locator('.atlas-map__surface');
    const box = await surface.boundingBox();
    if (!box) throw new Error('map surface not rendered');
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.6);
    await expect(map).toHaveCount(0);
    await expect
      .poll(() => bff.worldTeleports.length, { timeout: WORLD_FRAME_POLL_TIMEOUT_MS })
      .toBe(1);
    const target = bff.worldTeleports[0]?.target;
    if (!target) throw new Error('teleport not sent');
    await expect
      .poll(
        () => {
          const latest = bff.worldMoves.at(-1);
          return latest
            ? Math.hypot(latest.position.x - target.x, latest.position.z - target.z)
            : 1e9;
        },
        { timeout: WORLD_FRAME_POLL_TIMEOUT_MS },
      )
      .toBeLessThan(5);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Mapa' }).click();
    await expect(map).toBeVisible();
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > globalThis.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);
    await map.getByRole('button', { name: 'Fechar' }).click();
    await expect(map).toHaveCount(0);
    expect(bff.consoleErrors).toEqual([]);
  });
});
