import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  type DetachedRouteHandle,
  NavigationEnd,
  Router,
  destroyDetachedRouteHandle,
} from '@angular/router';
import { filter } from 'rxjs';
import { AuthStore } from './auth.store';

export const WORLD_GAME_ROUTE = {
  PATH: 'mundo/explorar',
  URL: '/mundo/explorar',
  FALLBACK_SITE_URL: '/inicio',
} as const;

export type WorldSessionPhase = 'closed' | 'playing' | 'minimized';

export function normalizeRoutePath(url: string): string {
  const rawPath = url.split(/[?#]/)[0] ?? '/';
  let end = rawPath.length;
  while (end > 1 && rawPath.codePointAt(end - 1) === 47) {
    end -= 1;
  }
  const trimmed = end === rawPath.length ? rawPath : rawPath.slice(0, end);
  return trimmed === '' ? '/' : trimmed;
}

export function isWorldGameUrl(url: string): boolean {
  const path = normalizeRoutePath(url);
  return path === WORLD_GAME_ROUTE.URL || path.startsWith(`${WORLD_GAME_ROUTE.URL}/`);
}

@Injectable({ providedIn: 'root' })
export class WorldSessionParking {
  private handle: DetachedRouteHandle | null = null;
  private readonly parkedSignal = signal(false);
  readonly parked = this.parkedSignal.asReadonly();

  park(handle: DetachedRouteHandle): void {
    if (this.handle && this.handle !== handle) destroyDetachedRouteHandle(this.handle);
    this.handle = handle;
    this.parkedSignal.set(true);
  }

  current(): DetachedRouteHandle | null {
    return this.handle;
  }

  release(): void {
    this.handle = null;
    this.parkedSignal.set(false);
  }

  destroy(): void {
    const handle = this.handle;
    this.release();
    if (handle) destroyDetachedRouteHandle(handle);
  }
}

@Injectable({ providedIn: 'root' })
export class WorldSessionStore {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthStore);
  private readonly parking = inject(WorldSessionParking);

  private readonly onGameRoute = signal(isWorldGameUrl(this.router.url));
  private readonly lastSiteUrl = signal<string>(WORLD_GAME_ROUTE.FALLBACK_SITE_URL);

  readonly phase = computed<WorldSessionPhase>(() => {
    if (this.onGameRoute()) return 'playing';
    return this.parking.parked() ? 'minimized' : 'closed';
  });
  readonly minimized = computed(() => this.phase() === 'minimized');

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => this.trackUrl(event.urlAfterRedirects));
    effect(() => {
      if (this.auth.canAccessProtectedFeatures()) return;
      if (this.parking.parked()) {
        untracked(() => this.parking.destroy());
        return;
      }
      // Redireciona para o hub público (lastSiteUrl pode exigir authGuard e bloquear a saída).
      if (this.onGameRoute()) {
        untracked(() => void this.router.navigateByUrl(WORLD_GAME_ROUTE.FALLBACK_SITE_URL));
      }
    });
  }

  minimize(): Promise<boolean> {
    return this.router.navigateByUrl(this.lastSiteUrl());
  }

  resume(): Promise<boolean> {
    return this.router.navigateByUrl(WORLD_GAME_ROUTE.URL);
  }

  async leave(): Promise<void> {
    if (this.onGameRoute()) await this.router.navigateByUrl(this.lastSiteUrl());
    this.parking.destroy();
  }

  private trackUrl(url: string): void {
    const onGame = isWorldGameUrl(url);
    this.onGameRoute.set(onGame);
    if (!onGame) this.lastSiteUrl.set(url);
  }
}
