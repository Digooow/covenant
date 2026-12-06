import { inject } from '@angular/core';
import { type CanActivateFn, type GuardResult, Router } from '@angular/router';
import { AuthStore } from '../stores/auth.store';

export const adminGuard: CanActivateFn = (): GuardResult => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  return auth.account()?.role === 'ADMIN' ? true : router.createUrlTree(['/inicio']);
};
