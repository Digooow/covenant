import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { AuthStore } from '../../core/stores/auth.store';

@Component({
  selector: 'cov-hud-user-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hud-user-menu.component.html',
  styleUrl: './hud-user-menu.component.scss',
})
export class HudUserMenuComponent {
  readonly auth = inject(AuthStore);

  readonly open = input<boolean>(false);
  readonly toggled = output<void>();
  readonly closed = output<void>();

  openVisitorInfo(): void {
    this.closed.emit();
    this.auth.requestAccountAccess(
      'Modo Visitante Ativo',
      'Experimente o Estúdio de Personagem e a árvore sem classes livremente. Entre ou crie sua conta Covenant para salvar seus personagens na nuvem, usar o Assistente Devkit IA e desbloquear Mundo Vivo e Arena & Guildas.',
    );
  }

  openMfaChallenge(): void {
    this.closed.emit();
    this.auth.openMfaChallengePrompt();
  }

  openVerifyEmail(email: string): void {
    this.closed.emit();
    this.auth.requestAccountAccess(
      'Confirmar E-mail da Conta',
      `Enviamos um código OTP de 6 dígitos para ${email}.`,
      undefined,
      'verify-email',
    );
  }

  openSecuritySettings(): void {
    this.closed.emit();
    this.auth.openSecuritySettings();
  }

  logout(): void {
    this.closed.emit();
    this.auth.logout();
  }
}
