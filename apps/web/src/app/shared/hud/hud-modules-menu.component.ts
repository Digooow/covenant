import {
  ChangeDetectionStrategy,
  Component,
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
import {
  DEVKIT_ASSISTANT_ICON,
  HOME_HUB_ICON,
  PLATFORM_MODULE_ICONS,
} from './platform-module-icons';

const UTILITY_MODULE_LABELS: ReadonlyArray<readonly [string, string]> = [
  ['/inicio', 'Início'],
  ['/devkit', 'Devkit IA'],
  ['/biblioteca', 'Biblioteca'],
  ['/mundo/explorar', 'Explorar Mundo'],
  ['/admin', 'Admin'],
];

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
  readonly moduleIcons = PLATFORM_MODULE_ICONS;
  readonly homeIcon = HOME_HUB_ICON;
  readonly devkitIcon = DEVKIT_ASSISTANT_ICON;
  readonly booksIcon = '/assets/icons/icon-quest.png';
  readonly exploreIcon = '/assets/icons/icon-map.png';
  readonly currentUrl = signal(this.router.url);

  readonly activeModule = computed<PlatformModuleMeta>(() => {
    const cleanUrl = this.currentUrl().split('?')[0] ?? '/inicio';
    const utilityMatch = UTILITY_MODULE_LABELS.find(
      ([prefix]) => cleanUrl === prefix || cleanUrl.startsWith(`${prefix}/`),
    );
    if (utilityMatch) {
      return {
        id: 'character',
        label: utilityMatch[1],
        route: utilityMatch[0],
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
}
