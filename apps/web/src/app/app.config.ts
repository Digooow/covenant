import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  ErrorHandler,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { RouteReuseStrategy, provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { WorldSessionReuseStrategy } from './core/routing/world-session-reuse.strategy';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { telemetryTraceInterceptor } from './core/interceptors/telemetry-trace.interceptor';
import { SeoMetaService } from './core/seo/seo-meta.service';
import { AuthStore } from './core/stores/auth.store';
import { GlobalErrorHandler } from './core/telemetry/global-error-handler';
import { WebTelemetryService } from './core/telemetry/web-telemetry.service';

const PROTECTED_INITIAL_PREFIXES = ['/mundo', '/combate', '/biblioteca', '/devkit', '/admin'];

function isProtectedInitialPath(pathname: string): boolean {
  return PROTECTED_INITIAL_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    { provide: RouteReuseStrategy, useClass: WorldSessionReuseStrategy },
    provideHttpClient(withInterceptors([telemetryTraceInterceptor, authInterceptor])),
    { provide: ErrorHandler, useClass: GlobalErrorHandler },
    provideAppInitializer(() => {
      inject(WebTelemetryService).init();
      inject(SeoMetaService).init();
      const initialRestore = inject(AuthStore).restoreInitialSession();
      const pathname = globalThis.location?.pathname ?? '/';
      return isProtectedInitialPath(pathname) ? initialRestore : undefined;
    }),
  ],
};
