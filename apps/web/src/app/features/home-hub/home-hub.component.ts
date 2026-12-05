import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PLATFORM_MODULES, type PlatformModuleMeta } from '@covenant/shared';
import { AuthStore } from '../../core/stores/auth.store';
import { CovenantCrestMarkComponent } from '../../shared/components/covenant-crest-mark.component';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { RequiresAccountDirective } from '../../shared/directives/requires-account.directive';
import { PLATFORM_MODULE_ICONS } from '../../shared/hud/platform-module-icons';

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
  readonly modules = PLATFORM_MODULES;

  moduleIconSrc(id: PlatformModuleMeta['id']): string {
    return PLATFORM_MODULE_ICONS[id];
  }

  requestAccountLogin(): void {
    this.auth.requestAccountAccess(
      'Entrar ou Criar Conta Covenant',
      'Salve seus personagens na nuvem, acesse o Assistente Devkit IA e desbloqueie Mundo Vivo e Arena & Guildas.',
    );
  }
}
