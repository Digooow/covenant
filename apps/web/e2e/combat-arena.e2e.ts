import {
  type CombatMatchState,
  type CombatPosition,
  combatAttackableTargetIds,
  combatDistance,
  combatHero,
  combatReachableCells,
  createCombatMatch,
  resolveCombatTurn,
} from '@covenant/shared';
import { expect, test } from './bff-e2e-fixture';

/** Casas a clicar, em ordem, numa partida vencível: ataca no alcance, senão avança. */
function winningClicks(): string[] {
  let state: CombatMatchState = createCombatMatch('550e8400-e29b-41d4-a716-446655440700');
  const clicks: string[] = [];
  while (state.status === 'active') {
    const [targetId] = combatAttackableTargetIds(state);
    const target = state.units.find((unit) => unit.id === targetId);
    if (target) {
      clicks.push(`${target.position.col}:${target.position.row}`);
      state = resolveCombatTurn(state, { type: 'attack', targetId: target.id });
      continue;
    }
    const foes = state.units.filter((unit) => unit.side === 'foe' && unit.hp > 0);
    const gap = (cell: CombatPosition) =>
      Math.min(...foes.map((foe) => combatDistance(cell, foe.position)));
    const best = combatReachableCells(state).reduce(
      (a, b) => (gap(b) < gap(a) ? b : a),
      combatHero(state).position,
    );
    clicks.push(`${best.col}:${best.row}`);
    state = resolveCombatTurn(state, { type: 'move', to: best });
  }
  return clicks;
}

test.describe('Arena tática (MEL-21)', () => {
  test('PLAYER enters the arena from Arena & Guildas and wins a full match', async ({
    page,
    bff,
  }) => {
    const unexpectedResponses: string[] = [];
    page.on('response', (response) => {
      const isInitialEmptyMatch =
        response.status() === 404 &&
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname === '/api/v1/combat/matches/current';
      if (response.status() >= 400 && !isInitialEmptyMatch) {
        unexpectedResponses.push(
          `${response.request().method()} ${response.url()} -> ${response.status()}`,
        );
      }
    });

    await page
      .context()
      .addCookies([
        { name: 'covenant_session', value: 'e2e-sid-1', url: bff.baseUrl, httpOnly: true },
      ]);
    await page.goto(`${bff.baseUrl}/combate`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('link', { name: 'Entrar na Arena Tática' }).click();

    await expect(page).toHaveURL(/\/combate\/arena$/);
    await expect(page.locator('h1#main-heading')).toContainText('Arena da Cidadela');
    await expect(page.locator('.arena-cell')).toHaveCount(24);

    const clicks = winningClicks();
    for (const [index, cell] of clicks.entries()) {
      await page.locator(`[data-cell="${cell}"]`).click();
      if (index < clicks.length - 1) {
        await expect(page.locator('.arena-panel__turn')).toContainText(`Turno ${index + 2}`);
      }
    }

    await expect(page.locator('.arena-result')).toContainText('Vitória');
    await page.getByRole('button', { name: 'Lutar de novo' }).click();
    await expect(page.locator('.arena-panel__turn')).toContainText('Turno 1');
    // O Chromium registra no console o 404 esperado do primeiro GET /current sem partida ativa.
    expect(unexpectedResponses).toEqual([]);
    expect(bff.consoleErrors).toEqual([
      'Failed to load resource: the server responded with a status of 404 (Not Found)',
    ]);
  });
});
