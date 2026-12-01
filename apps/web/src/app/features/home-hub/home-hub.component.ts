import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PLATFORM_MODULES } from '@covenant/shared';
import { AuthStore } from '../../core/stores/auth.store';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { RequiresAccountDirective } from '../../shared/directives/requires-account.directive';

@Component({
  selector: 'cov-home-hub',
  imports: [RouterLink, CovMainHeadingDirective, RequiresAccountDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home-hub.component.html',
  styleUrl: './home-hub.component.scss',
})
export class HomeHubComponent {
  readonly auth = inject(AuthStore);
  readonly modules = PLATFORM_MODULES;

  requestAccountLogin(): void {
    this.auth.requestAccountAccess(
      'Entrar ou Criar Conta Covenant',
      'Salve seus personagens na nuvem, acesse o Assistente Devkit IA e desbloqueie Mundo Vivo e Arena & Guildas.',
    );
  }
}
