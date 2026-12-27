import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { PLATFORM_MODULES, type PlatformModuleMeta } from '@covenant/shared';
import { WorldIdlePreloaderService } from '../../core/services/world-idle-preloader.service';
import { ActiveCharacterStore } from '../../core/stores/active-character.store';
import { AuthStore } from '../../core/stores/auth.store';
import { SystemStatusStore } from '../../core/stores/system-status.store';
import { WorldTickerStore } from '../../core/stores/world-ticker.store';
import { CovenantCrestMarkComponent } from '../../shared/components/covenant-crest-mark.component';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { RequiresAccountDirective } from '../../shared/directives/requires-account.directive';
import { PLATFORM_MODULE_ICONS } from '../../shared/hud/platform-module-icons';

const MAX_HUB_EVENTS = 3;

@Component({
  selector: 'cov-home-hub',
  imports: [
    RouterLink,
    CovMainHeadingDirective,
    RequiresAccountDirective,
    CovenantCrestMarkComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home-hub.component.html',
  styleUrl: './home-hub.component.scss',
})
export class HomeHubComponent {
  readonly auth = inject(AuthStore);
  readonly roster = inject(ActiveCharacterStore);
  readonly systemStatus = inject(SystemStatusStore);
  readonly ticker = inject(WorldTickerStore);
  private readonly worldPreloader = inject(WorldIdlePreloaderService);
  private readonly destroyRef = inject(DestroyRef);
  readonly modules = PLATFORM_MODULES;

  readonly recentEvents = computed(() => this.ticker.events().slice(0, MAX_HUB_EVENTS));

  readonly infraLabel = computed(() => {
    const state = this.systemStatus.state();
    if (state.status !== 'success') {
      return null;
    }
    return state.data.readiness.status === 'ok' ? 'Serviços online' : 'Serviços degradados';
  });

  readonly phaseLabel = computed(() => {
    const state = this.systemStatus.state();
    if (state.status !== 'success' || !state.data.bootstrap) {
      return null;
    }
    return state.data.bootstrap.phase.toUpperCase();
  });

  constructor() {
    effect(() => {
      if (this.auth.isAuthenticated()) {
        untracked(() => this.roster.ensureLoaded());
      }
    });
    this.worldPreloader.schedule();
    this.destroyRef.onDestroy(() => this.worldPreloader.cancel());
  }

  moduleIconSrc(id: PlatformModuleMeta['id']): string {
    return PLATFORM_MODULE_ICONS[id];
  }

  accessLabel(mod: PlatformModuleMeta): string {
    if (!mod.requiresAccount) {
      return 'Público';
    }
    return this.auth.devFeaturesUnlocked() ? 'Livre em Dev' : 'Conta Covenant';
  }

  retryCharacters(): void {
    this.roster.load();
  }

  retrySystemStatus(): void {
    this.systemStatus.refresh();
  }

  requestAccountLogin(): void {
    this.auth.requestAccountAccess(
      'Entrar ou Criar Conta Covenant',
      'Salve seus personagens na nuvem, publique crônicas na Biblioteca e desbloqueie o Mundo Vivo e a Arena & Guildas.',
    );
  }
}
