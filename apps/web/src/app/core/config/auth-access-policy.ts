import { InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';

export interface AuthAccessPolicy {
  readonly unlockGameFeaturesWithoutLogin: boolean;
}

export const AUTH_ACCESS_POLICY = new InjectionToken<AuthAccessPolicy>('AUTH_ACCESS_POLICY', {
  providedIn: 'root',
  factory: () => ({
    unlockGameFeaturesWithoutLogin: environment.unlockGameFeaturesWithoutLogin,
  }),
});
