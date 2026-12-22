import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  type ActiveSessionFamily,
  DeleteAccountSchema,
  TotpCodeInputSchema,
} from '@covenant/shared';
import { AuthStore } from '../../core/stores/auth.store';
import { PrivacyConsentStore } from '../../core/stores/privacy-consent.store';
import { SecurityIamStore } from '../../core/stores/security-iam.store';

type DeleteAccountField = 'confirmUsername' | 'password' | 'totpCode';
type DeleteAccountForm = Readonly<Record<DeleteAccountField, string>>;
const EMPTY_DELETE_FORM: DeleteAccountForm = { confirmUsername: '', password: '', totpCode: '' };

@Component({
  selector: 'cov-security-settings-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './security-settings-dialog.component.html',
  styleUrl: './security-settings-dialog.component.scss',
})
export class SecuritySettingsDialogComponent {
  readonly auth = inject(AuthStore);
  readonly iam = inject(SecurityIamStore);
  private readonly privacy = inject(PrivacyConsentStore);
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('secDialogEl');

  readonly totpCode = signal('');
  readonly disableCredential = signal('');
  readonly passkeyLabel = signal('Meu Dispositivo');
  readonly copiedCodes = signal(false);
  readonly confirmingDelete = signal(false);
  /** Reautenticação da exclusão: nome de jogador + senha atual ou código do autenticador. */
  readonly deleteForm = signal<DeleteAccountForm>(EMPTY_DELETE_FORM);

  constructor() {
    effect(() => {
      const open = this.auth.securityModalOpen();
      const dialog = this.dialogRef()?.nativeElement;
      if (!dialog) {
        return;
      }
      if (open && !dialog.open && typeof dialog.showModal === 'function') {
        this.totpCode.set('');
        this.disableCredential.set('');
        this.copiedCodes.set(false);
        this.confirmingDelete.set(false);
        this.deleteForm.set(EMPTY_DELETE_FORM);
        this.iam.openDialog();
        void this.iam.loadSessions();
        dialog.showModal();
      } else if (!open && dialog.open) {
        dialog.close();
      }
    });
  }

  onInputChange(field: 'totpCode' | 'disableCredential' | 'passkeyLabel', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    switch (field) {
      case 'totpCode':
        this.totpCode.set(value);
        break;
      case 'disableCredential':
        this.disableCredential.set(value);
        break;
      case 'passkeyLabel':
        this.passkeyLabel.set(value);
        break;
    }
  }

  onEnableTotp(event: Event): void {
    event.preventDefault();
    const parsed = TotpCodeInputSchema.safeParse({ code: this.totpCode() });
    if (!parsed.success) {
      return;
    }
    void this.iam.confirmTotpEnable(parsed.data.code);
  }

  onDisableTotp(event: Event): void {
    event.preventDefault();
    const raw = this.disableCredential().trim();
    if (!raw) {
      return;
    }
    void this.iam.disableTotp({ code: raw });
  }

  onAddPasskey(event: Event): void {
    event.preventDefault();
    void this.iam.registerPasskey(this.passkeyLabel());
  }

  async copyBackupCodes(codes: readonly string[]): Promise<void> {
    try {
      await globalThis.navigator.clipboard.writeText(codes.join('\n'));
      this.copiedCodes.set(true);
    } catch {
      this.copiedCodes.set(false);
    }
  }

  hasOtherSessions(sessions: readonly ActiveSessionFamily[]): boolean {
    return sessions.some((session) => !session.isCurrent);
  }

  formatDate(iso: string): string {
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  openPrivacyCenter(): void {
    this.iam.closeDialog();
    this.privacy.openDialog();
  }

  requestDeleteAccount(): void {
    this.confirmingDelete.set(true);
  }

  cancelDeleteAccount(): void {
    this.confirmingDelete.set(false);
    this.deleteForm.set(EMPTY_DELETE_FORM);
  }

  onDeleteFieldChange(field: DeleteAccountField, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.deleteForm.update((form) => ({ ...form, [field]: value }));
  }

  confirmDeleteAccount(event: Event): void {
    event.preventDefault();
    const { confirmUsername, password, totpCode } = this.deleteForm();
    const parsed = DeleteAccountSchema.safeParse({
      confirmUsername,
      ...(password ? { password } : {}),
      ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
    });
    if (!parsed.success) return;
    void this.iam.deleteAccount(parsed.data);
  }

  onNativeClose(): void {
    const dialog = this.dialogRef()?.nativeElement;
    if (dialog) {
      dialog.returnValue = '';
    }
    this.totpCode.set('');
    this.disableCredential.set('');
    this.confirmingDelete.set(false);
    this.deleteForm.set(EMPTY_DELETE_FORM);
    this.iam.closeDialog();
  }
}
