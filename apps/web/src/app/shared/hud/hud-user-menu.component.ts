import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { ActiveCharacterStore } from '../../core/stores/active-character.store';
import { AuthStore } from '../../core/stores/auth.store';

const CHARACTER_STUDIO_ROUTE = '/personagem';
const CREATE_CHARACTER_QUERY = { criar: '1' } as const;

@Component({
  selector: 'cov-hud-user-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hud-user-menu.component.html',
  styleUrl: './hud-user-menu.component.scss',
})
export class HudUserMenuComponent {
  readonly auth = inject(AuthStore);
  readonly roster = inject(ActiveCharacterStore);
  private readonly router = inject(Router);

  readonly open = input<boolean>(false);
  readonly toggled = output<void>();
  readonly closed = output<void>();

  constructor() {
    effect(() => {
      if (this.auth.isAuthenticated()) {
        untracked(() => this.roster.ensureLoaded());
      }
    });
  }

  selectCharacter(characterId: string): void {
    this.roster.select(characterId);
    this.closed.emit();
  }

  createCharacter(): void {
    this.closed.emit();
    void this.router.navigate([CHARACTER_STUDIO_ROUTE], { queryParams: CREATE_CHARACTER_QUERY });
  }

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

  openAdminConsole(): void {
    this.closed.emit();
    void this.router.navigateByUrl('/admin');
  }

  logout(): void {
    this.closed.emit();
    this.auth.logout();
  }
}
