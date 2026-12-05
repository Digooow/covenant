import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { PLATFORM_MODULES, type PlatformModuleMeta } from '@covenant/shared';
import { filter } from 'rxjs';
import { AuthStore } from '../../core/stores/auth.store';
import { RequiresAccountDirective } from '../directives/requires-account.directive';

@Component({
  selector: 'cov-hud-modules-menu',
  imports: [RouterLink, RequiresAccountDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hud-modules-menu.component.html',
  styleUrl: './hud-modules-menu.component.scss',
})
export class HudModulesMenuComponent {
  readonly auth = inject(AuthStore);
  private readonly router = inject(Router);

  readonly open = input<boolean>(false);
  readonly toggled = output<void>();
  readonly closed = output<void>();

  readonly modules = PLATFORM_MODULES;
  readonly currentUrl = signal(this.router.url);

  readonly activeModule = computed<PlatformModuleMeta>(() => {
    const cleanUrl = this.currentUrl().split('?')[0] ?? '/inicio';
    if (cleanUrl === '/inicio') {
      return {
        id: 'character',
        label: 'Início',
        route: '/inicio',
        shortcut: '1',
        requiresAccount: false,
        summary: '',
      };
    }
    const matched = this.modules.find((mod) => cleanUrl === mod.route);
    return (
      matched ??
      this.modules[0] ?? {
        id: 'character',
        label: 'Personagem',
        route: '/personagem',
        shortcut: '1',
        requiresAccount: false,
        summary: '',
      }
    );
  });

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects);
      });
  }

  isModuleActive(route: string): boolean {
    const cleanUrl = this.currentUrl().split('?')[0] ?? '/inicio';
    return cleanUrl === route;
  }

  onLockedModuleSelected(): void {
    this.closed.emit();
  }

  @HostListener('window:keydown', ['$event'])
  onShortcutKey(event: KeyboardEvent): void {
    // `defaultPrevented`: uma camada de jogo (ex.: hotbar da HUD sandbox) já consumiu a tecla.
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.matches('input, textarea, select, [contenteditable]') ||
        target.closest('dialog[open]') !== null)
    ) {
      return;
    }

    const matched = this.modules.find((mod) => mod.shortcut === event.key);
    if (!matched) {
      return;
    }

    event.preventDefault();
    this.closed.emit();
    if (matched.requiresAccount && !this.auth.canAccessProtectedFeatures()) {
      this.auth.requestAccountAccess(matched.label, matched.summary, matched.route);
      return;
    }
    void this.router.navigateByUrl(matched.route);
  }
}
