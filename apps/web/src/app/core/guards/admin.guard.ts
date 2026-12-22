import { inject } from '@angular/core';
import { type CanActivateFn, type GuardResult, Router } from '@angular/router';
import { AuthStore } from '../stores/auth.store';

function guardOrRedirectHome(isAllowed: (auth: AuthStore) => boolean): GuardResult {
  return isAllowed(inject(AuthStore)) ? true : inject(Router).createUrlTree(['/inicio']);
}

export const adminGuard: CanActivateFn = () => guardOrRedirectHome((auth) => auth.isAdmin());

export const bookModeratorGuard: CanActivateFn = () =>
  guardOrRedirectHome((auth) => auth.canModerateBooks());

export const devkitGuard: CanActivateFn = () =>
  guardOrRedirectHome((auth) => auth.canAccessDevkit());
