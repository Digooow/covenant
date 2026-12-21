import { Component, OnDestroy, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouteReuseStrategy, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { WorldSessionReuseStrategy } from '../routing/world-session-reuse.strategy';
import { AuthStore } from './auth.store';
import {
  WORLD_GAME_ROUTE,
  WorldSessionParking,
  WorldSessionStore,
  isWorldGameUrl,
} from './world-session.store';

const lifecycle = { created: 0, destroyed: 0 };

@Component({ selector: 'cov-world-game-probe', template: '<canvas></canvas>' })
class WorldGameProbeComponent implements OnDestroy {
  constructor() {
    lifecycle.created += 1;
  }

  ngOnDestroy(): void {
    lifecycle.destroyed += 1;
  }
}

@Component({ selector: 'cov-site-probe', template: '<p>site</p>' })
class SiteProbeComponent {}

async function setup() {
  lifecycle.created = 0;
  lifecycle.destroyed = 0;
  const authenticated = signal(true);
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'inicio', component: SiteProbeComponent },
        { path: 'biblioteca', component: SiteProbeComponent },
        { path: WORLD_GAME_ROUTE.PATH, component: WorldGameProbeComponent },
      ]),
      { provide: RouteReuseStrategy, useClass: WorldSessionReuseStrategy },
      {
        provide: AuthStore,
        useValue: {
          isAuthenticated: authenticated.asReadonly(),
          canAccessProtectedFeatures: authenticated.asReadonly(),
        },
      },
    ],
  });
  const harness = await RouterTestingHarness.create();
  const session = TestBed.inject(WorldSessionStore);
  return { harness, session, authenticated, router: TestBed.inject(Router) };
}

describe('WorldSessionStore', () => {
  it('recognizes the game url with query and fragment', () => {
    expect(isWorldGameUrl('/mundo/explorar')).toBe(true);
    expect(isWorldGameUrl('/mundo/explorar?x=1#y')).toBe(true);
    expect(isWorldGameUrl('/mundo')).toBe(false);
  });

  it('keeps the game alive when minimized and reattaches the same instance', async () => {
    const { harness, session } = await setup();
    await harness.navigateByUrl('/biblioteca');
    await harness.navigateByUrl(WORLD_GAME_ROUTE.URL);
    expect(session.phase()).toBe('playing');

    await session.minimize();
    expect(TestBed.inject(Router).url).toBe('/biblioteca');
    expect(session.phase()).toBe('minimized');
    expect(lifecycle).toEqual({ created: 1, destroyed: 0 });

    await session.resume();
    expect(session.phase()).toBe('playing');
    expect(lifecycle).toEqual({ created: 1, destroyed: 0 });
    expect(TestBed.inject(WorldSessionParking).current()).toBeNull();
  });

  it('falls back to the hub when the game was the first page', async () => {
    const { harness, session, router } = await setup();
    await harness.navigateByUrl(WORLD_GAME_ROUTE.URL);
    await session.minimize();
    expect(router.url).toBe(WORLD_GAME_ROUTE.FALLBACK_SITE_URL);
    expect(session.minimized()).toBe(true);
  });

  it('destroys the game when the player leaves from inside or from the dock', async () => {
    const { harness, session } = await setup();
    await harness.navigateByUrl(WORLD_GAME_ROUTE.URL);
    await session.leave();
    expect(session.phase()).toBe('closed');
    expect(lifecycle).toEqual({ created: 1, destroyed: 1 });

    await harness.navigateByUrl(WORLD_GAME_ROUTE.URL);
    await session.minimize();
    await session.leave();
    expect(session.phase()).toBe('closed');
    expect(lifecycle).toEqual({ created: 2, destroyed: 2 });
  });

  it('drops the minimized game when the account signs out', async () => {
    const { harness, session, authenticated } = await setup();
    await harness.navigateByUrl(WORLD_GAME_ROUTE.URL);
    await session.minimize();
    authenticated.set(false);
    TestBed.tick();
    expect(session.phase()).toBe('closed');
    expect(lifecycle.destroyed).toBe(1);
  });

  it('leaves to the public hub and destroys the active game when the account signs out while playing', async () => {
    const { harness, session, authenticated, router } = await setup();
    await harness.navigateByUrl('/biblioteca');
    await harness.navigateByUrl(WORLD_GAME_ROUTE.URL);
    expect(session.phase()).toBe('playing');

    authenticated.set(false);
    await vi.waitFor(() => {
      TestBed.tick();
      expect(router.url).toBe(WORLD_GAME_ROUTE.FALLBACK_SITE_URL);
      expect(session.phase()).toBe('closed');
      expect(lifecycle.destroyed).toBe(1);
    });
  });
});
