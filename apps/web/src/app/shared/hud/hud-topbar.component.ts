import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { PLATFORM_MODULES } from '@covenant/shared';
import { AuthStore } from '../../core/stores/auth.store';
import { HudLayoutStore } from '../../core/stores/hud-layout.store';
import { SystemStatusStore } from '../../core/stores/system-status.store';
import { WorldTickerStore } from '../../core/stores/world-ticker.store';
import { RequiresAccountDirective } from '../directives/requires-account.directive';
import { HudModulesMenuComponent } from './hud-modules-menu.component';
import { HudSettingsMenuComponent } from './hud-settings-menu.component';
import { HudUserMenuComponent } from './hud-user-menu.component';

export type HudTopbarMenuId = 'modules' | 'user' | 'settings';

@Component({
  selector: 'cov-hud-topbar',
  imports: [
    RouterLink,
    HudModulesMenuComponent,
    HudUserMenuComponent,
    HudSettingsMenuComponent,
    RequiresAccountDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hud-topbar.component.html',
  styleUrl: './hud-topbar.component.scss',
})
export class HudTopbarComponent {
  readonly auth = inject(AuthStore);
  readonly systemStatus = inject(SystemStatusStore);
  readonly ticker = inject(WorldTickerStore);
  readonly modules = PLATFORM_MODULES;
  private readonly hostRef = inject(ElementRef<HTMLElement>);
  private readonly layout = inject(HudLayoutStore);

  readonly activeMenu = signal<HudTopbarMenuId | null>(null);

  constructor() {
    effect(() => {
      if (this.layout.settingsOpenSequence() > 0) {
        untracked(() => this.activeMenu.set('settings'));
      }
    });
  }

  readonly statusBadge = computed(() => {
    const state = this.systemStatus.state();
    switch (state.status) {
      case 'loading':
        return { label: 'Nuvem: Checando...', tone: 'neutral', title: 'Consultando /health/ready' };
      case 'success': {
        const ready = state.data.readiness;
        const ok = ready.status === 'ok';
        return {
          label: ok ? 'Nuvem Online' : 'Nuvem Degradada',
          tone: ok ? 'ok' : 'warn',
          title: `DB: ${ready.dependencies.postgres.status} (${ready.dependencies.postgres.latencyMs}ms) · Redis: ${ready.dependencies.redis.status} · Kafka: ${ready.dependencies.kafka.status}`,
        };
      }
      case 'error':
        return { label: 'Modo Offline', tone: 'warn', title: state.error.message };
      default:
        return { label: 'Nuvem...', tone: 'neutral', title: 'Status inicial' };
    }
  });

  toggleMenu(menu: HudTopbarMenuId): void {
    this.activeMenu.update((current) => (current === menu ? null : menu));
  }

  closeMenus(): void {
    this.activeMenu.set(null);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.activeMenu() === null) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest('[data-hud-settings-trigger]')) {
      return;
    }
    if (target instanceof Node && !this.hostRef.nativeElement.contains(target)) {
      this.closeMenus();
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.activeMenu() !== null) {
      this.closeMenus();
    }
  }
}
