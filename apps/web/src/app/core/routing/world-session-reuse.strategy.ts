import { Injectable, inject } from '@angular/core';
import {
  type ActivatedRouteSnapshot,
  BaseRouteReuseStrategy,
  type DetachedRouteHandle,
} from '@angular/router';
import { WORLD_GAME_ROUTE, WorldSessionParking } from '../stores/world-session.store';

function isWorldGameRoute(route: ActivatedRouteSnapshot): boolean {
  return route.routeConfig?.path === WORLD_GAME_ROUTE.PATH;
}

@Injectable()
export class WorldSessionReuseStrategy extends BaseRouteReuseStrategy {
  private readonly parking = inject(WorldSessionParking);

  override shouldDetach(route: ActivatedRouteSnapshot): boolean {
    return isWorldGameRoute(route);
  }

  override store(route: ActivatedRouteSnapshot, handle: DetachedRouteHandle | null): void {
    if (!isWorldGameRoute(route)) return;
    if (handle) {
      this.parking.park(handle);
      return;
    }
    this.parking.release();
  }

  override shouldAttach(route: ActivatedRouteSnapshot): boolean {
    return isWorldGameRoute(route) && this.parking.current() !== null;
  }

  override retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle | null {
    return isWorldGameRoute(route) ? this.parking.current() : null;
  }
}
